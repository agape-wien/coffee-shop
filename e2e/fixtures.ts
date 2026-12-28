// Fixtures for tests that need their own menu. Everything a test creates carries a random tag in
// its name, and teardown removes exactly the tagged rows, also after a failure. Seeded data is
// never modified, so tests do not depend on each other and can be run repeatedly.
import { test as base, expect, type APIRequestContext, type Browser, type Locator, type Page } from "@playwright/test"
import { PrismaClient } from "@prisma/client"
import { ADMIN_PASSWORD, DATABASE_URL } from "./env.js"
import { goToOrder, selectCategory } from "./helpers.js"

export { expect }

export interface Entry { id: string; name: string }

export interface Reply {
  status: number
  data?: any
  code?: string
  details?: any
}

const createShop = async (request: APIRequestContext, prisma: PrismaClient) => {
  const tag = Math.random().toString(36).slice(2, 7)
  const login = await request.post("/api/v1/auth/login", { data: { password: ADMIN_PASSWORD } })
  const token = (await login.json() as { data: { token: string } }).data.token

  const api = async (method: string, url: string, body?: unknown): Promise<Reply> => {
    const res = await request.fetch(`/api/v1${url}`, {
      method,
      headers: { Authorization: `Bearer ${token}` },
      data: body as object | undefined,
    })
    const json = res.status() === 204 ? {} : await res.json() as object
    return { status: res.status(), ...json }
  }

  // Creating something is a precondition of a test, so a failure should be loud.
  const create = async (url: string, body: { name: string; [field: string]: unknown }): Promise<Entry> => {
    const name = `${body.name} ${tag}`
    const res = await api("POST", url, { ...body, name })
    expect(res.status, `POST ${url} ${res.code ?? ""}`).toBe(201)
    return { id: res.data.id as string, name }
  }

  const shop = {
    tag,
    token,
    api,
    prisma,
    category: (name: string, extra: object = {}) => create("/management/categories", { name, ...extra }),
    drink: (categoryId: string, name: string, extra: object = {}) =>
      create("/management/items", { name, type: "COFFEE", categoryId, ...extra }),
    group: (name: string, rule: "SINGLE" | "MULTI", extra: object = {}) =>
      create("/management/option-groups", { name, rule, ...extra }),
    option: (groupId: string, name: string, extra: object = {}) =>
      create(`/management/option-groups/${groupId}/options`, { name, ...extra }),
    order: (menuItemId: string, optionIds: string[] = []) =>
      api("POST", "/orders", { tableId: "bar", items: [{ menuItemId, quantity: 1, optionIds }] }),
    table: async () => {
      const res = await api("POST", "/management/tables", { number: 1000 + Math.floor(Math.random() * 1e6), label: `E2E ${tag}` })
      expect(res.status).toBe(201)
      return res.data as { id: string; qrToken: string }
    },
    // Active groups / the options of one group, as management sees them.
    groups: async () => ((await api("GET", "/management/option-groups")).data as any[]).filter((g) => !g.archived),
    options: async (groupId: string) =>
      ((await api("GET", "/management/option-groups")).data as any[])
        .find((g) => g.id === groupId).options.filter((o: any) => !o.archived) as any[],
    categories: async () => (await api("GET", "/management/categories")).data as any[],
  }

  // The usual small menu: one category with a milk group and extras, plus a drink that opts
  // out of the extras, and a second category without any options.
  const standardMenu = async () => {
    const milk = await shop.group("Milk", "SINGLE", { nameDe: `Milch ${tag}`, replacesMilk: true })
    const extras = await shop.group("Extras", "MULTI")
    const oat = await shop.option(milk.id, "Oat", { nameDe: `Hafer ${tag}` })
    const lactoseFree = await shop.option(milk.id, "Lactose-free")
    const shot = await shop.option(extras.id, "Extra shot", { extraEspresso: 1 })
    const sugar = await shop.option(extras.id, "Sugar")
    const bar = await shop.category("Bar", { optionGroupIds: [milk.id, extras.id] })
    const cappuccino = await shop.drink(bar.id, "Cappuccino")
    const ristretto = await shop.drink(bar.id, "Ristretto", { excludedGroupIds: [extras.id] })
    const snacks = await shop.category("Snacks")
    const cookie = await shop.drink(snacks.id, "Cookie", { type: "OTHER" })
    return { milk, extras, oat, lactoseFree, shot, sugar, bar, cappuccino, ristretto, snacks, cookie }
  }

  const cleanup = async () => {
    const named = { name: { contains: tag } }
    const items = await prisma.menuItem.findMany({ where: { OR: [named, { category: named }] }, select: { id: true } })
    const tables = await prisma.table.findMany({ where: { label: { contains: tag } }, select: { id: true } })
    const orders = await prisma.order.findMany({
      where: {
        OR: [
          { items: { some: { menuItemId: { in: items.map((i) => i.id) } } } },
          { tableId: { in: tables.map((t) => t.id) } },
        ],
      },
      select: { id: true },
    })
    const orderIds = orders.map((o) => o.id)
    await prisma.$transaction([
      prisma.orderItem.deleteMany({ where: { orderId: { in: orderIds } } }),
      prisma.order.deleteMany({ where: { id: { in: orderIds } } }),
      prisma.menuItem.deleteMany({ where: { id: { in: items.map((i) => i.id) } } }),
      prisma.category.deleteMany({ where: named }),
      prisma.option.deleteMany({ where: { group: named } }),
      prisma.optionGroup.deleteMany({ where: named }),
      prisma.table.deleteMany({ where: { id: { in: tables.map((t) => t.id) } } }),
    ])
  }

  return { shop: { ...shop, standardMenu }, cleanup }
}

