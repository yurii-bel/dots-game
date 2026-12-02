"use client";

import Link from "next/link";
import { APP_NAME, LIVE_TOP_N } from "@dots/shared";
import { DualDotSpinner } from "@/components/game/DualDotSpinner";
import { Button } from "@/components/ui/button";
import { useLiveGamesList } from "@/hooks/use-spectate-socket";

export function LiveGamesList() {
  const { games, error, ready } = useLiveGamesList();

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col px-6 pb-16 pt-16 sm:pt-20">
      <header className="flex animate-[match-desk-in_420ms_ease-out_both] flex-col items-center text-center">
        <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">
          {APP_NAME}
        </p>
        <h1 className="mt-2 font-sans text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
          Live games
        </h1>
        <p className="mt-2 max-w-[20rem] text-sm leading-relaxed text-muted-foreground">
          Top {LIVE_TOP_N} active ranked public matches by highest Classical
          rating.
        </p>
      </header>

      <nav
        className="mt-6 flex animate-[match-desk-in_420ms_ease-out_both] justify-center gap-4 text-sm"
        style={{ animationDelay: "40ms" }}
        aria-label="Live page links"
      >
        <Link
          href="/lobby"
          className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          Lobby
        </Link>
        <Link
          href="/leaderboard"
          className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          Leaderboard
        </Link>
      </nav>

      <section
        className="mt-8 animate-[match-desk-in_420ms_ease-out_both]"
        style={{ animationDelay: "80ms" }}
        aria-label="Live ranked games"
      >
        {!ready ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
            <DualDotSpinner label="Connecting" />
            <span>Connecting…</span>
          </div>
        ) : error ? (
          <p className="text-center text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : games.length === 0 ? (
          <p className="text-center text-sm text-muted-foreground">
            No live ranked games right now. Check back after Find match pairs
            someone.
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {games.map((game) => (
              <li
                key={game.gameId}
                className="flex items-center justify-between gap-3 border-b border-border/70 pb-3 last:border-b-0"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-foreground">
                    <span className="text-blue-700">{game.blue.nickname}</span>
                    <span className="mx-1.5 text-muted-foreground/60">vs</span>
                    <span className="text-red-600">{game.red.nickname}</span>
                  </p>
                  <p className="mt-0.5 text-xs tabular-nums text-muted-foreground">
                    {game.blue.rating} · {game.red.rating}
                    <span className="mx-1.5 text-muted-foreground/40">·</span>
                    max {game.sortKey}
                  </p>
                </div>
                <Button type="button" size="sm" asChild>
                  <Link href={`/live/${game.gameId}`}>Watch</Link>
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
