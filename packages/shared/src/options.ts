import type { LocalizedName, OptionGroup } from "./types.js"

// The single answer to "which option groups does this drink show", used by the ordering
// dialog (what to render) and the order API (what to accept), so the two cannot drift.
//
// A drink shows its category's groups minus the ones excluded for that drink. There are no
// per-drink additions. Archived groups and options are dropped, and so is a group left with
// no options. Sold-out options stay in the result: they are displayed, just not selectable.
export const getDrinkOptionGroups = (
  groups: OptionGroup[],
  categoryGroupIds: string[],
  excludedGroupIds: string[],
): OptionGroup[] =>
  groups
    .filter((g) => !g.archived && categoryGroupIds.includes(g.id) && !excludedGroupIds.includes(g.id))
    .map((g) => ({ ...g, options: g.options.filter((o) => !o.archived) }))
    .filter((g) => g.options.length > 0)

// Name in the viewer's language, falling back to EN when there is no translation.
export const localizedName = (entry: LocalizedName, lang: string): string => {
  if (lang === "de") return entry.nameDe || entry.name
  if (lang === "ro") return entry.nameRo || entry.name
  return entry.name
}
