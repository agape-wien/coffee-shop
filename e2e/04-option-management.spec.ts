import { test, expect, dialog, openManagement } from "./fixtures.js"
import { ADMIN_PASSWORD } from "./env.js"

// Management of option groups: the screens, the milk group rule and what gets locked.

test("management API requires a login", async ({ request }) => {
  expect((await request.get("/api/v1/management/option-groups")).status()).toBe(401)
  expect((await request.put("/api/v1/management/categories/order", { data: { ids: [] } })).status()).toBe(401)
})

test("create groups and options, switch on for a category, opt one drink out", async ({ page, shop }) => {
  const bar = await shop.category("Bar")
  const drink = await shop.drink(bar.id, "Espresso")
  const milk = `Milk ${shop.tag}`
  const extras = `Extras ${shop.tag}`

  // the real login once; other tests reuse a token
  await page.goto("/management")
  await page.locator("input[type=password]").fill(ADMIN_PASSWORD)
  await page.getByRole("button", { name: "Sign in" }).click()
  await page.getByRole("tab", { name: "Options" }).click()

  const save = async () => {
    await dialog(page).getByRole("button", { name: "Save" }).click()
    await expect(dialog(page)).toHaveCount(0)
  }
  const addGroup = async (name: string, kind: "milk" | "any") => {
    await page.getByRole("button", { name: "Group", exact: true }).click()
    await dialog(page).getByLabel("Name (English)").fill(name)
    await expect(dialog(page).getByLabel("Sort order")).toHaveCount(0)
    if (kind === "milk") await dialog(page).getByLabel(/Milk group/).check()
    else {
      await dialog(page).getByRole("combobox").click()
      await page.getByRole("option", { name: "Pick any" }).click()
      await expect(dialog(page).getByLabel(/Milk group/)).toHaveCount(0)
    }
    await save()
  }
  const card = (group: string) => page.getByTestId("option-group").filter({ hasText: group })
  const addOption = async (group: string, name: string) => {
    await card(group).getByRole("button", { name: "Option", exact: true }).click()
    await dialog(page).getByLabel("Name (English)").fill(name)
    await save()
  }

  await addGroup(milk, "milk")
  await addGroup(extras, "any")
  await addOption(milk, `Oat ${shop.tag}`)
  await addOption(extras, `Sugar ${shop.tag}`)
  await expect(card(milk)).toContainText("Not switched on for any category")

  await page.getByRole("tab", { name: "Menu" }).click()
  const category = page.getByTestId("category-row").filter({ hasText: bar.name })
  await category.getByRole("button", { name: "Edit", exact: true }).click()
  await dialog(page).getByLabel(milk).check()
  await dialog(page).getByLabel(extras).check()
  await save()

  await category.getByText(bar.name).click()
  const row = category.getByTestId("item-row").filter({ hasText: drink.name })
  await row.getByTestId("EditIcon").click()
  await dialog(page).getByLabel(extras).uncheck()
  await save()

  const groups = await shop.groups()
  const id = (name: string) => groups.find((g) => g.name === name).id as string
  const stored = (await shop.categories()).find((c) => c.id === bar.id)
  expect(stored.optionGroupIds.sort()).toEqual([id(milk), id(extras)].sort())
  expect(stored.items[0].excludedGroupIds).toEqual([id(extras)])
})

test("stock effects lock once ordered, wording stays editable", async ({ page, shop }) => {
  const m = await shop.standardMenu()
  const milk = `/management/option-groups/${m.milk.id}`
  // not ordered yet: still changeable
  expect((await shop.api("PUT", `/management/options/${m.shot.id}`, { extraEspresso: 2 })).status).toBe(200)
  expect((await shop.order(m.cappuccino.id, [m.oat.id, m.shot.id])).status).toBe(201)

  expect((await shop.api("PUT", milk, { replacesMilk: false })).code).toBe("EFFECT_LOCKED")
  expect((await shop.api("PUT", milk, { rule: "MULTI" })).code).toBe("MILK_NEEDS_SINGLE")
  expect((await shop.api("PUT", `/management/option-groups/${m.extras.id}`, { rule: "SINGLE", replacesMilk: true })).code).toBe("EFFECT_LOCKED")
  expect((await shop.api("PUT", `/management/options/${m.shot.id}`, { extraEspresso: 3 })).code).toBe("EFFECT_LOCKED")
  expect((await shop.api("PUT", milk, { name: m.milk.name, replacesMilk: true })).status).toBe(200)

  // an option cannot move to another group and so escape its group's lock
  await shop.api("PUT", `/management/options/${m.oat.id}`, { groupId: m.extras.id })
  expect((await shop.options(m.milk.id)).map((o) => o.id)).toContain(m.oat.id)

  await openManagement(page, shop, "Options")
  await page.getByRole("button", { name: `Edit: ${m.shot.name}` }).click()
  await expect(dialog(page).getByText("Renaming is for wording only")).toBeVisible()
  await expect(dialog(page).getByLabel("Extra espresso portions")).toBeDisabled()
  await dialog(page).getByRole("button", { name: "Cancel" }).click()
  await page.getByRole("button", { name: `Edit: ${m.milk.name}` }).click()
  await expect(dialog(page).getByLabel(/Milk group/)).toBeDisabled()
})

