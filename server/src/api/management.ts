// Management REST API — all routes require Authorization: Bearer JWT.
//
// Menu mutations (category/item create, update, delete) fetch the updated public menu
// snapshot and broadcast menu:updated to the management socket room so the ordering
// view can refresh without polling. The management room is joined by the management
// frontend on mount.
//
// Deletion rules:
//   - Categories: rejected with 409 if the category still has items.
//   - Tables: rejected with 409 if the table has any orders (FK integrity + history).
//   - The Bar table (id='bar') cannot be deleted — it is a system constant.
import { Router, type Response } from 'express'
import { z } from 'zod'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { mkdirSync } from 'node:fs'
import multer from 'multer'
import type { Server as IoServer } from 'socket.io'
import type { ServerToClientEvents, ClientToServerEvents } from '@coffee/shared'
import prisma from '../lib/prisma.js'
import * as orderService from '../services/order.service.js'
import { getMenuSnapshot } from '../services/menu.service.js'
import { registerOptionRoutes } from './options.js'
import { MilkConflictError, withSingleMilkGroup } from '../services/milk.service.js'
import { serializable } from '../lib/serializable.js'
import { APPEND, DISPLAY_ORDER, applyOrder, renumberCategories, renumberItems } from '../services/positions.js'
import { requireAuth } from '../middleware/auth.js'
import { setLanguage, setPickupLanguage, getQrBaseUrl, setQrBaseUrl, setDarkMode, setShowDescription, setShowComposition, setShowImage, setFontSizes } from '../lib/adminConfig.js'

const CategoryCreateSchema = z.object({
  name: z.string().min(1).max(100),
  optionGroupIds: z.array(z.string().min(1)).optional(),
})

const CategoryUpdateSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  // Replaces the whole set of switched-on groups. Omit to leave it unchanged.
  optionGroupIds: z.array(z.string().min(1)).optional(),
  // A milk group to exclude on drinks that would otherwise get two (see milk.service).
  hideOnConflict: z.string().optional(),
})

const ItemCreateSchema = z.object({
  name: z.string().min(1).max(100),
  description: z.string().max(500).nullable().optional(),
  composition: z.string().max(500).nullable().optional(),
  imageUrl: z.string().nullable().optional(),
  type: z.enum(['COFFEE', 'OTHER']),
  categoryId: z.string().min(1),
  ee: z.number().min(0).optional(),
  me: z.number().min(0).optional(),
  available: z.boolean().optional(),
  // Category groups this drink opts out of. Replaces the set; omit to leave it unchanged.
  excludedGroupIds: z.array(z.string().min(1)).optional(),
})

const ItemUpdateSchema = ItemCreateSchema.partial()

// A drag and drop result: all IDs of one list in their new order.
const ReorderSchema = z.object({ ids: z.array(z.string().min(1)).max(500) })

const STALE_ORDER = { error: 'The list changed in the meantime, please try again', code: 'STALE_ORDER' }

const AvailabilitySchema = z.object({
  available: z.boolean(),
})

const TableCreateSchema = z.object({
  number: z.number().int().min(1),
  label: z.string().max(100).nullable().optional(),
})

const OrderFilterSchema = z.object({
  from: z.string().optional(),
  to: z.string().optional(),
  tableId: z.string().optional(),
})

const BulkDeleteOrdersSchema = z.object({
  ids: z.array(z.string().min(1)).min(1).max(200),
})

// Multer setup for menu image uploads. Files are stored under server/uploads/menu-images/
// with a UUID filename to avoid collisions and prevent path traversal from original names.
// Only common image MIME types are accepted; SVG is included for composition diagrams.
const UPLOAD_DIR = path.resolve(import.meta.dirname, '../../uploads/menu-images')
mkdirSync(UPLOAD_DIR, { recursive: true })

const imageUpload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase()
      cb(null, `${randomUUID()}${ext}`)
    },
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/svg+xml']
    cb(null, allowed.includes(file.mimetype))
  },
})

// Broadcasts the public menu snapshot to the management socket room, which the ordering view
// subscribes to. Same data as GET /menu by construction.
async function broadcastMenuUpdate(io: IoServer<ClientToServerEvents, ServerToClientEvents>): Promise<void> {
  io.to('management').emit('menu:updated', await getMenuSnapshot())
}

