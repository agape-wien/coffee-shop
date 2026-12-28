// Management routes for drink option groups and options. Mounted on the management router, so
// requireAuth already applies. There is deliberately no DELETE: orders reference options by ID,
// so entries are archived instead.
import type { Response, Router } from "express"
import { z } from "zod"
import type { Server as IoServer } from "socket.io"
import { Prisma } from "@prisma/client"
import type { ServerToClientEvents, ClientToServerEvents } from "@coffee/shared"
import prisma from "../lib/prisma.js"
import { serializable } from "../lib/serializable.js"
import * as orderService from "../services/order.service.js"
import { getOptionGroups } from "../services/menu.service.js"
import { MilkConflictError, withSingleMilkGroup } from "../services/milk.service.js"

const translation = z.string().trim().max(100).nullable().optional().transform((v) => (v === "" ? null : v))

const GroupSchema = z.object({
  name: z.string().trim().min(1).max(100),
  nameDe: translation,
  nameRo: translation,
  rule: z.enum(["SINGLE", "MULTI"]),
  replacesMilk: z.boolean().optional(),
})

const GroupUpdateSchema = GroupSchema.partial().extend({ hideOnConflict: z.string().optional() })

const OptionSchema = z.object({
  name: z.string().trim().min(1).max(100),
  nameDe: translation,
  nameRo: translation,
  extraEspresso: z.number().min(0).max(10).optional(),
})

const ArchiveSchema = z.object({ archived: z.boolean(), hideOnConflict: z.string().optional() })
const OrderSchema = z.object({ ids: z.array(z.string().min(1)).max(500) })
const AvailabilitySchema = z.object({ available: z.boolean() })

const MILK_NEEDS_SINGLE = { error: "Only a \"pick one\" group can be a milk group", code: "MILK_NEEDS_SINGLE" }
const STALE_ORDER = { error: "The list changed in the meantime, please try again", code: "STALE_ORDER" }

const sameIds = (rows: { id: string }[], ids: string[]): boolean =>
  rows.length === ids.length && new Set(ids).size === ids.length && rows.every((r) => ids.includes(r.id))

const sendFailure = (res: Response, err: unknown): void => {
  if (err instanceof MilkConflictError) {
    res.status(409).json({ error: err.message, code: "MILK_CONFLICT", details: err.details })
    return
  }
  res.status(500).json({ error: "Internal error", code: "DB_ERROR" })
}

// Positions among the active entries of a list are unique by construction: every write that
// adds, removes or returns an entry renumbers them 1..n. Rows that already share a number keep
// the order they are displayed in (by name) and get distinct numbers. Archived rows are left
// alone; their old number means nothing, they are appended at the end when they come back.
const DISPLAY_ORDER = [{ sortOrder: "asc" }, { name: "asc" }, { id: "asc" }] satisfies Prisma.OptionOrderByWithRelationInput[]

const renumberGroups = async (tx: Prisma.TransactionClient): Promise<void> => {
  const rows = await tx.optionGroup.findMany({ where: { archivedAt: null }, orderBy: DISPLAY_ORDER, select: { id: true } })
  for (const [i, { id }] of rows.entries()) await tx.optionGroup.update({ where: { id }, data: { sortOrder: i + 1 } })
}

const renumberOptions = async (tx: Prisma.TransactionClient, groupId: string): Promise<void> => {
  const rows = await tx.option.findMany({ where: { groupId, archivedAt: null }, orderBy: DISPLAY_ORDER, select: { id: true } })
  for (const [i, { id }] of rows.entries()) await tx.option.update({ where: { id }, data: { sortOrder: i + 1 } })
}

// Sorts behind everything until the renumbering that follows gives it its real number.
const APPEND = 1_000_000

