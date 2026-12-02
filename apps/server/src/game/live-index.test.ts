import { describe, expect, it, beforeEach } from "vitest";
import { LIVE_TOP_N } from "@dots/shared";
import { LiveRankedIndex, sortLiveEntries } from "./live-index.js";

function seat(userId: string, nickname: string, rating: number) {
  return { userId, nickname, rating };
}

describe("sortLiveEntries", () => {
  it("orders by max of the two Classical ratings descending", () => {
    const sorted = sortLiveEntries([
      {
        gameId: "low",
        blue: { nickname: "a", rating: 1200 },
        red: { nickname: "b", rating: 1300 },
        sortKey: 1300,
      },
      {
        gameId: "high",
        blue: { nickname: "c", rating: 2100 },
        red: { nickname: "d", rating: 1400 },
        sortKey: 2100,
      },
      {
        gameId: "mid",
        blue: { nickname: "e", rating: 1500 },
        red: { nickname: "f", rating: 1600 },
        sortKey: 1600,
      },
    ]);
    expect(sorted.map((e) => e.gameId)).toEqual(["high", "mid", "low"]);
  });

  it("breaks rating ties with gameId", () => {
    const sorted = sortLiveEntries([
      {
        gameId: "b-game",
        blue: { nickname: "a", rating: 1500 },
        red: { nickname: "b", rating: 1400 },
        sortKey: 1500,
      },
      {
        gameId: "a-game",
        blue: { nickname: "c", rating: 1500 },
        red: { nickname: "d", rating: 1200 },
        sortKey: 1500,
      },
    ]);
    expect(sorted.map((e) => e.gameId)).toEqual(["a-game", "b-game"]);
  });
});

describe("LiveRankedIndex", () => {
  let index: LiveRankedIndex;

  beforeEach(() => {
    index = new LiveRankedIndex();
  });

  it(`returns at most ${LIVE_TOP_N} games by max Classical rating`, () => {
    const ratings = [1100, 1800, 1500, 2200, 1400];
    for (let i = 0; i < ratings.length; i++) {
      const r = ratings[i]!;
      index.upsert({
        gameId: `g${i}`,
        blue: seat(`u${i}b`, `Blue${i}`, r),
        red: seat(`u${i}r`, `Red${i}`, 1000),
      });
    }

    const top = index.top();
    expect(top).toHaveLength(LIVE_TOP_N);
    expect(top.map((e) => e.gameId)).toEqual(["g3", "g1", "g2"]);
    expect(top[0]!.sortKey).toBe(2200);
    expect(top[1]!.sortKey).toBe(1800);
    expect(top[2]!.sortKey).toBe(1500);
  });

  it("drops finished games from the list", () => {
    index.upsert({
      gameId: "keep",
      blue: seat("a", "Alice", 1600),
      red: seat("b", "Bob", 1500),
    });
    index.upsert({
      gameId: "gone",
      blue: seat("c", "Carol", 2000),
      red: seat("d", "Dan", 1900),
    });
    expect(index.top().map((e) => e.gameId)).toEqual(["gone", "keep"]);

    expect(index.remove("gone")).toBe(true);
    expect(index.top().map((e) => e.gameId)).toEqual(["keep"]);
    expect(index.has("gone")).toBe(false);
  });

  it("exposes seat ratings on list rows", () => {
    index.upsert({
      gameId: "g1",
      blue: seat("a", "Alice", 1710),
      red: seat("b", "Bob", 1490),
    });
    const [row] = index.top(1);
    expect(row).toEqual({
      gameId: "g1",
      blue: { nickname: "Alice", rating: 1710 },
      red: { nickname: "Bob", rating: 1490 },
      sortKey: 1710,
    });
  });

  it("only contains what callers upsert — private rooms stay out by never indexing", () => {
    // Handlers call indexRankedLiveGame only for mode === "matchmaking".
    index.upsert({
      gameId: "ranked-only",
      blue: seat("a", "Alice", 1500),
      red: seat("b", "Bob", 1400),
    });
    expect(index.top().every((e) => e.gameId !== "private-room")).toBe(true);
    expect(index.top()).toHaveLength(1);
  });
});
