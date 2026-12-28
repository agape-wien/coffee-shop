import type { Locator, Page } from "@playwright/test"
import { test, expect, openOrderScreen, openCustomize, dialog, optionButton, saveDialog, openManagement, atLeast48, type Shop, type Entry } from "./fixtures.js"
import { addItem, getCartLine } from "./helpers.js"

// Sort positions of categories, drinks, option groups and options: assigned by the server,
// unique, changed by drag and drop with mouse, finger or keyboard.

const handle = (page: Page, entry: Entry) => page.getByRole("button", { name: `Reorder: ${entry.name}`, exact: true })

const center = async (locator: Locator) => {
  await locator.scrollIntoViewIfNeeded()
  const box = (await locator.boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

const mouseDrag = async (page: Page, from: Locator, to: Locator) => {
  await center(to) // scroll first: both must be on screen before reading positions
  const a = await center(from)
  const b = await center(to)
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  await page.mouse.move(a.x, a.y + 10, { steps: 3 })
  await page.mouse.move(b.x, b.y + (b.y > a.y ? 8 : -8), { steps: 15 })
  await page.mouse.up()
}

// Real touch input rather than synthetic DOM events, so the browser applies touch-action.
// Chromium only (DevTools protocol).
const touchDrag = async (page: Page, from: Locator, to: Locator) => {
  await center(to)
  const a = await center(from)
  const b = await center(to)
  const cdp = await page.context().newCDPSession(page)
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", y?: number) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: y === undefined ? [] : [{ x: a.x, y }] })
  await touch("touchStart", a.y)
  const end = b.y + (b.y > a.y ? 8 : -8)
  for (let i = 1; i <= 20; i++) {
    await touch("touchMove", a.y + ((end - a.y) * i) / 20)
    await page.waitForTimeout(30)
  }
  await touch("touchEnd")
}

const keyboardMoveDown = async (page: Page, from: Locator) => {
  await from.focus()
  await page.keyboard.press("Space")
  await page.waitForTimeout(150) // dnd-kit measures before it accepts arrows
  await page.keyboard.press("ArrowDown")
  await page.waitForTimeout(250)
  await page.keyboard.press("Space")
}

// The names of the given entries, in the order the server lists them.
const orderOf = (list: { id: string; name: string }[], mine: Entry[]) =>
  list.filter((x) => mine.some((m) => m.id === x.id)).map((x) => x.name)

const numbers = (list: { sortOrder: number }[]) => list.map((x) => x.sortOrder)
const oneToN = (list: unknown[]) => list.map((_, i) => i + 1)

const twoByTwo = async (shop: Shop) => {
  const g1 = await shop.group("First", "MULTI")
  const g2 = await shop.group("Second", "MULTI")
  const o1 = await shop.option(g1.id, "Vanilla")
  const o2 = await shop.option(g1.id, "Cinnamon")
  await shop.option(g2.id, "Other")
  const c1 = await shop.category("Alpha", { optionGroupIds: [g1.id, g2.id] })
  const c2 = await shop.category("Beta")
  const d1 = await shop.drink(c1.id, "Mocha")
  const d2 = await shop.drink(c1.id, "Cortado")
  return { g1, g2, o1, o2, c1, c2, d1, d2 }
}

test("drag groups and options with the mouse; open order screens follow", async ({ screen, shop }) => {
  const m = await twoByTwo(shop)
  const order = await screen()
  await openOrderScreen(order, m.c1)
  await addItem(order, m.d1.name)
  await openCustomize(order, m.d1)
  await optionButton(order, m.o1).click()
  await optionButton(order, m.o2).click()
  await saveDialog(order)
  const line = getCartLine(order, m.d1.name)
  await expect(line).toContainText(new RegExp(`${m.o1.name}.*${m.o2.name}`))

  const page = await screen({ viewport: { width: 1024, height: 900 } })
  await openManagement(page, shop, "Options")
  await atLeast48(handle(page, m.o1))
  await mouseDrag(page, handle(page, m.o2), handle(page, m.o1))
  await expect.poll(async () => orderOf(await shop.options(m.g1.id), [m.o1, m.o2])).toEqual([m.o2.name, m.o1.name])
  await expect(line).toContainText(new RegExp(`${m.o2.name}.*${m.o1.name}`))

  await keyboardMoveDown(page, handle(page, m.o2))
  await expect.poll(async () => orderOf(await shop.options(m.g1.id), [m.o1, m.o2])).toEqual([m.o1.name, m.o2.name])

  await keyboardMoveDown(page, handle(page, m.g1))
  await expect.poll(async () => orderOf(await shop.groups(), [m.g1, m.g2])).toEqual([m.g2.name, m.g1.name])
  await openCustomize(order, m.d1)
  await expect(dialog(order).getByRole("group").first()).toHaveAttribute("aria-label", m.g2.name)
})

test("drag categories and drinks; open order screens follow and keep their tab", async ({ screen, shop }) => {
  const m = await twoByTwo(shop)
  const order = await screen()
  await openOrderScreen(order, m.c1)
  const tabs = order.getByTestId("menu-panel").getByRole("tab")
  const cards = order.getByTestId("menu-panel").getByRole("button").filter({ hasText: shop.tag })
  await expect(cards).toHaveText([new RegExp(m.d1.name), new RegExp(m.d2.name)])

  const page = await screen({ viewport: { width: 1024, height: 900 } })
  await openManagement(page, shop, "Menu")
  await atLeast48(handle(page, m.c1))
  const categories = async () => orderOf(await shop.categories(), [m.c1, m.c2])
  const drinks = async () => orderOf((await shop.categories()).find((c) => c.id === m.c1.id).items, [m.d1, m.d2])

  await mouseDrag(page, handle(page, m.c2), handle(page, m.c1))
  await expect.poll(categories).toEqual([m.c2.name, m.c1.name])
  await expect(tabs.filter({ hasText: shop.tag })).toHaveText([m.c2.name, m.c1.name])
  await expect(order.getByRole("tab", { name: m.c1.name })).toHaveAttribute("aria-selected", "true")
  await keyboardMoveDown(page, handle(page, m.c2))
  await expect.poll(categories).toEqual([m.c1.name, m.c2.name])

  await page.getByText(m.c1.name).click()
  await expect(handle(page, m.d2)).toBeVisible()
  await page.waitForTimeout(400) // accordion animation
  await mouseDrag(page, handle(page, m.d2), handle(page, m.d1))
  await expect.poll(drinks).toEqual([m.d2.name, m.d1.name])
  await expect(cards).toHaveText([new RegExp(m.d2.name), new RegExp(m.d1.name)])
  await keyboardMoveDown(page, handle(page, m.d2))
  await expect.poll(drinks).toEqual([m.d1.name, m.d2.name])

  await page.reload()
  await page.getByRole("tab", { name: "Menu" }).click()
  await page.getByText(m.c1.name).click()
  await expect(page.getByTestId("item-row").filter({ hasText: shop.tag })).toHaveText([new RegExp(m.d1.name), new RegExp(m.d2.name)])
})

test("drag with a finger", async ({ screen, shop }) => {
  const m = await twoByTwo(shop)
  const page = await screen({ viewport: { width: 800, height: 1100 }, hasTouch: true, isMobile: true })
  await openManagement(page, shop, "Options")
  await touchDrag(page, handle(page, m.o2), handle(page, m.o1))
  await expect.poll(async () => orderOf(await shop.options(m.g1.id), [m.o1, m.o2])).toEqual([m.o2.name, m.o1.name])

  await page.getByRole("tab", { name: "Menu" }).click()
  await touchDrag(page, handle(page, m.c2), handle(page, m.c1))
  await expect.poll(async () => orderOf(await shop.categories(), [m.c1, m.c2])).toEqual([m.c2.name, m.c1.name])
  await page.getByText(m.c1.name).click()
  await expect(handle(page, m.d2)).toBeVisible()
  await page.waitForTimeout(400)
  await touchDrag(page, handle(page, m.d2), handle(page, m.d1))
  await expect.poll(async () => orderOf((await shop.categories()).find((c) => c.id === m.c1.id).items, [m.d1, m.d2])).toEqual([m.d2.name, m.d1.name])
})

test("positions of options and groups stay unique", async ({ shop }) => {
  const group = await shop.group("Extras", "MULTI")
  const a = await shop.option(group.id, "A")
  const b = await shop.option(group.id, "B")
  const c = await shop.option(group.id, "C")
  const mine = async () => shop.options(group.id)

  // Rows sharing a number, as typed into the old number fields.
  await shop.prisma.option.updateMany({ where: { groupId: group.id }, data: { sortOrder: 1 } })
  await shop.prisma.optionGroup.update({ where: { id: group.id }, data: { sortOrder: 1 } })
  const d = await shop.option(group.id, "D")
  expect((await mine()).map((o) => o.id)).toEqual([a.id, b.id, c.id, d.id])
  expect(numbers(await mine())).toEqual([1, 2, 3, 4])
  await shop.group("Later", "MULTI")
  expect(numbers(await shop.groups())).toEqual(oneToN(await shop.groups()))

  // archived entries take no part; unarchived ones return at the end
  await shop.api("PATCH", `/management/options/${b.id}/archive`, { archived: true })
  expect(numbers(await mine())).toEqual([1, 2, 3])
  const url = `/management/option-groups/${group.id}/options/order`
  const ids = [d.id, a.id, c.id]
  expect((await shop.api("PUT", url, { ids })).status).toBe(200)
  await shop.api("PATCH", `/management/options/${b.id}/archive`, { archived: false })
  expect((await mine()).map((o) => o.id)).toEqual([d.id, a.id, c.id, b.id])
  expect((await shop.api("PUT", url, { ids })).code).toBe("STALE_ORDER")

  await Promise.all(["P", "Q", "R"].map((name) => shop.option(group.id, name)))
  expect(numbers(await mine())).toEqual(oneToN(await mine()))
})

test("positions of categories and drinks stay unique", async ({ shop }) => {
  const c1 = await shop.category("One")
  const c2 = await shop.category("Two")
  const a = await shop.drink(c1.id, "A")
  const b = await shop.drink(c1.id, "B")
  const items = async (categoryId: string) => (await shop.categories()).find((c) => c.id === categoryId).items as any[]

  await shop.prisma.menuItem.updateMany({ where: { categoryId: c1.id }, data: { sortOrder: 1 } })
  await shop.prisma.category.updateMany({ where: { id: { in: [c1.id, c2.id] } }, data: { sortOrder: 1 } })
  // editing keeps the order while numbers still collide
  await shop.api("PUT", `/management/items/${a.id}`, { description: "touched" })
  expect((await items(c1.id)).map((i) => i.id)).toEqual([a.id, b.id])

  const c = await shop.drink(c1.id, "C")
  expect((await items(c1.id)).map((i) => i.id)).toEqual([a.id, b.id, c.id])
  expect(numbers(await items(c1.id))).toEqual([1, 2, 3])
  await shop.category("Three")
  expect(numbers(await shop.categories())).toEqual(oneToN(await shop.categories()))

  // moving appends in the target, deleting closes the gap
  await shop.drink(c2.id, "X")
  await shop.api("PUT", `/management/items/${a.id}`, { categoryId: c2.id })
  expect(numbers(await items(c1.id))).toEqual([1, 2])
  expect((await items(c2.id)).at(-1).id).toBe(a.id)
  expect(numbers(await items(c2.id))).toEqual([1, 2])
  await shop.api("DELETE", `/management/items/${b.id}`)
  expect(numbers(await items(c1.id))).toEqual([1])
  await shop.api("DELETE", `/management/items/${c.id}`)
  await shop.api("DELETE", `/management/categories/${c1.id}`)
  expect(numbers(await shop.categories())).toEqual(oneToN(await shop.categories()))

  // a client cannot set a number, and a stale list is refused
  await shop.api("PUT", `/management/items/${a.id}`, { sortOrder: 99 })
  expect(numbers(await items(c2.id))).toEqual([1, 2])
  expect((await shop.api("PUT", "/management/categories/order", { ids: [c2.id] })).code).toBe("STALE_ORDER")
  expect((await shop.api("PUT", `/management/categories/${c2.id}/items/order`, { ids: [a.id] })).code).toBe("STALE_ORDER")
})