export function registerOptionRoutes(
  router: Router,
  io: IoServer<ClientToServerEvents, ServerToClientEvents>,
  broadcastMenu: () => Promise<void>,
): void {
  // Names are resolved at read time, so a rename also has to reach order screens that are
  // already showing orders, not just the menu.
  const broadcast = async (): Promise<void> => {
    const tableIds = await orderService.getActiveTableIds()
    const [kitchen, ...tables] = await Promise.all([
      orderService.getKitchenSnapshot(),
      ...tableIds.map((id) => orderService.getTableSnapshot(id)),
    ])
    io.to("kitchen").to("display").emit("kitchen:snapshot", kitchen)
    tableIds.forEach((id, i) => io.to(`table:${id}`).emit("table:snapshot", tables[i]!))
    await broadcastMenu()
  }

  router.get("/option-groups", async (_req, res) => {
    try {
      res.json({ data: await getOptionGroups() })
    } catch {
      res.status(500).json({ error: "Internal error", code: "DB_ERROR" })
    }
  })

  router.post("/option-groups", async (req, res) => {
    const result = GroupSchema.safeParse(req.body)
    if (!result.success) {
      res.status(400).json({ error: "Invalid body", code: "VALIDATION_ERROR" })
      return
    }
    if (result.data.replacesMilk && result.data.rule !== "SINGLE") {
      res.status(400).json(MILK_NEEDS_SINGLE)
      return
    }
    try {
      const group = await serializable(async (tx) => {
        const created = await tx.optionGroup.create({ data: { ...result.data, sortOrder: APPEND } })
        await renumberGroups(tx)
        return created
      })
      await broadcast()
      res.status(201).json({ data: group })
    } catch {
      res.status(500).json({ error: "Internal error", code: "DB_ERROR" })
    }
  })

  // Must be before /option-groups/:id, or "order" is taken for a group ID.
  router.put("/option-groups/order", async (req, res) => {
    const result = OrderSchema.safeParse(req.body)
    if (!result.success) {
      res.status(400).json({ error: "Invalid body", code: "VALIDATION_ERROR" })
      return
    }
    try {
      const saved = await serializable(async (tx) => {
        const active = await tx.optionGroup.findMany({ where: { archivedAt: null }, select: { id: true } })
        if (!sameIds(active, result.data.ids)) return false
        for (const [i, id] of result.data.ids.entries()) {
          await tx.optionGroup.update({ where: { id }, data: { sortOrder: i + 1 } })
        }
        return true
      })
      if (!saved) {
        res.status(409).json(STALE_ORDER)
        return
      }
      await broadcast()
      res.json({ data: { ok: true } })
    } catch {
      res.status(500).json({ error: "Internal error", code: "DB_ERROR" })
    }
  })

  router.put("/option-groups/:id", async (req, res) => {
    const result = GroupUpdateSchema.safeParse(req.body)
    if (!result.success) {
      res.status(400).json({ error: "Invalid body", code: "VALIDATION_ERROR" })
      return
    }
    try {
      const { id } = req.params
      const current = await prisma.optionGroup.findUnique({ where: { id } })
      if (!current) {
        res.status(404).json({ error: "Option group not found", code: "NOT_FOUND" })
        return
      }
      const { hideOnConflict, ...data } = result.data
      if ((data.replacesMilk ?? current.replacesMilk) && (data.rule ?? current.rule) !== "SINGLE") {
        res.status(400).json(MILK_NEEDS_SINGLE)
        return
      }
      const milkChanged = data.replacesMilk !== undefined && data.replacesMilk !== current.replacesMilk
      const group = await withSingleMilkGroup(async (tx) => {
        // As for options: "nothing ordered yet" is part of the write, not a separate check.
        const { count } = await tx.optionGroup.updateMany({
          where: { id, ...(milkChanged && { options: { none: { orderItems: { some: {} } } } }) },
          data,
        })
        if (count === 0) return null
        return tx.optionGroup.findUnique({ where: { id } })
      }, hideOnConflict)
      if (!group) {
        res.status(409).json({ error: "An option of this group has been ordered, the milk setting can no longer change", code: "EFFECT_LOCKED" })
        return
      }
      await broadcast()
      res.json({ data: group })
    } catch (err) {
      sendFailure(res, err)
    }
  })

  router.patch("/option-groups/:id/archive", async (req, res) => {
    const result = ArchiveSchema.safeParse(req.body)
    if (!result.success) {
      res.status(400).json({ error: "Invalid body", code: "VALIDATION_ERROR" })
      return
    }
    try {
      const { archived, hideOnConflict } = result.data
      const group = await withSingleMilkGroup(async (tx) => {
        const current = await tx.optionGroup.findUniqueOrThrow({ where: { id: req.params.id } })
        const updated = await tx.optionGroup.update({
          where: { id: req.params.id },
          data: {
            archivedAt: archived ? new Date() : null,
            // Coming back from the archive appends at the end.
            ...(!archived && current.archivedAt && { sortOrder: APPEND }),
          },
        })
        await renumberGroups(tx)
        return updated
      }, hideOnConflict)
      await broadcast()
      res.json({ data: group })
    } catch (err) {
      sendFailure(res, err)
    }
  })

  router.post("/option-groups/:id/options", async (req, res) => {
    const result = OptionSchema.safeParse(req.body)
    if (!result.success) {
      res.status(400).json({ error: "Invalid body", code: "VALIDATION_ERROR" })
      return
    }
    try {
      const groupId = req.params.id
      const option = await serializable(async (tx) => {
        const created = await tx.option.create({ data: { ...result.data, groupId, sortOrder: APPEND } })
        await renumberOptions(tx, groupId)
        return created
      })
      await broadcast()
      res.status(201).json({ data: option })
    } catch {
      res.status(404).json({ error: "Option group not found", code: "NOT_FOUND" })
    }
  })

  router.put("/option-groups/:id/options/order", async (req, res) => {
    const result = OrderSchema.safeParse(req.body)
    if (!result.success) {
      res.status(400).json({ error: "Invalid body", code: "VALIDATION_ERROR" })
      return
    }
    try {
      const saved = await serializable(async (tx) => {
        const active = await tx.option.findMany({
          where: { groupId: req.params.id, archivedAt: null },
          select: { id: true },
        })
        if (!sameIds(active, result.data.ids)) return false
        for (const [i, id] of result.data.ids.entries()) {
          await tx.option.update({ where: { id }, data: { sortOrder: i + 1 } })
        }
        return true
      })
      if (!saved) {
        res.status(409).json(STALE_ORDER)
        return
      }
      await broadcast()
      res.json({ data: { ok: true } })
    } catch {
      res.status(500).json({ error: "Internal error", code: "DB_ERROR" })
    }
  })

  router.put("/options/:id", async (req, res) => {
    const result = OptionSchema.partial().safeParse(req.body)
    if (!result.success) {
      res.status(400).json({ error: "Invalid body", code: "VALIDATION_ERROR" })
      return
    }
    try {
      const { id } = req.params
      const current = await prisma.option.findUnique({ where: { id } })
      if (!current) {
        res.status(404).json({ error: "Option not found", code: "NOT_FOUND" })
        return
      }
      // groupId is not in the schema (zod drops it): an option can never change group, so it
      // cannot slip out from under its group's milk lock.
      const { extraEspresso, ...wording } = result.data
      const effectChanged = extraEspresso !== undefined && extraEspresso !== current.extraEspresso
      // The "no orders yet" condition is part of the write itself rather than a separate
      // check, so an order placed in between cannot slip past the lock.
      const { count } = await prisma.option.updateMany({
        where: { id, ...(effectChanged && { orderItems: { none: {} } }) },
        data: { ...wording, extraEspresso },
      })
      if (count === 0) {
        res.status(409).json({ error: "This option has been ordered, its stock effect can no longer change", code: "EFFECT_LOCKED" })
        return
      }
      await broadcast()
      res.json({ data: await prisma.option.findUnique({ where: { id } }) })
    } catch {
      res.status(500).json({ error: "Internal error", code: "DB_ERROR" })
    }
  })

  router.patch("/options/:id/availability", async (req, res) => {
    const result = AvailabilitySchema.safeParse(req.body)
    if (!result.success) {
      res.status(400).json({ error: "Invalid body", code: "VALIDATION_ERROR" })
      return
    }
    try {
      const option = await prisma.option.update({ where: { id: req.params.id }, data: result.data })
      await broadcast()
      res.json({ data: option })
    } catch {
      res.status(404).json({ error: "Option not found", code: "NOT_FOUND" })
    }
  })

  router.patch("/options/:id/archive", async (req, res) => {
    const result = ArchiveSchema.safeParse(req.body)
    if (!result.success) {
      res.status(400).json({ error: "Invalid body", code: "VALIDATION_ERROR" })
      return
    }
    try {
      const { id } = req.params
      const { archived } = result.data
      const option = await serializable(async (tx) => {
        const current = await tx.option.findUniqueOrThrow({ where: { id } })
        const updated = await tx.option.update({
          where: { id },
          data: {
            archivedAt: archived ? new Date() : null,
            ...(!archived && current.archivedAt && { sortOrder: APPEND }),
          },
        })
        await renumberOptions(tx, current.groupId)
        return updated
      })
      await broadcast()
      res.json({ data: option })
    } catch {
      res.status(404).json({ error: "Option not found", code: "NOT_FOUND" })
    }
  })
}
