import { test, expect, openOrderScreen, openCustomize, dialog, optionButton, saveDialog, openManagement, atLeast48 } from "./fixtures.js"
import { addItem, getCartLine, placeOrder, selectCategory } from "./helpers.js"

// Predefined drink options on the ordering view and everywhere an order line is shown.

test("dialog: rules per group, nothing preselected, exclusions", async ({ page, shop }) => {
  const m = await shop.standardMenu()
  await openOrderScreen(page, m.bar)

  await addItem(page, m.cappuccino.name)
  await expect(dialog(page)).toHaveCount(0) // a plain drink costs no extra taps
  await atLeast48(page.getByRole("button", { name: `Edit ${m.cappuccino.name}` }))
  await openCustomize(page, m.cappuccino)
  await expect(dialog(page).locator("[aria-pressed=true]")).toHaveCount(0)
  for (const option of [m.oat, m.lactoseFree, m.shot, m.sugar]) await atLeast48(optionButton(page, option))

  await optionButton(page, m.lactoseFree).click()
  await optionButton(page, m.oat).click()
  await expect(optionButton(page, m.lactoseFree)).toHaveAttribute("aria-pressed", "false") // pick one
  await optionButton(page, m.shot).click()
  await optionButton(page, m.sugar).click()
  await expect(dialog(page).locator("[aria-pressed=true]")).toHaveCount(3) // pick any
  await dialog(page).getByRole("button", { name: "Cancel" }).click()
  await expect(getCartLine(page, m.cappuccino.name)).not.toContainText(m.oat.name)

  // excluded for this drink only
  await addItem(page, m.ristretto.name)
  await openCustomize(page, m.ristretto)
  await expect(optionButton(page, m.oat)).toBeVisible()
  await expect(optionButton(page, m.sugar)).toHaveCount(0)
  await dialog(page).getByRole("button", { name: "Cancel" }).click()

  // a category without groups offers only the note
  await selectCategory(page, m.snacks.name)
  await addItem(page, m.cookie.name)
  await openCustomize(page, m.cookie)
  await expect(dialog(page).getByRole("group")).toHaveCount(0)
  await expect(dialog(page).getByPlaceholder("Notes (e.g. oat milk, no sugar)")).toBeFocused()
})

test("apply to X of Y splits the line; a customized line is never added to", async ({ page, shop }) => {
  const m = await shop.standardMenu()
  await openOrderScreen(page, m.bar)
  for (let i = 0; i < 3; i++) await addItem(page, m.cappuccino.name)

  await openCustomize(page, m.cappuccino)
  await expect(dialog(page).getByTestId("apply-to")).toHaveText("Apply to 3 of 3")
  await optionButton(page, m.oat).click()
  await dialog(page).getByRole("button", { name: "Fewer drinks" }).click()
  await dialog(page).getByRole("button", { name: "Fewer drinks" }).click()
  await expect(dialog(page).getByTestId("apply-to")).toHaveText("Apply to 1 of 3")
  await saveDialog(page)

  const lines = getCartLine(page, m.cappuccino.name)
  await expect(lines).toHaveCount(2)
  await addItem(page, m.cappuccino.name)
  await expect(lines).toHaveCount(2)
  await expect(lines.getByTestId("cart-quantity")).toHaveText(["3", "1"])
  await expect(lines.nth(1)).toContainText(m.oat.name)
})

test("apply to X of Y is only offered once options or the note differ", async ({ page, shop }) => {
  const m = await shop.standardMenu()
  await openOrderScreen(page, m.bar)
  for (let i = 0; i < 3; i++) await addItem(page, m.cappuccino.name)
  await openCustomize(page, m.cappuccino)

  const fewer = dialog(page).getByRole("button", { name: "Fewer drinks" })
  const applyTo = dialog(page).getByTestId("apply-to")
  const hint = dialog(page).getByText("Change an option or the note")
  await expect(fewer).toBeDisabled()
  await expect(hint).toBeVisible()

  await optionButton(page, m.oat).click()
  await expect(hint).toHaveCount(0)
  await fewer.click()
  await expect(applyTo).toHaveText("Apply to 2 of 3")
  await optionButton(page, m.oat).click() // back to what the line has
  await expect(fewer).toBeDisabled()
  await expect(applyTo).toHaveText("Apply to 3 of 3")

  // a note alone is a change and splits
  await dialog(page).getByPlaceholder("Notes (e.g. oat milk, no sugar)").fill("extra hot")
  await fewer.click()
  await fewer.click()
  await saveDialog(page)
  const lines = getCartLine(page, m.cappuccino.name)
  await expect(lines.getByTestId("cart-quantity")).toHaveText(["2", "1"])
  await expect(lines.nth(1)).toContainText("extra hot")
})

