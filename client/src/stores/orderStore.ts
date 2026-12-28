// Manages all state for the ordering flow: building a cart and submitting it.
// tableId always has a value — it defaults to BAR_TABLE_ID on mount and staff can change it.
// QR mode overrides tableId via setTableId() after resolving the token.
import { create } from 'zustand'
import type { DrinkOption, MenuItem, OrderRejectionCode } from '@coffee/shared'
import { BAR_TABLE_ID } from '@coffee/shared'

// crypto.randomUUID() requires a secure context (HTTPS or localhost).
// On plain HTTP over a local network IP the API is absent, so we fall back to
// a Math.random()-based v4 UUID. lineId is client-only and never stored in the DB,
// so cryptographic quality is not needed here.
function newLineId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.random() * 16 | 0
    return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16)
  })
}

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
const isPlain = (l: CartLine): boolean => l.notes === '' && l.options.length === 0

const sameChoice = (l: CartLine, notes: string, options: DrinkOption[]): boolean =>
  l.notes === notes &&
  l.options.length === options.length &&
  options.every((o) => l.options.some((p) => p.id === o.id))

const REJECTION_CODES: OrderRejectionCode[] = [
  'ITEM_UNAVAILABLE', 'TABLE_NOT_FOUND', 'OPTION_UNKNOWN', 'OPTION_ARCHIVED',
  'OPTION_SOLD_OUT', 'OPTION_NOT_FOR_DRINK', 'OPTION_ONE_PER_GROUP',
]

// Why the last submit failed. code is set when the server rejected the cart's content; the
// names let the UI say which option or drink, in the viewer's language.
export interface SubmitError {
  message: string
  code?: OrderRejectionCode
  option?: DrinkOption
  item?: string
}

interface OrderState {
  cart: CartLine[]
  tableId: string
  // Stored as a string because it comes from a text input. Empty string = let server assign
  // from the daily counter. '1'–'999' = staff override (used when switching paper blocks
  // mid-shift — overriding also resets the counter so auto-increment resumes from there).
  orderNumber: string
  submitting: boolean
  submitError: SubmitError | null

  addItem: (item: MenuItem) => void
  removeItem: (lineId: string) => void
  setQuantity: (lineId: string, qty: number) => void
  customizeLine: (lineId: string, notes: string, options: DrinkOption[], count: number) => void
  setTableId: (id: string) => void
  setOrderNumber: (n: string) => void
  submit: () => Promise<void>
  resetCart: () => void
}

export const useOrderStore = create<OrderState>((set, get) => ({
  cart: [],
  tableId: BAR_TABLE_ID,
  orderNumber: '',
  submitting: false,
  submitError: null,

  addItem: (item) =>
    set((state) => {
      // Find the accumulator line — the line for this item with no notes and no options.
      // Customized lines are locked: a menu card press never modifies them.
      const accLine = state.cart.find((l) => l.menuItem.id === item.id && isPlain(l))
      if (accLine) {
        return {
          cart: state.cart.map((l) =>
            l.lineId === accLine.lineId ? { ...l, quantity: l.quantity + 1 } : l
          ),
        }
      }
      return {
        cart: [
          ...state.cart,
          { lineId: newLineId(), menuItem: item, quantity: 1, notes: '', options: [] },
        ],
      }
    }),

  removeItem: (lineId) =>
    set((state) => ({ cart: state.cart.filter((l) => l.lineId !== lineId) })),

  setQuantity: (lineId, qty) => {
    if (qty <= 0) { get().removeItem(lineId); return }
    set((state) => ({
      cart: state.cart.map((l) => l.lineId === lineId ? { ...l, quantity: qty } : l),
    }))
  },

  // Applies notes and options to `count` drinks of a line. Fewer than the line's quantity
  // splits it: the remainder keeps what it had, the customized drinks become a new line below.
  customizeLine: (lineId, notes, options, count) =>
    set((state) => {
      const line = state.cart.find((l) => l.lineId === lineId)
      if (!line || sameChoice(line, notes, options)) return {}
      const changed = count >= line.quantity
        ? [{ ...line, notes, options }]
        : [
            { ...line, quantity: line.quantity - count },
            { ...line, lineId: newLineId(), quantity: count, notes, options },
          ]
      return {
        cart: state.cart.flatMap((l) => (l.lineId === lineId ? changed : [l])),
        submitError: null,
      }
    }),

  setTableId: (id) => set({ tableId: id }),
  setOrderNumber: (n) => set({ orderNumber: n }),

  // Sends the cart to POST /api/v1/orders. On success, clears the cart so staff can
  // immediately start the next order. The number field is omitted when empty so the
  // server falls back to its daily counter.
  submit: async () => {
    const { cart, tableId, orderNumber } = get()
    set({ submitting: true, submitError: null })

    const trimmed = orderNumber.trim()
    const parsedNumber = trimmed !== '' ? parseInt(trimmed, 10) : undefined

    try {
      const res = await fetch('/api/v1/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tableId,
          ...(parsedNumber !== undefined ? { number: parsedNumber } : {}),
          items: cart.map((l) => ({
            menuItemId: l.menuItem.id,
            quantity: l.quantity,
            ...(l.notes ? { notes: l.notes } : {}),
            ...(l.options.length ? { optionIds: l.options.map((o) => o.id) } : {}),
          })),
        }),
      })
      const json = await res.json() as {
        error?: string
        code?: OrderRejectionCode
        details?: { optionId?: string; menuItemId?: string }
      }
      if (!res.ok) {
        // The cart is left untouched so staff can fix the offending line and resubmit.
        const line = cart.find((l) => l.menuItem.id === json.details?.menuItemId)
        set({
          submitting: false,
          submitError: {
            message: json.error ?? 'Failed to place order',
            code: REJECTION_CODES.find((c) => c === json.code),
            item: line?.menuItem.name,
            option: cart.flatMap((l) => l.options).find((o) => o.id === json.details?.optionId),
          },
        })
        return
      }
      set({ submitting: false })
      get().resetCart()
    } catch (err) {
      set({ submitting: false, submitError: { message: err instanceof Error ? err.message : 'Unknown error' } })
    }
  },

  // Intentionally does not reset orderNumber — CartPanel re-fetches the next number from
  // the API immediately after submit. Clearing here would cause a blank field flash
  // before the fetch resolves.
  resetCart: () => set({
    cart: [],
    submitting: false,
    submitError: null,
  }),
}))
