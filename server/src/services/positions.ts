// Positions (sortOrder) of categories, menu items, option groups and options are assigned by the
// server and unique within their list: every write that adds, removes, moves or returns an entry
// renumbers the list 1..n. Entries that already share a number (typed in before drag and drop)
// keep the order they are displayed in and get distinct numbers.
import type { Prisma } from "@prisma/client"

// The one display order for all four lists; name and id only matter while numbers still collide.
export const DISPLAY_ORDER = [{ sortOrder: "asc" as const }, { name: "asc" as const }, { id: "asc" as const }]

// Sorts behind everything until the renumbering that follows gives the entry its real number.
export const APPEND = 1_000_000

type Row = { id: string }
type SetPosition = (id: string, sortOrder: number) => Promise<unknown>

const number = async (ids: string[], set: SetPosition): Promise<void> => {
  for (const [i, id] of ids.entries()) await set(id, i + 1)
}

// Applies a drag and drop result. False when ids is not exactly the current list (it changed
// while the user was dragging).
export const applyOrder = async (current: Row[], ids: string[], set: SetPosition): Promise<boolean> => {
  const same = current.length === ids.length && new Set(ids).size === ids.length && current.every((r) => ids.includes(r.id))
  if (same) await number(ids, set)
  return same
}

const select = { id: true }

export const renumberCategories = async (tx: Prisma.TransactionClient): Promise<void> => {
  const rows = await tx.category.findMany({ orderBy: DISPLAY_ORDER, select })
  await number(rows.map((r) => r.id), (id, sortOrder) => tx.category.update({ where: { id }, data: { sortOrder } }))
}

export const renumberItems = async (tx: Prisma.TransactionClient, categoryId: string): Promise<void> => {
  const rows = await tx.menuItem.findMany({ where: { categoryId }, orderBy: DISPLAY_ORDER, select })
  await number(rows.map((r) => r.id), (id, sortOrder) => tx.menuItem.update({ where: { id }, data: { sortOrder } }))
}

// Archived groups and options are left alone: their old number means nothing, and they are
// appended at the end when they come back.
export const renumberGroups = async (tx: Prisma.TransactionClient): Promise<void> => {
  const rows = await tx.optionGroup.findMany({ where: { archivedAt: null }, orderBy: DISPLAY_ORDER, select })
  await number(rows.map((r) => r.id), (id, sortOrder) => tx.optionGroup.update({ where: { id }, data: { sortOrder } }))
}

export const renumberOptions = async (tx: Prisma.TransactionClient, groupId: string): Promise<void> => {
  const rows = await tx.option.findMany({ where: { groupId, archivedAt: null }, orderBy: DISPLAY_ORDER, select })
  await number(rows.map((r) => r.id), (id, sortOrder) => tx.option.update({ where: { id }, data: { sortOrder } }))
}