test("lines with the same options and no note merge into the existing one", async ({ page, shop }) => {
  const m = await shop.standardMenu()
  await openOrderScreen(page, m.bar)
  const lines = getCartLine(page, m.cappuccino.name)
  const quantities = lines.getByTestId("cart-quantity")
  // Opens line n, toggles the options and saves for `count` of its drinks.
  const edit = async (n: number, options: typeof m.oat[], count: number, of: number) => {
    await lines.nth(n).getByRole("button", { name: `Edit ${m.cappuccino.name}` }).click()
    for (const option of options) await optionButton(page, option).click()
    for (let i = of; i > count; i--) await dialog(page).getByRole("button", { name: "Fewer drinks" }).click()
    await saveDialog(page)
  }

  // one with sugar, five with oat
  for (let i = 0; i < 6; i++) await addItem(page, m.cappuccino.name)
  await edit(0, [m.oat], 5, 6)
  await edit(0, [m.sugar], 1, 1)
  await expect(quantities).toHaveText(["1", "5"])

  // two of the oat ones become sugar instead: they join the first line
  await edit(1, [m.oat, m.sugar], 2, 5)
  await expect(quantities).toHaveText(["3", "3"])
  await expect(lines.nth(0)).toContainText(m.sugar.name)
  await expect(lines.nth(0)).not.toContainText(m.oat.name)

  // picked in the opposite order, both still count as the same set
  await edit(0, [m.oat], 3, 3) // sugar, then oat
  await edit(1, [m.sugar], 3, 3) // oat, then sugar
  await expect(quantities).toHaveText(["6"])

  // identical notes keep lines apart
  for (let i = 0; i < 2; i++) await addItem(page, m.cappuccino.name)
  for (const n of [1, 0]) {
    await lines.nth(n).getByRole("button", { name: `Edit ${m.cappuccino.name}` }).click()
    if (n === 1) for (const option of [m.oat, m.sugar]) await optionButton(page, option).click()
    await dialog(page).getByPlaceholder("Notes (e.g. oat milk, no sugar)").fill("same note")
    await saveDialog(page)
  }
  await expect(quantities).toHaveText(["6", "2"])

  const response = page.waitForResponse((r) => r.url().endsWith("/api/v1/orders") && r.request().method() === "POST")
  await placeOrder(page)
  const order = (await (await response).json() as { data: { items: { quantity: number }[] } }).data
  expect(order.items.map((i) => i.quantity).sort()).toEqual([2, 6])
})

test("options and note show on every staff screen, by ID and in the viewer's language", async ({ screen, shop }) => {
  const m = await shop.standardMenu()
  const order = await screen()
  const barista = await screen()
  const counter = await screen()
  await barista.goto("/barista")
  await counter.goto("/counter")
  await openOrderScreen(order, m.bar)

  await addItem(order, m.cappuccino.name)
  await openCustomize(order, m.cappuccino)
  for (const option of [m.oat, m.shot, m.sugar]) await optionButton(order, option).click()
  await dialog(order).getByPlaceholder("Notes (e.g. oat milk, no sugar)").fill("very hot")
  await saveDialog(order)
  const response = order.waitForResponse((r) => r.url().endsWith("/api/v1/orders") && r.request().method() === "POST")
  await placeOrder(order)
  const orderId = (await (await response).json() as { data: { id: string } }).data.id

  const text = `${m.oat.name}, ${m.shot.name}, ${m.sugar.name} — very hot`
  const card = barista.locator(`[data-orderid="${orderId}"]`)
  await expect(card).toContainText(text) // live snapshot
  await barista.reload()
  await expect(card).toContainText(text) // initial load

  await order.getByRole("tab", { name: /Open/ }).click()
  const openCard = order.getByTestId("cart-panel").locator(`[data-orderid="${orderId}"]`)
  await expect(openCard).toContainText(text)

  await card.click()
  await barista.getByTestId("barista-inprogress").locator(`[data-orderid="${orderId}"]`).click()
  const badge = counter.locator(`[data-orderid="${orderId}"]`)
  await expect(badge).toContainText(text)

  // renaming changes old orders, on screens that are already open
  const renamed = `Brown sugar ${shop.tag}`
  await shop.api("PUT", `/management/options/${m.sugar.id}`, { name: renamed })
  await expect(badge).toContainText(renamed)
  await expect(openCard).toContainText(renamed)

  // archived options still resolve
  await shop.api("PATCH", `/management/options/${m.shot.id}/archive`, { archived: true })
  await counter.reload()
  await expect(badge).toContainText(m.shot.name)

  const management = await screen()
  await openManagement(management, shop, "Orders")
  await management.getByText("Bar", { exact: true }).first().click()
  await expect(management.getByText(renamed)).toBeVisible()

  try {
    await shop.api("PUT", "/management/settings/language", { language: "de" })
    await counter.reload()
    await expect(badge).toContainText(`Hafer ${shop.tag}`)
    await expect(badge).toContainText(renamed) // no German name: English
  } finally {
    await shop.api("PUT", "/management/settings/language", { language: "en" })
  }
})

