// Management routes for drink option groups and options. Mounted on the management router, so
// requireAuth already applies. There is deliberately no DELETE: orders reference options by ID,
// so entries are archived instead.
import type { Router } from "express"
import { z } from "zod"
import type { Server as IoServer } from "socket.io"
import type { ServerToClientEvents, ClientToServerEvents } from "@coffee/shared"
import prisma from "../lib/prisma.js"
import * as orderService from "../services/order.service.js"
import { getOptionGroups } from "../services/menu.service.js"

const translation = z.string().trim().max(100).nullable().optional().transform((v) => (v === "" ? null : v))

const GroupSchema = z.object({
  name: z.string().trim().min(1).max(100),
  nameDe: translation,
  nameRo: translation,
  rule: z.enum(["SINGLE", "MULTI"]),
  sortOrder: z.number().int().min(0).optional(),
})

const OptionSchema = z.object({
  name: z.string().trim().min(1).max(100),
  nameDe: translation,
  nameRo: translation,
  sortOrder: z.number().int().min(0).optional(),
  replacesMilk: z.boolean().optional(),
  extraEspresso: z.number().min(0).max(10).optional(),
})

const ArchiveSchema = z.object({ archived: z.boolean() })
const AvailabilitySchema = z.object({ available: z.boolean() })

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
    try {
      const group = await prisma.optionGroup.create({ data: result.data })
      await broadcast()
      res.status(201).json({ data: group })
    } catch {
      res.status(500).json({ error: "Internal error", code: "DB_ERROR" })
    }
  })

  router.put("/option-groups/:id", async (req, res) => {
    const result = GroupSchema.partial().safeParse(req.body)
    if (!result.success) {
      res.status(400).json({ error: "Invalid body", code: "VALIDATION_ERROR" })
      return
    }
    try {
      const group = await prisma.optionGroup.update({ where: { id: req.params.id }, data: result.data })
      await broadcast()
      res.json({ data: group })
    } catch {
      res.status(404).json({ error: "Option group not found", code: "NOT_FOUND" })
    }
  })

  router.patch("/option-groups/:id/archive", async (req, res) => {
    const result = ArchiveSchema.safeParse(req.body)
    if (!result.success) {
      res.status(400).json({ error: "Invalid body", code: "VALIDATION_ERROR" })
      return
    }
    try {
      const group = await prisma.optionGroup.update({
        where: { id: req.params.id },
        data: { archivedAt: result.data.archived ? new Date() : null },
      })
      await broadcast()
      res.json({ data: group })
    } catch {
      res.status(404).json({ error: "Option group not found", code: "NOT_FOUND" })
    }
  })

  router.post("/option-groups/:id/options", async (req, res) => {
    const result = OptionSchema.safeParse(req.body)
    if (!result.success) {
      res.status(400).json({ error: "Invalid body", code: "VALIDATION_ERROR" })
      return
    }
    try {
      const option = await prisma.option.create({ data: { ...result.data, groupId: req.params.id } })
      await broadcast()
      res.status(201).json({ data: option })
    } catch {
      res.status(404).json({ error: "Option group not found", code: "NOT_FOUND" })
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
      const { replacesMilk, extraEspresso, ...wording } = result.data
      const effectChanged =
        (replacesMilk !== undefined && replacesMilk !== current.replacesMilk) ||
        (extraEspresso !== undefined && extraEspresso !== current.extraEspresso)
      // The "no orders yet" condition is part of the write itself rather than a separate
      // check, so an order placed in between cannot slip past the lock.
      const { count } = await prisma.option.updateMany({
        where: { id, ...(effectChanged && { orderItems: { none: {} } }) },
        data: { ...wording, replacesMilk, extraEspresso },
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
      const option = await prisma.option.update({
        where: { id: req.params.id },
        data: { archivedAt: result.data.archived ? new Date() : null },
      })
      await broadcast()
      res.json({ data: option })
    } catch {
      res.status(404).json({ error: "Option not found", code: "NOT_FOUND" })
    }
  })
}
