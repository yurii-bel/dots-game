"use client";

import { useEffect } from "react";
import Link from "next/link";
import { UserButton } from "@clerk/nextjs";
import { DEFAULT_BOARD_HEIGHT, DEFAULT_BOARD_WIDTH } from "@dots/shared";
import { GameBoard } from "@/components/game/GameBoard";
import { GameTimer } from "@/components/game/GameTimer";
import { DualDotSpinner } from "@/components/game/DualDotSpinner";
import { Button } from "@/components/ui/button";
import { useSpectateGame } from "@/hooks/use-spectate-socket";
import { unlockSfx } from "@/lib/sounds/player";

const emptyBoard = {
  width: DEFAULT_BOARD_WIDTH,
  height: DEFAULT_BOARD_HEIGHT,
  cells: [] as [],
};

export function SpectateView({ gameId }: { gameId: string }) {
  const watch = useSpectateGame(gameId);

  useEffect(() => {
    const unlock = () => unlockSfx();
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

  const board =
    watch.state?.board.cells.length ? watch.state.board : emptyBoard;
  const blueName = watch.state?.nicknames.blue ?? "Blue";
  const redName = watch.state?.nicknames.red ?? "Red";
  const winner =
    watch.state?.status === "finished" ? (watch.state.winner ?? null) : null;
  const finished =
    watch.finishedMessage != null || watch.state?.status === "finished";
  const clocksRunning =
    !finished && watch.clocks?.activeColor != null && watch.finishedAt == null;

  return (
    <div className="mx-auto flex h-[100dvh] max-w-6xl flex-col gap-4 px-4 py-4 sm:px-6">
      <header className="flex flex-col gap-3 border-b border-border/80 pb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">
              DOTS · Watch
            </p>
            <UserButton />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="ghost" size="sm" asChild>
              <Link href="/live">Back to Live</Link>
            </Button>
            <Button type="button" variant="ghost" size="sm" asChild>
              <Link href="/lobby">Lobby</Link>
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-[1fr_auto_1fr] items-start gap-2 sm:gap-4">
          <div className="min-w-0 text-left">
            <p className="truncate text-lg font-semibold tracking-tight text-blue-700 sm:text-xl">
              {blueName}
            </p>
            <p className="text-sm text-muted-foreground">
              <span className="font-medium text-foreground">
                {watch.state?.scores.blue ?? 0}
              </span>
              {winner === "blue" ? (
                <span className="ml-2 font-semibold text-blue-700">Winner</span>
              ) : null}
            </p>
          </div>

          <div className="flex flex-col items-center gap-1 pt-0.5">
            <GameTimer clocks={watch.clocks} running={clocksRunning} />
          </div>

          <div className="min-w-0 text-right">
            <p className="truncate text-lg font-semibold tracking-tight text-red-600 sm:text-xl">
              {redName}
            </p>
            <p className="text-sm text-muted-foreground">
              {winner === "red" ? (
                <span className="mr-2 font-semibold text-red-600">Winner</span>
              ) : null}
              <span className="font-medium text-foreground">
                {watch.state?.scores.red ?? 0}
              </span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
          <span>v{watch.state?.version ?? 0}</span>
          <span>Spectating · read-only</span>
          {finished && !winner ? (
            <span className="font-medium text-foreground">Draw</span>
          ) : null}
        </div>

        {watch.error ? (
          <p className="text-sm text-destructive" role="alert">
            {watch.error}
          </p>
        ) : null}
        {watch.finishedMessage ? (
          <p className="text-sm font-medium">{watch.finishedMessage}</p>
        ) : null}
        {!watch.ready || (!watch.state && !watch.error) ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <DualDotSpinner label="Loading live game" />
            <span>Connecting to live game…</span>
          </div>
        ) : null}
      </header>

      <div className="min-h-0 flex-1">
        <GameBoard
          board={board}
          interactive={false}
          yourColor={null}
          pending={null}
          lastMove={watch.lastMove}
          onPlace={() => {
            /* spectators never place */
          }}
          animateLandingReveal={watch.finishedReason === "landing"}
          landingRevealKey={
            watch.finishedReason === "landing"
              ? `${gameId}:${watch.finishedAt ?? "landing"}`
              : null
          }
        />
      </div>
    </div>
  );
}
