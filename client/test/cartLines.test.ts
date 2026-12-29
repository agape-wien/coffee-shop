// Unit tests for the cart line rules. Plain node:test; Node strips the types itself.
import { test } from "node:test"
import assert from "node:assert/strict"
import { applyCustomization, type CartLine } from "../src/stores/cartLines.ts"

const option = (id: string) => ({ id }) as CartLine["options"][number]
const cold = option("cold")
const oat = option("oat")

const line = (lineId: string, quantity: number, options: CartLine["options"] = [], notes = "", drink = "latte"): CartLine =>
  ({ lineId, quantity, options, notes, menuItem: { id: drink } as CartLine["menuItem"] })

const summary = (cart: CartLine[]) =>
  cart.map((l) => [l.lineId, l.quantity, l.options.map((o) => o.id).sort().join("+"), l.notes].join(":"))

const save = (cart: CartLine[], lineId: string, options: CartLine["options"], count: number, notes = "") =>
  summary(applyCustomization(cart, lineId, notes, options, count, () => "new"))

test("fewer than all splits the line below itself", () => {
  const cart = [line("a", 3), line("b", 1, [], "", "mocha")]
  assert.deepEqual(save(cart, "a", [oat], 2), ["a:1::", "new:2:oat:", "b:1::"])
})

test("split drinks join an existing line with the same options, which keeps its place", () => {
  const cart = [line("cold", 1, [cold]), line("oat", 5, [oat])]
  assert.deepEqual(save(cart, "oat", [cold], 2), ["cold:3:cold:", "oat:3:oat:"])
})

test("changing a whole line merges it too, also into a line further down", () => {
  const cart = [line("oat", 2, [oat]), line("x", 1, [], "", "mocha"), line("cold", 1, [cold])]
  assert.deepEqual(save(cart, "oat", [cold], 2), ["x:1::", "cold:3:cold:"])
})

test("removing all options merges back into the plain line", () => {
  const cart = [line("plain", 1), line("oat", 2, [oat])]
  assert.deepEqual(save(cart, "oat", [], 2), ["plain:3::"])
})

test("the order in which options were picked does not matter", () => {
  const cart = [line("a", 1, [cold, oat]), line("b", 2)]
  assert.deepEqual(save(cart, "b", [oat, cold], 2), ["a:3:cold+oat:"])
})

test("lines with a note never merge, not even identical ones", () => {
  const noted = [line("a", 1, [oat], "hot"), line("b", 1)]
  assert.deepEqual(save(noted, "b", [oat], 1, "hot"), ["a:1:oat:hot", "b:1:oat:hot"])
  assert.deepEqual(save(noted, "b", [oat], 1), ["a:1:oat:hot", "b:1:oat:"])
})

test("another drink with the same options stays separate", () => {
  const cart = [line("a", 1, [oat], "", "mocha"), line("b", 1)]
  assert.deepEqual(save(cart, "b", [oat], 1), ["a:1:oat:", "b:1:oat:"])
})

test("a split where only the note changes works", () => {
  assert.deepEqual(save([line("a", 3, [oat])], "a", [oat], 1, "extra hot"), ["a:2:oat:", "new:1:oat:extra hot"])
})

test("saving without a change leaves the cart alone", () => {
  const cart = [line("a", 3, [oat])]
  assert.equal(applyCustomization(cart, "a", "", [oat], 1, () => "new"), cart)
})