export type Shop = Awaited<ReturnType<typeof createShop>>["shop"]

// screen() opens a page in its own context, as every device in the shop is its own browser.
// (Background tabs of one context are throttled, which makes multi-screen tests crawl.)
type Screen = (options?: Parameters<Browser["newContext"]>[0]) => Promise<Page>

export const test = base.extend<{ shop: Shop; screen: Screen }, { prisma: PrismaClient }>({
  prisma: [async ({}, use) => {
    const prisma = new PrismaClient({ datasourceUrl: DATABASE_URL })
    await use(prisma)
    await prisma.$disconnect()
  }, { scope: "worker" }],

  shop: async ({ request, prisma }, use) => {
    const { shop, cleanup } = await createShop(request, prisma)
    await use(shop)
    await cleanup()
  },

  screen: async ({ browser, baseURL }, use) => {
    const contexts: Awaited<ReturnType<Browser["newContext"]>>[] = []
    await use(async (options) => {
      const context = await browser.newContext({ baseURL, viewport: { width: 1024, height: 768 }, ...options })
      contexts.push(context)
      return context.newPage()
    })
    await Promise.all(contexts.map((c) => c.close()))
  },
})

// ─── Page helpers ─────────────────────────────────────────────────────────────

export const openOrderScreen = async (page: Page, category: Entry) => {
  await goToOrder(page)
  await selectCategory(page, category.name)
}

export const openCustomize = async (page: Page, drink: Entry) => {
  await page.getByRole("button", { name: `Edit ${drink.name}` }).first().click()
}

export const dialog = (page: Page) => page.getByRole("dialog")

// An option button. A sold-out one has " (Sold out)" appended to its name.
export const optionButton = (page: Page, option: Entry) =>
  dialog(page).getByRole("button", { name: option.name })

export const saveDialog = async (page: Page) => {
  await dialog(page).getByRole("button", { name: "Save" }).click()
  await expect(dialog(page)).toHaveCount(0)
}

export const openManagement = async (page: Page, shop: Shop, tab: "Menu" | "Options" | "Orders") => {
  await page.addInitScript((token) => localStorage.setItem("management_token", token), shop.token)
  await page.goto("/management")
  await page.getByRole("tab", { name: tab }).click()
}

export const atLeast48 = async (locator: Locator) => {
  const box = await locator.boundingBox()
  expect(Math.min(box?.width ?? 0, box?.height ?? 0)).toBeGreaterThanOrEqual(48)
}
