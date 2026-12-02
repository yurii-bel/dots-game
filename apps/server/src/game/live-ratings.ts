/**
 * Classical rating lookup for the Live spectate index.
 * Falls back to RATING_START when the DB is unavailable.
 */

import type { PrismaClient } from "@dots/database";
import { ensureClassicalRating, RATING_START } from "@dots/shared";

let prisma: PrismaClient | null = null;

async function getPrisma(): Promise<PrismaClient | null> {
  if (!process.env.DATABASE_URL) return null;
  if (prisma) return prisma;
  try {
    const mod = await import("@dots/database");
    prisma = mod.prisma;
    return prisma;
  } catch {
    return null;
  }
}

/** Resolve Classical Elo for each userId (lazy-create row when DB is up). */
export async function classicalRatingsForUsers(
  userIds: string[],
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const unique = [...new Set(userIds)];
  for (const id of unique) {
    out.set(id, RATING_START);
  }

  const client = await getPrisma();
  if (!client) return out;

  await Promise.all(
    unique.map(async (userId) => {
      try {
        const row = await ensureClassicalRating(client, userId);
        out.set(userId, row.rating);
      } catch {
        out.set(userId, RATING_START);
      }
    }),
  );

  return out;
}
