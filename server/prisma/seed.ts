import { PrismaClient, ItemType } from '@prisma/client'
import { randomUUID } from 'node:crypto'

if (process.env['NODE_ENV'] === 'production') {
  throw new Error('Seed script must not run in production — it wipes all data.')
}

const prisma = new PrismaClient()

async function main() {
  console.log('Seeding database...')

  // Clear existing data in foreign-key order so constraints are never violated.
  // This is a dev-only reset — running the seed twice gives a clean slate.
  await prisma.orderItem.deleteMany() // cascades to OrderItemOption
  await prisma.option.deleteMany()
  await prisma.optionGroup.deleteMany()
  await prisma.order.deleteMany()
  await prisma.dailyCounter.deleteMany()
  await prisma.menuItem.deleteMany()
  await prisma.category.deleteMany()
  await prisma.table.deleteMany()

  // ── Categories ──────────────────────────────────────────────────────────────

  const coffee = await prisma.category.create({ data: { name: 'Coffee', sortOrder: 1 } })
  const other  = await prisma.category.create({ data: { name: 'Other',  sortOrder: 2 } })

  // ── Coffee items ─────────────────────────────────────────────────────────────
  // ee = espresso-equivalent portions (1 = one 7g dose / one shot)
  // me = milk-equivalent ml used when steaming

  await prisma.menuItem.createMany({
    data: [
      {
        name: 'Espresso',
        description: 'Single shot — intense and concentrated',
        categoryId: coffee.id, type: ItemType.COFFEE,
        ee: 1, me: 0, sortOrder: 1,
      },
      {
        name: 'Doppio',
        description: 'Double espresso shot',
        categoryId: coffee.id, type: ItemType.COFFEE,
        ee: 2, me: 0, sortOrder: 2,
      },
      {
        name: 'Americano',
        description: 'Espresso lengthened with hot water',
        categoryId: coffee.id, type: ItemType.COFFEE,
        ee: 1, me: 0, sortOrder: 3,
      },
      {
        name: 'Cappuccino',
        description: 'Espresso with steamed milk and thick foam',
        categoryId: coffee.id, type: ItemType.COFFEE,
        ee: 1, me: 120, sortOrder: 4,
      },
      {
        name: 'Latte',
        description: 'Espresso with a generous pour of steamed milk',
        categoryId: coffee.id, type: ItemType.COFFEE,
        ee: 1, me: 200, sortOrder: 5,
      },
      {
        name: 'Flat White',
        description: 'Double ristretto with velvety microfoam',
        categoryId: coffee.id, type: ItemType.COFFEE,
        ee: 2, me: 150, sortOrder: 6,
      },
      {
        name: 'Macchiato',
        description: 'Espresso with a small mark of steamed milk',
        categoryId: coffee.id, type: ItemType.COFFEE,
        ee: 1, me: 30, sortOrder: 7,
      },
    ],
  })

  // ── Other items ───────────────────────────────────────────────────────────────

  await prisma.menuItem.createMany({
    data: [
      {
        name: 'English Breakfast Tea',
        description: 'Classic black tea — milk served on the side',
        categoryId: other.id, type: ItemType.OTHER,
        ee: 0, me: 0, sortOrder: 1,
      },
      {
        name: 'Green Tea',
        description: 'Light and delicate',
        categoryId: other.id, type: ItemType.OTHER,
        ee: 0, me: 0, sortOrder: 2,
      },
      {
        name: 'Hot Chocolate',
        description: 'Rich cocoa with steamed milk',
        categoryId: other.id, type: ItemType.OTHER,
        ee: 0, me: 200, sortOrder: 3,
      },
      {
        name: 'Orange Juice',
        description: 'Freshly squeezed',
        categoryId: other.id, type: ItemType.OTHER,
        ee: 0, me: 0, sortOrder: 4,
      },
      {
        name: 'Sparkling Water',
        description: '330 ml bottle',
        categoryId: other.id, type: ItemType.OTHER,
        ee: 0, me: 0, sortOrder: 5,
      },
    ],
  })

  // ── Tables ────────────────────────────────────────────────────────────────────
  // Bar table: hardcoded id 'bar' — never a valid CUID/UUID so it's always distinguishable.
  // qrToken 'bar' is equally safe: it won't collide with a UUID and the bar has no QR code.
  // Regular tables use random qrTokens embedded in QR codes: /order?table={qrToken}

  await prisma.table.create({
    data: { id: 'bar', number: 0, label: 'Bar', qrToken: 'bar' },
  })

  await prisma.table.createMany({
    data: [
      { number: 1, label: 'Window 1', qrToken: randomUUID() },
      { number: 2, label: 'Window 2', qrToken: randomUUID() },
      { number: 3, label: 'Inside 1', qrToken: randomUUID() },
      { number: 4, label: 'Inside 2', qrToken: randomUUID() },
      { number: 5, label: 'Inside 3', qrToken: randomUUID() },
    ],
  })

  const [categoryCount, itemCount, tableCount] = await Promise.all([
    prisma.category.count(),
    prisma.menuItem.count(),
    prisma.table.count(),
  ])

  console.log(`Done: ${categoryCount} categories, ${itemCount} menu items, ${tableCount} tables`)
}

main()
  .catch((err) => { console.error(err); process.exit(1) })
  .finally(() => prisma.$disconnect())
