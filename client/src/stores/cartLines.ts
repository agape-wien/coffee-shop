// Pure rules for cart lines: which line a menu press may add to, and how customizing splits and
// merges lines. Kept free of runtime imports so node:test can run it directly.
import type { DrinkOption, MenuItem } from "@coffee/shared"

// Each cart entry is a separate line, not just a quantity on a menu item.
// This is intentional: the same item can appear multiple times with different options or notes
// (e.g. two flat whites — one cold milk, one oat milk). lineId is a client-only UUID
// used as the stable React key and store operation target. It is never sent to the server.
export interface CartLine {
  lineId: string
  menuItem: MenuItem
  quantity: number
  notes: string
  // Copies taken at selection time, so the line can still name an option that has since been
  // archived. Only the IDs are sent to the server.
  options: DrinkOption[]
}

// A line without options and notes: the only kind a menu card press may add to.
export const isPlain = (l: CartLine): boolean => l.notes === "" && l.options.length === 0

// Selection order does not matter, only which options are chosen.
const sameOptions = (a: DrinkOption[], b: DrinkOption[]): boolean =>
  a.length === b.length && a.every((o) => b.some((p) => p.id === o.id))

export const sameChoice = (l: CartLine, notes: string, options: DrinkOption[]): boolean =>
  l.notes === notes && sameOptions(l.options, options)

// Lines merge only for the same drink with the same options and BOTH notes empty. A note is
// free text meant for one particular drink, so even identical notes stay separate.
const canMerge = (a: CartLine, b: CartLine): boolean =>
  a.menuItem.id === b.menuItem.id && a.notes === "" && b.notes === "" && sameOptions(a.options, b.options)

// Applies a dialog save to `count` drinks of a line. Fewer than the line's quantity splits it:
// the remainder keeps what it had, the customized drinks become a new line below. Either way, if
// another line already matches the customized drinks, they are added to it where it stands.
// Returns the same array when nothing changes.
export const applyCustomization = (
  cart: CartLine[],
  lineId: string,
  notes: string,
  options: DrinkOption[],
  count: number,
  newLineId: () => string,
): CartLine[] => {
  const line = cart.find((l) => l.lineId === lineId)
  if (!line || sameChoice(line, notes, options)) return cart

  const split = count < line.quantity
  const changed: CartLine = split
    ? { ...line, lineId: newLineId(), quantity: count, notes, options }
    : { ...line, notes, options }
  const target = cart.find((l) => l.lineId !== lineId && canMerge(l, changed))

  return cart.flatMap((l) => {
    // options: the freshly saved copies carry the newest names
    if (l === target) return [{ ...l, options, quantity: l.quantity + changed.quantity }]
    if (l !== line) return [l]
    const remainder = split ? [{ ...line, quantity: line.quantity - count }] : []
    return target ? remainder : [...remainder, changed]
  })
}
