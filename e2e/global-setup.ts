// Runs before any test. The tests place orders, reset the order counter, change settings and
// delete rows directly, so they must never reach a database that matters. All checks must pass.
import { PrismaClient } from "@prisma/client"
import { BASE_URL, DATABASE_URL } from "./env.js"

const LOCAL = ["localhost", "127.0.0.1", "[::1]"]

const refuse = (reason: string): never => {
  throw new Error(`Refusing to run the e2e suite: ${reason}\nStart the test stack with: npm run test:e2e:up`)
}

export default async function globalSetup() {
  const app = new URL(BASE_URL)
  const db = new URL(DATABASE_URL)
  if (!LOCAL.includes(app.hostname)) refuse(`${app.hostname} is not this machine`)
  if (!LOCAL.includes(db.hostname)) refuse(`database host ${db.hostname} is not this machine`)
  if (!db.pathname.endsWith("_e2e")) refuse(`database name "${db.pathname.slice(1)}" does not end in _e2e`)

  const health = await fetch(`${BASE_URL}/api/v1/health`)
    .then((r) => r.json() as Promise<{ e2e?: boolean }>)
    .catch(() => refuse(`no server at ${BASE_URL}`))
  if (health.e2e !== true) refuse(`${BASE_URL} is not marked as a test instance (dev or production server?)`)

  // The server must be using the very database the tests clean up in.
  const prisma = new PrismaClient({ datasourceUrl: DATABASE_URL })
  try {
    const served = await fetch(`${BASE_URL}/api/v1/tables`).then((r) => r.json() as Promise<{ data: { id: string }[] }>)
    const stored = await prisma.table.findMany({ select: { id: true } })
    const key = (rows: { id: string }[]) => rows.map((r) => r.id).sort().join()
    if (key(served.data) !== key(stored)) refuse("the server and E2E_DATABASE_URL are different databases")
  } finally {
    await prisma.$disconnect()
  }
}