test("menu changes reach the open cart; a rejected order keeps it", async ({ page, shop }) => {
  const m = await shop.standardMenu()
  await openOrderScreen(page, m.bar)
  await addItem(page, m.cappuccino.name)
  await openCustomize(page, m.cappuccino)
  await optionButton(page, m.oat).click()
  const oat = `/management/options/${m.oat.id}`
  const line = getCartLine(page, m.cappuccino.name)

  await shop.api("PATCH", `${oat}/availability`, { available: false })
  await expect(optionButton(page, m.oat)).toContainText("Sold out")
  await expect(optionButton(page, m.oat)).toBeEnabled() // picked before: can still be removed
  await saveDialog(page)
  await expect(line).toContainText(`${m.oat.name} — Sold out`)

  const nextNumber = async () => (await shop.api("GET", "/orders/next-number")).data.number as number
  const before = await nextNumber()
  await page.getByTestId("place-order-btn").click()
  await expect(page.getByRole("alert")).toContainText(`"${m.oat.name}" is sold out`)
  await expect(line).toHaveCount(1)
  expect(await nextNumber()).toBe(before)

  await openCustomize(page, m.cappuccino)
  await optionButton(page, m.oat).click()
  await expect(optionButton(page, m.oat)).toBeDisabled()
  await dialog(page).getByRole("button", { name: "Cancel" }).click()

  await shop.api("PATCH", `${oat}/availability`, { available: true })
  await shop.api("PATCH", `${oat}/archive`, { archived: true })
  await expect(line).toContainText("No longer offered")
  await openCustomize(page, m.cappuccino)
  await expect(dialog(page).getByRole("alert")).toContainText(m.oat.name)
  await expect(optionButton(page, m.oat)).toHaveCount(0)
  await dialog(page).getByRole("button", { name: "Cancel" }).click()

  await shop.api("PATCH", `${oat}/archive`, { archived: false })
  await expect(line).not.toContainText("No longer offered")
  await shop.api("PUT", `/management/categories/${m.bar.id}`, { optionGroupIds: [m.extras.id] })
  await expect(line).toContainText("No longer offered")
})

test("live updates continue after the connection drops", async ({ page, shop }) => {
  const m = await shop.standardMenu()
  const connections: { close: () => Promise<void> }[] = []
  await page.routeWebSocket(/socket\.io/, (socket) => {
    socket.connectToServer()
    connections.push(socket)
  })
  await openOrderScreen(page, m.bar)
  await addItem(page, m.cappuccino.name)
  await openCustomize(page, m.cappuccino)
  await expect.poll(() => connections.length).toBe(1)

  await connections[0]!.close()
  await expect.poll(() => connections.length, { timeout: 10_000 }).toBeGreaterThan(1)
  await shop.api("PATCH", `/management/options/${m.oat.id}/availability`, { available: false })
  await expect(optionButton(page, m.oat)).toBeDisabled()
})

test("QR customer on a phone gets the same dialog", async ({ screen, shop }) => {
  const m = await shop.standardMenu()
  const table = await shop.table()
  const phone = await screen({ viewport: { width: 390, height: 844 }, hasTouch: true })
  await phone.goto(`/order?table=${table.qrToken}`)
  await selectCategory(phone, m.bar.name)
  await phone.getByTestId("menu-panel").getByRole("button", { name: m.cappuccino.name }).tap()
  await phone.getByRole("button", { name: `Edit ${m.cappuccino.name}` }).tap()
  await optionButton(phone, m.oat).tap()
  await dialog(phone).getByRole("button", { name: "Save" }).tap()
  await placeOrder(phone)
  const open = (await shop.api("GET", `/orders/open?tableId=${table.id}`)).data as { items: { options: { id: string }[] }[] }[]
  expect(open[0]?.items[0]?.options.map((o) => o.id)).toEqual([m.oat.id])
})

test("the server rejects options that do not fit the drink", async ({ shop }) => {
  const m = await shop.standardMenu()
  const code = async (drinkId: string, optionIds: string[]) => (await shop.order(drinkId, optionIds)).code

  expect(await code(m.cappuccino.id, ["c000000000000000000000000"])).toBe("OPTION_UNKNOWN")
  expect(await code(m.cappuccino.id, [m.oat.id, m.lactoseFree.id])).toBe("OPTION_ONE_PER_GROUP")
  expect(await code(m.ristretto.id, [m.sugar.id])).toBe("OPTION_NOT_FOR_DRINK")
  expect(await code(m.cookie.id, [m.oat.id])).toBe("OPTION_NOT_FOR_DRINK")

  await shop.api("PATCH", `/management/options/${m.oat.id}/availability`, { available: false })
  expect(await code(m.cappuccino.id, [m.oat.id])).toBe("OPTION_SOLD_OUT")
  await shop.api("PATCH", `/management/option-groups/${m.milk.id}/archive`, { archived: true })
  expect(await code(m.cappuccino.id, [m.lactoseFree.id])).toBe("OPTION_ARCHIVED")
  expect((await shop.order(m.cappuccino.id, [m.sugar.id])).status).toBe(201)
})
