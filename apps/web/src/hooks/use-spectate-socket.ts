"use client";

import { useAuth } from "@clerk/nextjs";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  SocketEvents,
  type GameClocks,
  type GameFinishedPayload,
  type GameMoveAcceptedPayload,
  type GameStatePayload,
  type LiveGameEntry,
  type ServerErrorPayload,
  type SpectateGamesPayload,
  type WireGameState,
} from "@dots/shared";
import { getSocket, setSocketTokenProvider } from "@/lib/socket";
import { shouldPlayMoveSound } from "@/lib/sounds/move-dedupe";
import { playSfx } from "@/lib/sounds/player";

const LIST_POLL_MS = 4_000;

function finishedLabel(payload: GameFinishedPayload): string {
  const nick = (color: "blue" | "red") =>
    payload.state.nicknames[color] ?? (color === "blue" ? "Blue" : "Red");

  if (payload.reason === "resign") {
    return payload.winner
      ? `${nick(payload.winner)} wins by resign.`
      : "Game ended by resign.";
  }
  if (payload.reason === "landing") {
    if (!payload.winner) return "Grounding declared — draw.";
    return `${nick(payload.winner)} wins after grounding.`;
  }
  if (payload.reason === "board_full") {
    if (!payload.winner) return "Board full — draw.";
    return `${nick(payload.winner)} wins.`;
  }
  if (payload.reason === "timeout") {
    return payload.winner
      ? `${nick(payload.winner)} wins on time.`
      : "Game ended on time.";
  }
  return "Game finished.";
}

/** Ensure Clerk JWT auth is bound and the singleton socket is connected. */
function useSpectateAuth(): boolean {
  const { getToken, isLoaded, isSignedIn } = useAuth();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!isLoaded || !isSignedIn) {
      setReady(false);
      return;
    }

    setSocketTokenProvider(async () => {
      try {
        return (await getToken()) ?? null;
      } catch {
        return null;
      }
    });

    const socket = getSocket();
    const onConnect = () => setReady(true);
    const onDisconnect = () => setReady(false);

    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    if (socket.connected) setReady(true);
    else socket.connect();

    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
    };
  }, [getToken, isLoaded, isSignedIn]);

  return ready;
}

/** Live games list — polls `spectate:list` while mounted. */
export function useLiveGamesList(): {
  games: LiveGameEntry[];
  error: string | null;
  ready: boolean;
  refresh: () => void;
} {
  const ready = useSpectateAuth();
  const [games, setGames] = useState<LiveGameEntry[]>([]);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(() => {
    if (!ready) return;
    getSocket().emit(SocketEvents.spectateList, {});
  }, [ready]);

  useEffect(() => {
    if (!ready) return;

    const socket = getSocket();

    const onGames = (payload: SpectateGamesPayload) => {
      setGames(payload.games);
      setError(null);
    };

    const onError = (payload: ServerErrorPayload) => {
      setError(payload.message);
    };

    socket.on(SocketEvents.spectateGames, onGames);
    socket.on(SocketEvents.serverError, onError);
    refresh();
    const poll = window.setInterval(refresh, LIST_POLL_MS);

    return () => {
      window.clearInterval(poll);
      socket.off(SocketEvents.spectateGames, onGames);
      socket.off(SocketEvents.serverError, onError);
    };
  }, [ready, refresh]);

  return { games, error, ready, refresh };
}

export type SpectateWatchState = {
  ready: boolean;
  state: WireGameState | null;
  clocks: GameClocks | null;
  startedAt: number | null;
  finishedAt: number | null;
  finishedMessage: string | null;
  finishedReason: GameFinishedPayload["reason"] | null;
  lastMove: {
    x: number;
    y: number;
    color: "blue" | "red";
    moveNumber: number;
  } | null;
  error: string | null;
};

/** Read-only watch of one ranked public game. Never emits moves. */
export function useSpectateGame(gameId: string | undefined): SpectateWatchState {
  const ready = useSpectateAuth();
  const [state, setState] = useState<WireGameState | null>(null);
  const [clocks, setClocks] = useState<GameClocks | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [finishedAt, setFinishedAt] = useState<number | null>(null);
  const [finishedMessage, setFinishedMessage] = useState<string | null>(null);
  const [finishedReason, setFinishedReason] = useState<
    GameFinishedPayload["reason"] | null
  >(null);
  const [lastMove, setLastMove] = useState<SpectateWatchState["lastMove"]>(null);
  const [error, setError] = useState<string | null>(null);
  const joinedRef = useRef<string | null>(null);

  useEffect(() => {
    if (!ready || !gameId) return;

    const socket = getSocket();

    const onState = (payload: GameStatePayload) => {
      if (payload.state.gameId !== gameId) return;
      // Spectators always receive yourColor: null — ignore player-targeted emits.
      if (payload.yourColor != null) return;
      setState(payload.state);
      if (payload.clocks !== undefined) setClocks(payload.clocks ?? null);
      if (payload.startedAt !== undefined) setStartedAt(payload.startedAt ?? null);
      if (payload.finishedAt !== undefined) {
        setFinishedAt(payload.finishedAt ?? null);
      }
      setError(null);
    };

    const onAccepted = (payload: GameMoveAcceptedPayload) => {
      if (payload.state.gameId !== gameId) return;
      if (
        shouldPlayMoveSound({
          gameId,
          moveNumber: payload.move.moveNumber,
          requestId: payload.requestId,
        })
      ) {
        playSfx("placeDot");
      }
      setState(payload.state);
      setLastMove({
        x: payload.move.x,
        y: payload.move.y,
        color: payload.move.color,
        moveNumber: payload.move.moveNumber,
      });
    };

    const onFinished = (payload: GameFinishedPayload) => {
      if (payload.gameId !== gameId) return;
      setState(payload.state);
      setFinishedMessage(finishedLabel(payload));
      setFinishedReason(payload.reason);
      if (payload.startedAt !== undefined) setStartedAt(payload.startedAt ?? null);
      if (payload.finishedAt !== undefined) {
        setFinishedAt(payload.finishedAt ?? null);
      }
      if (payload.clocks) {
        setClocks({ ...payload.clocks, activeColor: null });
      }
    };

    const onError = (payload: ServerErrorPayload) => {
      if (payload.gameId && payload.gameId !== gameId) return;
      setError(payload.message);
    };

    socket.on(SocketEvents.gameState, onState);
    socket.on(SocketEvents.gameMoveAccepted, onAccepted);
    socket.on(SocketEvents.gameFinished, onFinished);
    socket.on(SocketEvents.serverError, onError);

    joinedRef.current = gameId;
    socket.emit(SocketEvents.spectateJoin, { gameId });

    return () => {
      socket.off(SocketEvents.gameState, onState);
      socket.off(SocketEvents.gameMoveAccepted, onAccepted);
      socket.off(SocketEvents.gameFinished, onFinished);
      socket.off(SocketEvents.serverError, onError);
      if (joinedRef.current === gameId) {
        socket.emit(SocketEvents.spectateLeave, { gameId });
        joinedRef.current = null;
      }
    };
  }, [ready, gameId]);

  return {
    ready,
    state,
    clocks,
    startedAt,
    finishedAt,
    finishedMessage,
    finishedReason,
    lastMove,
    error,
  };
}
