/**
 * In-memory index of active ranked public (matchmaking) 1v1 games for Live spectate.
 * Private rooms are never indexed. Sorted by max of the two Classical ratings.
 */

import { LIVE_TOP_N, type LiveGameEntry } from "@dots/shared";

export type LiveIndexSeat = {
  userId: string;
  nickname: string;
  rating: number;
};

export type LiveIndexRecord = {
  gameId: string;
  blue: LiveIndexSeat;
  red: LiveIndexSeat;
};

function sortKeyOf(blueRating: number, redRating: number): number {
  return Math.max(blueRating, redRating);
}

function toEntry(record: LiveIndexRecord): LiveGameEntry {
  return {
    gameId: record.gameId,
    blue: {
      nickname: record.blue.nickname,
      rating: record.blue.rating,
    },
    red: {
      nickname: record.red.nickname,
      rating: record.red.rating,
    },
    sortKey: sortKeyOf(record.blue.rating, record.red.rating),
  };
}

/** Pure sort for tests — highest max Classical rating first; gameId tie-break. */
export function sortLiveEntries(entries: LiveGameEntry[]): LiveGameEntry[] {
  return [...entries].sort((a, b) => {
    if (b.sortKey !== a.sortKey) return b.sortKey - a.sortKey;
    return a.gameId.localeCompare(b.gameId);
  });
}

export class LiveRankedIndex {
  private readonly byGame = new Map<string, LiveIndexRecord>();

  upsert(record: LiveIndexRecord): void {
    this.byGame.set(record.gameId, record);
  }

  remove(gameId: string): boolean {
    return this.byGame.delete(gameId);
  }

  has(gameId: string): boolean {
    return this.byGame.has(gameId);
  }

  get(gameId: string): LiveIndexRecord | undefined {
    return this.byGame.get(gameId);
  }

  /** Top N ranked public games by max seat Classical rating. */
  top(n: number = LIVE_TOP_N): LiveGameEntry[] {
    const entries = [...this.byGame.values()].map(toEntry);
    return sortLiveEntries(entries).slice(0, Math.max(0, n));
  }

  size(): number {
    return this.byGame.size;
  }

  clear(): void {
    this.byGame.clear();
  }
}

export const liveRankedIndex = new LiveRankedIndex();
