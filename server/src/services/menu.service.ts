// Read side of the menu and drink options, shared by the public menu endpoint, the menu:updated
// broadcast, management and order validation.
import type { ManagedOptionGroup, MenuSnapshot } from "@coffee/shared"
import prisma from "../lib/prisma.js"

// Every option group including archived groups and options. Callers filter as needed.
export async function getOptionGroups(): Promise<ManagedOptionGroup[]> {
  const groups = await prisma.optionGroup.findMany({
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    include: {
      categories: { select: { categoryId: true } },
      options: {
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        include: { _count: { select: { orderItems: true } } },
      },
    },
  })
  return groups.map(({ archivedAt, categories, options, ...group }) => ({
    ...group,
    archived: archivedAt !== null,
    categoryIds: categories.map((c) => c.categoryId),
    locked: options.some((o) => o._count.orderItems > 0),
    options: options.map(({ archivedAt: optionArchivedAt, _count, ...option }) => ({
      ...option,
      archived: optionArchivedAt !== null,
      locked: _count.orderItems > 0,
    })),
  }))
}

// What the ordering screen sees: non-paused categories, available items, active option groups
// and options (sold-out ones included so they can be shown greyed out).
export async function getMenuSnapshot(): Promise<MenuSnapshot> {
  const [categories, groups] = await Promise.all([
    prisma.category.findMany({
      where: { paused: false },
      orderBy: { sortOrder: "asc" },
      include: {
        optionGroups: { select: { groupId: true } },
        items: {
          where: { available: true },
          orderBy: { sortOrder: "asc" },
          include: {
            translations: { select: { language: true, description: true, composition: true } },
            excludedGroups: { select: { groupId: true } },
          },
        },
      },
    }),
    getOptionGroups(),
  ])
  return {
    categories: categories.map(({ optionGroups, items, ...category }) => ({
      ...category,
      optionGroupIds: optionGroups.map((g) => g.groupId),
      items: items.map(({ excludedGroups, ...item }) => ({
        ...item,
        excludedGroupIds: excludedGroups.map((e) => e.groupId),
      })),
    })),
    optionGroups: groups
      .filter((g) => !g.archived)
      .map(({ categoryIds: _categoryIds, locked: _groupLocked, ...g }) => ({
        ...g,
        options: g.options.filter((o) => !o.archived).map(({ locked: _locked, ...o }) => o),
      })),
  }
}