test("a drink can never end up with two milk groups", async ({ page, shop }) => {
  const m = await shop.standardMenu()
  expect((await shop.api("POST", "/management/option-groups", { name: `Bad ${shop.tag}`, rule: "MULTI", replacesMilk: true })).code).toBe("MILK_NEEDS_SINGLE")
  const plant = await shop.group("Plant", "SINGLE", { replacesMilk: true })
  await shop.option(plant.id, "Soy")

  const all = [m.milk.id, m.extras.id, plant.id]
  const refused = await shop.api("PUT", `/management/categories/${m.bar.id}`, { optionGroupIds: all })
  expect(refused.code).toBe("MILK_CONFLICT")
  expect(refused.details.items).toContain(m.cappuccino.name)

  // refused in the UI, then resolved by hiding the new group on the existing drinks
  await openManagement(page, shop, "Menu")
  const category = page.getByTestId("category-row").filter({ hasText: m.bar.name })
  await category.getByRole("button", { name: "Edit", exact: true }).click()
  await dialog(page).getByLabel(plant.name).check()
  await dialog(page).getByRole("button", { name: "Save" }).click()
  await expect(dialog(page).getByRole("alert")).toContainText("only one milk group")
  await dialog(page).getByRole("button", { name: `hide "${plant.name}"` }).click()
  await expect(dialog(page)).toHaveCount(0)

  // one drink swaps to the other group; ticking both is refused
  await category.getByText(m.bar.name).click()
  await category.getByTestId("item-row").filter({ hasText: m.cappuccino.name }).getByTestId("EditIcon").click()
  await dialog(page).getByLabel(plant.name).check()
  await dialog(page).getByRole("button", { name: "Save" }).click()
  await expect(dialog(page).getByRole("alert")).toContainText("Untick one")
  await dialog(page).getByLabel(m.milk.name).uncheck()
  await dialog(page).getByRole("button", { name: "Save" }).click()
  await expect(dialog(page)).toHaveCount(0)
})

test("every other route to two milk groups is refused too", async ({ shop }) => {
  const milk = await shop.group("Milk", "SINGLE", { replacesMilk: true })
  const plant = await shop.group("Plant", "SINGLE", { replacesMilk: true })
  const both = await shop.category("Both", { optionGroupIds: [milk.id, plant.id] })

  // new drink, dropping an exclusion, moving a drink in
  const item = { name: `New ${shop.tag}`, type: "COFFEE", categoryId: both.id }
  expect((await shop.api("POST", "/management/items", item)).code).toBe("MILK_CONFLICT")
  const drink = await shop.drink(both.id, "Latte", { excludedGroupIds: [plant.id] })
  expect((await shop.api("PUT", `/management/items/${drink.id}`, { excludedGroupIds: [] })).code).toBe("MILK_CONFLICT")
  const plain = await shop.category("Plain")
  const mover = await shop.drink(plain.id, "Mover")
  expect((await shop.api("PUT", `/management/items/${mover.id}`, { categoryId: both.id })).code).toBe("MILK_CONFLICT")

  // switching the flag on, and unarchiving
  const third = await shop.group("Third", "SINGLE")
  await shop.api("PUT", `/management/categories/${both.id}`, { optionGroupIds: [milk.id, plant.id, third.id] })
  const url = `/management/option-groups/${third.id}`
  expect((await shop.api("PUT", url, { replacesMilk: true })).code).toBe("MILK_CONFLICT")
  await shop.api("PATCH", `${url}/archive`, { archived: true })
  await shop.api("PUT", url, { replacesMilk: true })
  expect((await shop.api("PATCH", `${url}/archive`, { archived: false })).code).toBe("MILK_CONFLICT")
  expect((await shop.api("PATCH", `${url}/archive`, { archived: false, hideOnConflict: third.id })).status).toBe(200)

  // two writes at once cannot both pass the check
  const a = await shop.group("RaceA", "SINGLE")
  const b = await shop.group("RaceB", "SINGLE")
  const race = await shop.category("Race", { optionGroupIds: [a.id, b.id] })
  await shop.drink(race.id, "RaceDrink")
  const results = await Promise.all([a, b].map((g) => shop.api("PUT", `/management/option-groups/${g.id}`, { replacesMilk: true })))
  expect(results.map((r) => r.status).sort()).toEqual([200, 409])
})

test("deleting a drink or category with option relations works", async ({ shop }) => {
  const group = await shop.group("Milk", "SINGLE")
  const category = await shop.category("Temp", { optionGroupIds: [group.id] })
  const drink = await shop.drink(category.id, "Temp", { excludedGroupIds: [group.id] })
  expect((await shop.api("DELETE", `/management/items/${drink.id}`)).status).toBe(204)
  expect((await shop.api("DELETE", `/management/categories/${category.id}`)).status).toBe(204)
})
