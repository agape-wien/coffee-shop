import { Prisma } from "@prisma/client"
import prisma from "./prisma.js"

const ATTEMPTS = 8

// For writes whose correctness depends on rows they read (positions, one milk group per drink).
// Serializable makes Postgres abort one of two overlapping transactions instead of letting both
// act on stale data; Prisma reports that as P2034, and running it again is the remedy.
export async function serializable<T>(write: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await prisma.$transaction(write, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable })
    } catch (err) {
      const conflict = err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2034"
      if (!conflict || attempt >= ATTEMPTS) throw err
      // Jitter so the retries do not collide again.
      await new Promise((resolve) => setTimeout(resolve, Math.random() * 20 * attempt))
    }
  }
}
