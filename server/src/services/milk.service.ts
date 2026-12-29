// A drink may have at most one milk group, so that "which milk does this drink use" has one
// answer. Every management write that can change which groups a drink shows runs inside
// withSingleMilkGroup, which checks the resulting state and rolls back if it breaks the rule.
import { Prisma } from "@prisma/client"
import type { MilkConflict } from "@coffee/shared"
import { serializable } from "../lib/serializable.js"

export class MilkConflictError extends Error {
  constructor(readonly details: MilkConflict) {
    super(`These drinks would have two milk groups: ${details.items.join(", ")}`)
  }
}

// Archived groups do not count. Empty groups do: they become visible as soon as an option is
// added or unarchived, which would otherwise need checks of its own.
async function findConflicts(tx: Prisma.TransactionClient) {
  const items = await tx.menuItem.findMany({
    include: {
      excludedGroups: { select: { groupId: true } },
      category: {
        include: {
          optionGroups: {
            where: { group: { replacesMilk: true, archivedAt: null } },
            include: { group: { select: { id: true, name: true, nameDe: true, nameRo: true } } },
          },
        },
      },
    },
  })
  return items.flatMap((item) => {
    const groups = item.category.optionGroups
      .map((c) => c.group)
      .filter((g) => !item.excludedGroups.some((e) => e.groupId === g.id))
    return groups.length > 1 ? [{ item, groups }] : []
  })
}

// Runs a write and then verifies the rule, all in one transaction. hideOnConflict names a milk
// group to exclude on every drink that would otherwise end up with two; it is how the user says
// which one those drinks should not get. Serializable so that two concurrent edits cannot each
// pass the check and together break the rule. A write may run again after such a collision, so it
// must only touch the database through tx.
export async function withSingleMilkGroup<T>(
  write: (tx: Prisma.TransactionClient) => Promise<T>,
  hideOnConflict?: string,
): Promise<T> {
  return serializable(async (tx) => {
    const result = await write(tx)
    let conflicts = await findConflicts(tx)
    if (hideOnConflict) {
      const data = conflicts
        .filter((c) => c.groups.some((g) => g.id === hideOnConflict))
        .map((c) => ({ itemId: c.item.id, groupId: hideOnConflict }))
      if (data.length) {
        await tx.menuItemExcludedGroup.createMany({ data })
        conflicts = await findConflicts(tx)
      }
    }
    if (conflicts.length) {
      throw new MilkConflictError({
        groups: [...new Map(conflicts.flatMap((c) => c.groups).map((g) => [g.id, g])).values()],
        items: conflicts.map((c) => c.item.name),
      })
    }
    return result
  })
}
