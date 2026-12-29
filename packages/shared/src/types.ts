// Canonical transport types for the coffee shop system.
// These are plain object shapes safe to serialize over HTTP and Socket.io.
// Prisma model types live server-side only; these are what the client sees.

export type ItemType = 'COFFEE' | 'OTHER'

// Lifecycle of one part (coffee or other) within an order.
// An order has up to two parts depending on which item types it contains.
// There is no separate order-level status — everything is tracked here.
export type PartStatus = 'PENDING' | 'IN_PROGRESS' | 'DONE' | 'PICKED_UP' | 'CANCELLED'

export type OrderPart = 'coffee' | 'other'

export interface Category {
  id: string
  name: string
  sortOrder: number
  paused: boolean
}

export interface MenuItemTranslation {
  language: string
  description: string | null
  composition: string | null
}

export interface MenuItem {
  id: string
  name: string
  description: string | null
  composition: string | null
  imageUrl: string | null
  available: boolean
  sortOrder: number
  type: ItemType
  ee: number
  me: number
  categoryId: string
  // Per-language overrides. EN text is in the base fields above; this array holds DE, RO, etc.
  // Ordering view picks the entry matching the active language and falls back to the base fields.
  translations: MenuItemTranslation[]
}

// 'SINGLE' = pick one (milk, temperature), 'MULTI' = pick any (extras).
export type SelectionRule = 'SINGLE' | 'MULTI'

// EN name is required; DE and RO fall back to it (see localizedName).
export interface LocalizedName {
  name: string
  nameDe: string | null
  nameRo: string | null
}

export interface DrinkOption extends LocalizedName {
  id: string
  groupId: string
  sortOrder: number
  // false = temporarily sold out: shown greyed out, not selectable
  available: boolean
  archived: boolean
  // Stock effect. Stored only for now; no summary reads it yet.
  extraEspresso: number
}

export interface OptionGroup extends LocalizedName {
  id: string
  rule: SelectionRule
  sortOrder: number
  archived: boolean
  // Milk group: each option is a milk type replacing the drink's milk. SINGLE groups only.
  replacesMilk: boolean
  options: DrinkOption[]
}

// Management view. locked = ordered at least once, so the server rejects changes to the stock
// effect: extraEspresso on an option, replacesMilk on a group.
export type ManagedOption = DrinkOption & { locked: boolean }
export type ManagedOptionGroup = Omit<OptionGroup, 'options'> & {
  options: ManagedOption[]
  categoryIds: string[]
  locked: boolean
}

// details of a 409 MILK_CONFLICT: the drinks that would end up with two milk groups.
export interface MilkConflict {
  groups: (LocalizedName & { id: string })[]
  items: string[]
}

export interface MenuSnapshot {
  categories: (Category & {
    optionGroupIds: string[]
    items: (MenuItem & { excludedGroupIds: string[] })[]
  })[]
  // Active (non-archived) groups with their active options, sold-out ones included.
  optionGroups: OptionGroup[]
}

export interface Table {
  id: string
  number: number
  label: string | null
}

export interface OrderItem {
  id: string
  orderId: string
  menuItemId: string
  menuItem: Pick<MenuItem, 'id' | 'name' | 'type'>
  quantity: number
  notes: string | null
  // Resolved from the referenced option rows at read time, so a rename shows on old orders
  // and archived options still resolve.
  options: OrderItemOption[]
  // No status — tracked at the part level on Order
}

export type OrderItemOption = LocalizedName & { id: string }

// Why the server refused an order. The client translates these (order.errors.<code>).
export type OrderRejectionCode =
  | 'ITEM_UNAVAILABLE'
  | 'TABLE_NOT_FOUND'
  | 'OPTION_UNKNOWN'
  | 'OPTION_ARCHIVED'
  | 'OPTION_SOLD_OUT'
  | 'OPTION_NOT_FOR_DRINK'
  | 'OPTION_ONE_PER_GROUP'

export interface Order {
  id: string
  number: number
  tableId: string
  // Null when the order contains no items of that type
  coffeeStatus: PartStatus | null
  otherStatus: PartStatus | null
  items: OrderItem[]
  createdAt: string  // ISO 8601 — Dates are strings over the wire
  updatedAt: string
}

// ─── Socket.io event payloads ─────────────────────────────────────────────────

export interface ViewJoinPayload {
  room: string
}

export interface OrderPartActionPayload {
  orderId: string
  part: OrderPart
}

export interface OrderCancelPayload {
  orderId: string
}