// Order history needs ee/me for its summary on top of the usual line data.
const ORDER_HISTORY_ITEMS = {
  include: {
    menuItem: { select: { id: true, name: true, type: true, ee: true, me: true } },
    options: orderService.OPTIONS_INCLUDE,
  },
} as const

const withOptions = <O extends { items: { options: Parameters<typeof orderService.mapOrderOptions>[0] }[] }>(order: O) => ({
  ...order,
  items: order.items.map((item) => ({ ...item, options: orderService.mapOrderOptions(item.options) })),
})

const sendMilkConflict = (res: Response, err: unknown): boolean => {
  if (!(err instanceof MilkConflictError)) return false
  res.status(409).json({ error: err.message, code: 'MILK_CONFLICT', details: err.details })
  return true
}

export function createManagementRouter(io: IoServer<ClientToServerEvents, ServerToClientEvents>) {
  const router = Router()
  router.use(requireAuth)
  registerOptionRoutes(router, io, () => broadcastMenuUpdate(io))

  // ─── Categories ──────────────────────────────────────────────────────────────

  // Returns all categories with ALL items (no availability filter — management needs full visibility).
  router.get('/categories', async (_req, res) => {
    try {
      const categories = await prisma.category.findMany({
        orderBy: DISPLAY_ORDER,
        include: {
          optionGroups: { select: { groupId: true } },
          items: {
            orderBy: DISPLAY_ORDER,
            include: {
              translations: { select: { language: true, description: true, composition: true } },
              excludedGroups: { select: { groupId: true } },
            },
          },
        },
      })
      res.json({
        data: categories.map(({ optionGroups, items, ...category }) => ({
          ...category,
          optionGroupIds: optionGroups.map((g) => g.groupId),
          items: items.map(({ excludedGroups, ...item }) => ({
            ...item,
            excludedGroupIds: excludedGroups.map((e) => e.groupId),
          })),
        })),
      })
    } catch {
      res.status(500).json({ error: 'Internal error', code: 'DB_ERROR' })
    }
  })

  router.post('/categories', async (req, res) => {
    const result = CategoryCreateSchema.safeParse(req.body)
    if (!result.success) {
      res.status(400).json({ error: 'Invalid body', code: 'VALIDATION_ERROR' })
      return
    }
    try {
      const { optionGroupIds, ...data } = result.data
      const category = await serializable(async (tx) => {
        const created = await tx.category.create({
          data: { ...data, sortOrder: APPEND, optionGroups: { create: (optionGroupIds ?? []).map((groupId) => ({ groupId })) } },
        })
        await renumberCategories(tx)
        return created
      })
      await broadcastMenuUpdate(io)
      res.status(201).json({ data: category })
    } catch {
      res.status(500).json({ error: 'Internal error', code: 'DB_ERROR' })
    }
  })

  // Must be before /categories/:id, or "order" is taken for a category ID.
  router.put('/categories/order', async (req, res) => {
    const result = ReorderSchema.safeParse(req.body)
    if (!result.success) {
      res.status(400).json({ error: 'Invalid body', code: 'VALIDATION_ERROR' })
      return
    }
    try {
      const saved = await serializable(async (tx) => applyOrder(
        await tx.category.findMany({ select: { id: true } }),
        result.data.ids,
        (id, sortOrder) => tx.category.update({ where: { id }, data: { sortOrder } }),
      ))
      if (!saved) {
        res.status(409).json(STALE_ORDER)
        return
      }
      await broadcastMenuUpdate(io)
      res.json({ data: { ok: true } })
    } catch {
      res.status(500).json({ error: 'Internal error', code: 'DB_ERROR' })
    }
  })

  router.put('/categories/:id/items/order', async (req, res) => {
    const result = ReorderSchema.safeParse(req.body)
    if (!result.success) {
      res.status(400).json({ error: 'Invalid body', code: 'VALIDATION_ERROR' })
      return
    }
    try {
      const saved = await serializable(async (tx) => applyOrder(
        await tx.menuItem.findMany({ where: { categoryId: req.params.id }, select: { id: true } }),
        result.data.ids,
        (id, sortOrder) => tx.menuItem.update({ where: { id }, data: { sortOrder } }),
      ))
      if (!saved) {
        res.status(409).json(STALE_ORDER)
        return
      }
      await broadcastMenuUpdate(io)
      res.json({ data: { ok: true } })
    } catch {
      res.status(500).json({ error: 'Internal error', code: 'DB_ERROR' })
    }
  })

  router.put('/categories/:id', async (req, res) => {
    const result = CategoryUpdateSchema.safeParse(req.body)
    if (!result.success) {
      res.status(400).json({ error: 'Invalid body', code: 'VALIDATION_ERROR' })
      return
    }
    try {
      const { optionGroupIds, hideOnConflict, ...data } = result.data
      const category = await withSingleMilkGroup(
        (tx) => tx.category.update({
          where: { id: req.params.id },
          data: {
            ...data,
            ...(optionGroupIds && {
              optionGroups: { deleteMany: {}, create: optionGroupIds.map((groupId) => ({ groupId })) },
            }),
          },
        }),
        hideOnConflict,
      )
      await broadcastMenuUpdate(io)
      res.json({ data: category })
    } catch (err) {
      if (sendMilkConflict(res, err)) return
      res.status(404).json({ error: 'Category not found', code: 'NOT_FOUND' })
    }
  })

  router.delete('/categories/:id', async (req, res) => {
    try {
      const count = await prisma.menuItem.count({ where: { categoryId: req.params.id } })
      if (count > 0) {
        res.status(409).json({ error: 'Category has items — delete or move items first', code: 'HAS_ITEMS' })
        return
      }
      await serializable(async (tx) => {
        await tx.category.delete({ where: { id: req.params.id } })
        await renumberCategories(tx)
      })
      await broadcastMenuUpdate(io)
      res.status(204).end()
    } catch {
      res.status(404).json({ error: 'Category not found', code: 'NOT_FOUND' })
    }
  })

  // Toggles the paused flag. Paused categories are excluded from the public menu snapshot
  // and the menu:updated broadcast, so the ordering view stops showing them immediately.
  router.patch('/categories/:id/pause', async (req, res) => {
    try {
      const category = await prisma.category.findUnique({ where: { id: req.params.id } })
      if (!category) {
        res.status(404).json({ error: 'Category not found', code: 'NOT_FOUND' })
        return
      }
      const updated = await prisma.category.update({
        where: { id: req.params.id },
        data: { paused: !category.paused },
      })
      await broadcastMenuUpdate(io)
      res.json({ data: updated })
    } catch {
      res.status(500).json({ error: 'Internal error', code: 'DB_ERROR' })
    }
  })

  // ─── Menu items ───────────────────────────────────────────────────────────────

  router.post('/items', async (req, res) => {
    const result = ItemCreateSchema.safeParse(req.body)
    if (!result.success) {
      res.status(400).json({ error: 'Invalid body', code: 'VALIDATION_ERROR' })
      return
    }
    try {
      const { excludedGroupIds, ...data } = result.data
      const item = await withSingleMilkGroup(async (tx) => {
        const created = await tx.menuItem.create({
          data: { ...data, sortOrder: APPEND, excludedGroups: { create: (excludedGroupIds ?? []).map((groupId) => ({ groupId })) } },
        })
        await renumberItems(tx, created.categoryId)
        return created
      })
      await broadcastMenuUpdate(io)
      res.status(201).json({ data: item })
    } catch (err) {
      if (sendMilkConflict(res, err)) return
      res.status(500).json({ error: 'Internal error', code: 'DB_ERROR' })
    }
  })

  router.put('/items/:id', async (req, res) => {
    const result = ItemUpdateSchema.safeParse(req.body)
    if (!result.success) {
      res.status(400).json({ error: 'Invalid body', code: 'VALIDATION_ERROR' })
      return
    }
    try {
      const { excludedGroupIds, ...data } = result.data
      const item = await withSingleMilkGroup(async (tx) => {
        const before = await tx.menuItem.findUniqueOrThrow({ where: { id: req.params.id } })
        const moved = data.categoryId !== undefined && data.categoryId !== before.categoryId
        const updated = await tx.menuItem.update({
          where: { id: req.params.id },
          data: {
            ...data,
            // Moving to another category puts the item at the end there.
            ...(moved && { sortOrder: APPEND }),
            ...(excludedGroupIds && {
              excludedGroups: { deleteMany: {}, create: excludedGroupIds.map((groupId) => ({ groupId })) },
            }),
          },
        })
        if (moved) {
          await renumberItems(tx, before.categoryId)
          await renumberItems(tx, updated.categoryId)
        }
        return updated
      })
      await broadcastMenuUpdate(io)
      res.json({ data: item })
    } catch (err) {
      if (sendMilkConflict(res, err)) return
      res.status(404).json({ error: 'Item not found', code: 'NOT_FOUND' })
    }
  })

  router.patch('/items/:id/availability', async (req, res) => {
    const result = AvailabilitySchema.safeParse(req.body)
    if (!result.success) {
      res.status(400).json({ error: 'Invalid body', code: 'VALIDATION_ERROR' })
      return
    }
    try {
      const item = await prisma.menuItem.update({
        where: { id: req.params.id },
        data: { available: result.data.available },
      })
      await broadcastMenuUpdate(io)
      res.json({ data: item })
    } catch {
      res.status(404).json({ error: 'Item not found', code: 'NOT_FOUND' })
    }
  })

  router.delete('/items/:id', async (req, res) => {
    try {
      await serializable(async (tx) => {
        const { categoryId } = await tx.menuItem.delete({ where: { id: req.params.id } })
        await renumberItems(tx, categoryId)
      })
      await broadcastMenuUpdate(io)
      res.status(204).end()
    } catch {
      res.status(404).json({ error: 'Item not found', code: 'NOT_FOUND' })
    }
  })

  const TranslationSchema = z.object({
    description: z.string().max(500).nullable().optional(),
    composition: z.string().max(500).nullable().optional(),
  })

  // Upserts a translation row for the given item + language.
  // If both fields are null/empty after trimming, the row is deleted (no point storing empty translations).
  // language must be a supported non-English code — EN text lives in the base MenuItem fields.
  router.put('/items/:id/translations/:language', async (req, res) => {
    const { id, language } = req.params
    if (!['de', 'ro'].includes(language)) {
      res.status(400).json({ error: 'Unsupported language code', code: 'VALIDATION_ERROR' })
      return
    }
    const result = TranslationSchema.safeParse(req.body)
    if (!result.success) {
      res.status(400).json({ error: 'Invalid body', code: 'VALIDATION_ERROR' })
      return
    }
    const description = result.data.description?.trim() || null
    const composition = result.data.composition?.trim() || null
    try {
      if (description === null && composition === null) {
        await prisma.menuItemTranslation.deleteMany({ where: { itemId: id, language } })
      } else {
        await prisma.menuItemTranslation.upsert({
          where: { itemId_language: { itemId: id, language } },
          create: { itemId: id, language, description, composition },
          update: { description, composition },
        })
      }
      await broadcastMenuUpdate(io)
      res.json({ data: { ok: true } })
    } catch {
      res.status(404).json({ error: 'Item not found', code: 'NOT_FOUND' })
    }
  })

  // ─── Tables ───────────────────────────────────────────────────────────────────

  // Returns all tables including qrToken. Bar table is included — management may want to see it.
  router.get('/tables', async (_req, res) => {
    try {
      const tables = await prisma.table.findMany({ orderBy: { number: 'asc' } })
      res.json({ data: tables })
    } catch {
      res.status(500).json({ error: 'Internal error', code: 'DB_ERROR' })
    }
  })

  router.post('/tables', async (req, res) => {
    const result = TableCreateSchema.safeParse(req.body)
    if (!result.success) {
      res.status(400).json({ error: 'Invalid body', code: 'VALIDATION_ERROR' })
      return
    }
    try {
      const table = await prisma.table.create({
        data: { ...result.data, qrToken: randomUUID() },
      })
      res.status(201).json({ data: table })
    } catch (err) {
      const msg = err instanceof Error ? err.message : ''
      if (msg.includes('Unique constraint')) {
        res.status(409).json({ error: 'Table number already exists', code: 'DUPLICATE' })
      } else {
        res.status(500).json({ error: 'Internal error', code: 'DB_ERROR' })
      }
    }
  })

  router.delete('/tables/:id', async (req, res) => {
    if (req.params.id === 'bar') {
      res.status(409).json({ error: 'The Bar table cannot be deleted', code: 'PROTECTED' })
      return
    }
    try {
      const orderCount = await prisma.order.count({ where: { tableId: req.params.id } })
      if (orderCount > 0) {
        res.status(409).json({ error: 'Table has orders and cannot be deleted', code: 'HAS_ORDERS' })
        return
      }
      await prisma.table.delete({ where: { id: req.params.id } })
      res.status(204).end()
    } catch {
      res.status(404).json({ error: 'Table not found', code: 'NOT_FOUND' })
    }
  })

  router.post('/tables/:id/rotate-qr', async (req, res) => {
    if (req.params.id === 'bar') {
      res.status(409).json({ error: 'The Bar table has no QR code', code: 'PROTECTED' })
      return
    }
    try {
      const table = await prisma.table.update({
        where: { id: req.params.id },
        data: { qrToken: randomUUID() },
      })
      res.json({ data: table })
    } catch {
      res.status(404).json({ error: 'Table not found', code: 'NOT_FOUND' })
    }
  })

  // ─── Orders ───────────────────────────────────────────────────────────────────

  // Supports optional filters: ?from=&to=&tableId=X
  // from/to can be date strings (YYYY-MM-DD) or full ISO datetime strings.
  // Date-only strings get midnight/end-of-day suffixes appended; datetime strings are used as-is.
  // Defaults to the current UTC date if no filter is provided. Returns up to 200 orders.
  router.get('/orders', async (req, res) => {
    const result = OrderFilterSchema.safeParse(req.query)
    if (!result.success) {
      res.status(400).json({ error: 'Invalid query params', code: 'VALIDATION_ERROR' })
      return
    }
    const { from, to, tableId } = result.data
    const today = new Date().toISOString().slice(0, 10)
    const fromStr = from ?? today
    const toStr = to ?? from ?? today
    const fromDate = new Date(fromStr.includes('T') ? fromStr : fromStr + 'T00:00:00.000Z')
    const toDate = new Date(toStr.includes('T') ? toStr : toStr + 'T23:59:59.999Z')
    try {
      const orders = await prisma.order.findMany({
        where: {
          createdAt: { gte: fromDate, lte: toDate },
          ...(tableId ? { tableId } : {}),
        },
        include: {
          items: ORDER_HISTORY_ITEMS,
          table: { select: { id: true, number: true, label: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 200,
      })
      res.json({ data: orders.map(withOptions) })
    } catch {
      res.status(500).json({ error: 'Internal error', code: 'DB_ERROR' })
    }
  })

  router.get('/orders/:id', async (req, res) => {
    try {
      const order = await prisma.order.findUnique({
        where: { id: req.params.id },
        include: {
          items: ORDER_HISTORY_ITEMS,
          table: { select: { id: true, number: true, label: true } },
        },
      })
      if (!order) {
        res.status(404).json({ error: 'Order not found', code: 'NOT_FOUND' })
        return
      }
      res.json({ data: withOptions(order) })
    } catch {
      res.status(500).json({ error: 'Internal error', code: 'DB_ERROR' })
    }
  })

  // Hard-deletes the supplied orders. OrderItems must be deleted first — no cascade is defined
  // on the FK, so deleting Order rows directly would hit a foreign key constraint error.
  // Does not adjust the daily counter — issued order numbers are never reused.
  // Emits order:removed to kitchen, display, and each affected table:{id} room so all live
  // views (barista, counter, pickup, order view) drop the deleted orders without a manual refresh.
  router.delete('/orders', async (req, res) => {
    const result = BulkDeleteOrdersSchema.safeParse(req.body)
    if (!result.success) {
      res.status(400).json({ error: 'ids must be a non-empty array of up to 200 strings', code: 'VALIDATION_ERROR' })
      return
    }
    try {
      const ids = result.data.ids
      const affected = await prisma.order.findMany({
        where: { id: { in: ids } },
        select: { tableId: true },
      })
      await prisma.$transaction([
        prisma.orderItem.deleteMany({ where: { orderId: { in: ids } } }),
        prisma.order.deleteMany({ where: { id: { in: ids } } }),
      ])
      const uniqueTableIds = [...new Set(affected.map((o) => o.tableId))]
      const [kitchenSnap, ...tableSnaps] = await Promise.all([
        orderService.getKitchenSnapshot(),
        ...uniqueTableIds.map((tableId) => orderService.getTableSnapshot(tableId)),
      ])
      io.to('kitchen').to('display').emit('kitchen:snapshot', kitchenSnap)
      uniqueTableIds.forEach((tableId, i) => {
        io.to(`table:${tableId}`).emit('table:snapshot', tableSnaps[i]!)
      })
      res.json({ data: { deleted: ids.length } })
    } catch {
      res.status(500).json({ error: 'Internal error', code: 'DB_ERROR' })
    }
  })

  // ─── Events ───────────────────────────────────────────────────────────────────

  const EventCreateSchema = z.object({
    name: z.string().min(1).max(100),
    fromTime: z.string().datetime({ message: 'fromTime must be an ISO 8601 datetime string' }),
    toTime: z.string().datetime({ message: 'toTime must be an ISO 8601 datetime string' }),
  })

  const EventUpdateSchema = EventCreateSchema.partial()

  // Returns all events ordered by fromTime descending (most recent event first).
  router.get('/events', async (_req, res) => {
    try {
      const events = await prisma.event.findMany({ orderBy: { fromTime: 'desc' } })
      res.json({ data: events })
    } catch {
      res.status(500).json({ error: 'Internal error', code: 'DB_ERROR' })
    }
  })

  router.post('/events', async (req, res) => {
    const result = EventCreateSchema.safeParse(req.body)
    if (!result.success) {
      res.status(400).json({ error: result.error.errors[0]?.message ?? 'Invalid body', code: 'VALIDATION_ERROR' })
      return
    }
    try {
      const event = await prisma.event.create({ data: result.data })
      res.status(201).json({ data: event })
    } catch {
      res.status(500).json({ error: 'Internal error', code: 'DB_ERROR' })
    }
  })

  router.put('/events/:id', async (req, res) => {
    const result = EventUpdateSchema.safeParse(req.body)
    if (!result.success) {
      res.status(400).json({ error: result.error.errors[0]?.message ?? 'Invalid body', code: 'VALIDATION_ERROR' })
      return
    }
    try {
      const event = await prisma.event.update({ where: { id: req.params.id }, data: result.data })
      res.json({ data: event })
    } catch {
      res.status(404).json({ error: 'Event not found', code: 'NOT_FOUND' })
    }
  })

  router.delete('/events/:id', async (req, res) => {
    try {
      await prisma.event.delete({ where: { id: req.params.id } })
      res.status(204).end()
    } catch {
      res.status(404).json({ error: 'Event not found', code: 'NOT_FOUND' })
    }
  })

  // ─── Settings ────────────────────────────────────────────────────────────────

  const LanguageSchema = z.object({
    language: z.enum(['en', 'de', 'ro']),
  })

  router.put('/settings/language', async (req, res) => {
    const result = LanguageSchema.safeParse(req.body)
    if (!result.success) {
      res.status(400).json({ error: 'language must be one of: en, de, ro', code: 'VALIDATION_ERROR' })
      return
    }
    await setLanguage(result.data.language)
    res.json({ data: { ok: true } })
  })

  router.put('/settings/pickup-language', async (req, res) => {
    const result = LanguageSchema.safeParse(req.body)
    if (!result.success) {
      res.status(400).json({ error: 'language must be one of: en, de, ro', code: 'VALIDATION_ERROR' })
      return
    }
    await setPickupLanguage(result.data.language)
    res.json({ data: { ok: true } })
  })

  // Empty string means "use server origin" — the client falls back to window.location.origin.
  // Explicit http/https check instead of z.string().url(): new URL() can throw on exotic
  // schemes (e.g. "h://j") rather than returning a parse failure, which bypasses safeParse.
  const QrBaseUrlSchema = z.object({
    qrBaseUrl: z.string().refine(
      (v) => {
        if (v === '') return true
        try {
          const u = new URL(v)
          return u.protocol === 'http:' || u.protocol === 'https:'
        } catch {
          return false
        }
      },
      { message: 'qrBaseUrl must be an http:// or https:// URL, or empty' }
    ),
  })

  router.get('/settings/qr-base-url', async (_req, res) => {
    try {
      const qrBaseUrl = await getQrBaseUrl()
      res.json({ data: { qrBaseUrl } })
    } catch {
      res.status(500).json({ error: 'Internal error', code: 'DB_ERROR' })
    }
  })

  router.put('/settings/dark-mode', async (req, res) => {
    const result = z.object({ darkMode: z.boolean() }).safeParse(req.body)
    if (!result.success) {
      res.status(400).json({ error: 'darkMode must be a boolean', code: 'VALIDATION_ERROR' })
      return
    }
    try {
      await setDarkMode(result.data.darkMode)
      res.json({ data: { ok: true } })
    } catch {
      res.status(500).json({ error: 'Internal error', code: 'DB_ERROR' })
    }
  })

  router.put('/settings/qr-base-url', async (req, res) => {
    const result = QrBaseUrlSchema.safeParse(req.body)
    if (!result.success) {
      res.status(400).json({ error: result.error.errors[0]?.message ?? 'Invalid URL', code: 'VALIDATION_ERROR' })
      return
    }
    try {
      await setQrBaseUrl(result.data.qrBaseUrl)
      res.json({ data: { ok: true } })
    } catch {
      res.status(500).json({ error: 'Internal error', code: 'DB_ERROR' })
    }
  })

  router.put('/settings/show-description', async (req, res) => {
    const result = z.object({ showDescription: z.boolean() }).safeParse(req.body)
    if (!result.success) {
      res.status(400).json({ error: 'showDescription must be a boolean', code: 'VALIDATION_ERROR' })
      return
    }
    try {
      await setShowDescription(result.data.showDescription)
      res.json({ data: { ok: true } })
    } catch {
      res.status(500).json({ error: 'Internal error', code: 'DB_ERROR' })
    }
  })

  router.put('/settings/show-composition', async (req, res) => {
    const result = z.object({ showComposition: z.boolean() }).safeParse(req.body)
    if (!result.success) {
      res.status(400).json({ error: 'showComposition must be a boolean', code: 'VALIDATION_ERROR' })
      return
    }
    try {
      await setShowComposition(result.data.showComposition)
      res.json({ data: { ok: true } })
    } catch {
      res.status(500).json({ error: 'Internal error', code: 'DB_ERROR' })
    }
  })

  // ─── Image upload ─────────────────────────────────────────────────────────────

  // Accepts a single image file (multipart/form-data, field "image") and stores it under
  // server/uploads/menu-images/. Returns a root-relative URL the client stores in imageUrl.
  // The upload is item-agnostic — the URL is saved when the item form is submitted, so the
  // same endpoint works for both new items and edits without needing to know the item ID.
  router.post('/upload/menu-image', imageUpload.single('image'), (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'No image or unsupported file type (jpeg/png/gif/webp/svg only)', code: 'VALIDATION_ERROR' })
      return
    }
    res.status(201).json({ data: { url: `/uploads/menu-images/${req.file.filename}` } })
  })

  router.put('/settings/show-image', async (req, res) => {
    const result = z.object({ showImage: z.boolean() }).safeParse(req.body)
    if (!result.success) {
      res.status(400).json({ error: 'showImage must be a boolean', code: 'VALIDATION_ERROR' })
      return
    }
    try {
      await setShowImage(result.data.showImage)
      res.json({ data: { ok: true } })
    } catch {
      res.status(500).json({ error: 'Internal error', code: 'DB_ERROR' })
    }
  })

  const FontSizesSchema = z.object({
    fsPrimary: z.number().int().min(1).max(500),
    fsPrimaryMode: z.enum(['px', 'vmax']),
    fsSecondary: z.number().int().min(1).max(500),
    fsSecondaryMode: z.enum(['px', 'vmax']),
    fsSmall: z.number().int().min(1).max(500),
    fsSmallMode: z.enum(['px', 'vmax']),
  })

  // Saves all three font sizes and their units in one write to avoid partial-update states.
  router.put('/settings/font-sizes', async (req, res) => {
    const result = FontSizesSchema.safeParse(req.body)
    if (!result.success) {
      res.status(400).json({ error: 'Each font size must be a positive integer; mode must be "px" or "vmax"', code: 'VALIDATION_ERROR' })
      return
    }
    try {
      const { fsPrimary, fsPrimaryMode, fsSecondary, fsSecondaryMode, fsSmall, fsSmallMode } = result.data
      await setFontSizes(fsPrimary, fsPrimaryMode, fsSecondary, fsSecondaryMode, fsSmall, fsSmallMode)
      res.json({ data: { ok: true } })
    } catch {
      res.status(500).json({ error: 'Internal error', code: 'DB_ERROR' })
    }
  })

  return router
}
