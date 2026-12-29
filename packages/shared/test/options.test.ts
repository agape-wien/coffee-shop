// Unit tests for the shared option logic. Plain node:test; Node strips the types itself.
import { test } from "node:test"
import assert from "node:assert/strict"
import { getDrinkOptionGroups, localizedName } from "../src/options.ts"
import type { DrinkOption, OptionGroup } from "../src/types.ts"

const option = (id: string, extra: Partial<DrinkOption> = {}): DrinkOption => ({
  id, groupId: "g", name: id, nameDe: null, nameRo: null, sortOrder: 1,
  available: true, archived: false, extraEspresso: 0, ...extra,
})

const group = (id: string, options: DrinkOption[], extra: Partial<OptionGroup> = {}): OptionGroup => ({
  id, name: id, nameDe: null, nameRo: null, rule: "SINGLE", sortOrder: 1,
  archived: false, replacesMilk: false, options, ...extra,
})

const ids = (groups: OptionGroup[]) => groups.map((g) => g.id)

test("a drink shows its category's groups, in the given order", () => {
  const groups = [group("milk", [option("oat")]), group("temp", [option("cold")]), group("food", [option("jam")])]
  assert.deepEqual(ids(getDrinkOptionGroups(groups, ["temp", "milk"], [])), ["milk", "temp"])
})

test("excluded and archived groups are dropped", () => {
  const groups = [
    group("milk", [option("oat")]),
    group("temp", [option("cold")]),
    group("old", [option("x")], { archived: true }),
  ]
  assert.deepEqual(ids(getDrinkOptionGroups(groups, ["milk", "temp", "old"], ["temp"])), ["milk"])
})

test("archived options are dropped, sold-out ones stay", () => {
  const groups = [group("milk", [option("oat", { available: false }), option("soy", { archived: true })])]
  const [shown] = getDrinkOptionGroups(groups, ["milk"], [])
  assert.deepEqual(shown?.options.map((o) => o.id), ["oat"])
})

test("a group without offered options is not shown", () => {
  const groups = [group("empty", []), group("gone", [option("x", { archived: true })])]
  assert.deepEqual(getDrinkOptionGroups(groups, ["empty", "gone"], []), [])
})

test("names follow the viewer's language and fall back to English", () => {
  const name = { name: "Oat", nameDe: "Hafer", nameRo: null }
  assert.equal(localizedName(name, "de"), "Hafer")
  assert.equal(localizedName(name, "ro"), "Oat")
  assert.equal(localizedName(name, "en"), "Oat")
})
