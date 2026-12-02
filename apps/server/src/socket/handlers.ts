import type { Server, Socket } from "socket.io";
import {
  GameCreatePayloadSchema,
  GameJoinPayloadSchema,
  GameLandingPayloadSchema,
  GameLeavePayloadSchema,
  GameMovePayloadSchema,
  GameResignPayloadSchema,
  GameSyncPayloadSchema,
  MatchmakingCancelPayloadSchema,
  MatchmakingJoinPayloadSchema,
  SpectateJoinPayloadSchema,
  SpectateLeavePayloadSchema,
  SpectateListPayloadSchema,
  SocketEvents,
  RATING_START,
  type GameCreateAck,
  type ServerErrorPayload,
  type WireGameState,
} from "@dots/shared";
import { matchmakingQueue } from "../matchmaking/queue.js";
import { liveRankedIndex } from "../game/live-index.js";
import { classicalRatingsForUsers } from "../game/live-ratings.js";
import {
  joinSpectatorRoom,
  leaveSpectatorRoom,
  spectatorRoomName,
} from "../game/spectate.js";
import { rooms, timingFields, type ActiveGame } from "../game/rooms.js";
import type { SocketAuthUser } from "../auth/socket-user.js";

type AuthedSocket = Socket & { data: { user: SocketAuthUser } };

function emitError(socket: Socket, payload: ServerErrorPayload): void {
  socket.emit(SocketEvents.serverError, payload);
}

function roomName(gameId: string): string {
  return `game:${gameId}`;
}

function joinSocketRoom(socket: Socket, gameId: string): void {
  void socket.join(roomName(gameId));
}

function authUser(socket: Socket): SocketAuthUser {
  return (socket as AuthedSocket).data.user;
}

/** Index a ranked public match for Live spectate (no-op for private rooms). */
async function indexRankedLiveGame(game: ActiveGame): Promise<void> {
  if (game.mode !== "matchmaking") return;
  const blue = game.seats.blue;
  const red = game.seats.red;
  if (!blue || !red) return;

  const ratings = await classicalRatingsForUsers([blue.userId, red.userId]);
  liveRankedIndex.upsert({
    gameId: game.id,
    blue: {
      userId: blue.userId,
      nickname: blue.nickname,
      rating: ratings.get(blue.userId) ?? RATING_START,
    },
    red: {
      userId: red.userId,
      nickname: red.nickname,
      rating: ratings.get(red.userId) ?? RATING_START,
    },
  });
}

function unindexLiveGame(gameId: string): void {
  liveRankedIndex.remove(gameId);
}

function emitSpectateGames(socket: Socket): void {
  socket.emit(SocketEvents.spectateGames, { games: liveRankedIndex.top() });
}

/** Fan-out authoritative state + timing to read-only spectators. */
function emitStateToSpectators(
  io: Server,
  game: ActiveGame,
  state: WireGameState,
): void {
  const timing = timingFields(game);
  io.to(spectatorRoomName(game.id)).emit(SocketEvents.gameState, {
    state,
    yourColor: null,
    ...timing,
  });
}

/** All connected sockets whose handshake resolved to this Prisma userId. */
function socketsForUser(io: Server, userId: string): Socket[] {
  const out: Socket[] = [];
  for (const s of io.sockets.sockets.values()) {
    const user = (s as AuthedSocket).data?.user;
    if (user?.userId === userId) out.push(s);
  }
  return out;
}

/**
 * Prefer live sockets for userId; fall back to the queued socketId when still
 * connected. Updates seat.socketId to a live id when found.
 */
function resolveSeatTargets(
  io: Server,
  userId: string,
  queuedSocketId: string | null,
): Socket[] {
  const live = socketsForUser(io, userId);
  if (live.length > 0) return live;
  if (queuedSocketId) {
    const queued = io.sockets.sockets.get(queuedSocketId);
    if (queued) return [queued];
  }
  return [];
}

function broadcastFinished(io: Server, game: ActiveGame): void {
  const state = rooms.wire(game);
  if (!state || !game.finishedReason) return;
  unindexLiveGame(game.id);
  const payload = {
    gameId: game.id,
    reason: game.finishedReason,
    winner: game.winner,
    state,
    ...timingFields(game),
  };
  io.to(roomName(game.id)).emit(SocketEvents.gameFinished, payload);
  io.to(spectatorRoomName(game.id)).emit(SocketEvents.gameFinished, payload);
}

function emitStartedToSeats(io: Server, game: ActiveGame, state: WireGameState): void {
  const timing = timingFields(game);
  for (const color of ["blue", "red"] as const) {
    const seat = game.seats[color];
    if (!seat?.socketId) continue;
    const target = io.sockets.sockets.get(seat.socketId);
    if (!target) continue;
    joinSocketRoom(target, game.id);
    target.emit(SocketEvents.gameStarted, {
      gameId: game.id,
      color,
      state,
      roomCode: game.roomCode ?? undefined,
      ...timing,
    });
    target.emit(SocketEvents.gameState, { state, yourColor: color, ...timing });
  }
}

const CLOCK_TICK_MS = 250;

/** Server-authoritative Option B clock ticker — finishes timed-out games. */
export function startClockTicker(io: Server): () => void {
  const id = setInterval(() => {
    const finished = rooms.tickAllClocks();
    for (const game of finished) {
      broadcastFinished(io, game);
      // Push final state + clocks so clients freeze correctly.
      const timing = timingFields(game);
      const state = rooms.wire(game);
      if (!state) continue;
      for (const color of ["blue", "red"] as const) {
        const seat = game.seats[color];
        if (!seat?.socketId) continue;
        const target = io.sockets.sockets.get(seat.socketId);
        target?.emit(SocketEvents.gameState, {
          state,
          yourColor: color,
          ...timing,
        });
      }
      emitStateToSpectators(io, game, state);
    }
  }, CLOCK_TICK_MS);
  return () => clearInterval(id);
}

export function registerSocketHandlers(io: Server, socket: Socket): void {
  socket.on(SocketEvents.matchmakingJoin, (raw: unknown) => {
    const parsed = MatchmakingJoinPayloadSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      emitError(socket, { code: "INVALID_PAYLOAD", message: "Invalid matchmaking:join" });
      return;
    }

    const user = authUser(socket);
    const existing = rooms.findByUser(user.userId);
    if (existing && existing.status !== "finished") {
      // Already in a live game — reattach; do not touch the matchmaking queue.
      matchmakingQueue.remove(user.userId);
      const color = rooms.attachSocketByUser(existing, user.userId, socket.id);
      joinSocketRoom(socket, existing.id);
      const state = rooms.wire(existing);
      const timing = timingFields(existing);
      if (state && color) {
        socket.emit(SocketEvents.matchmakingFound, {
          gameId: existing.id,
          color,
          state,
          ...timing,
        });
        socket.emit(SocketEvents.gameStarted, {
          gameId: existing.id,
          color,
          state,
          roomCode: existing.roomCode ?? undefined,
          ...timing,
        });
        socket.emit(SocketEvents.gameState, {
          state,
          yourColor: color,
          ...timing,
        });
      } else if (color && existing.status === "waiting") {
        socket.emit(SocketEvents.gameStarted, {
          gameId: existing.id,
          color,
          roomCode: existing.roomCode ?? undefined,
          state: rooms.waitingPlaceholder(existing),
          ...timing,
        });
      }
      return;
    }

    const result = matchmakingQueue.enqueue({
      userId: user.userId,
      nickname: user.nickname,
      socketId: socket.id,
    });

    if (result.kind === "already_queued" || result.kind === "enqueued") {
      // Quiet success — client stays on "Finding match…"; clear prior errors client-side.
      return;
    }

    const blueSocketId = result.blue.socketId;
    const redSocketId = result.red.socketId;

    void rooms
      .createMatchmakingGame({
        blue: {
          userId: result.blue.userId,
          nickname: result.blue.nickname,
          socketId: blueSocketId,
        },
        red: {
          userId: result.red.userId,
          nickname: result.red.nickname,
          socketId: redSocketId,
        },
      })
      .then(async (game) => {
        await indexRankedLiveGame(game);
        const state = rooms.wire(game)!;
        const timing = timingFields(game);
        for (const color of ["blue", "red"] as const) {
          const seat = game.seats[color]!;
          const queuedId = color === "blue" ? blueSocketId : redSocketId;
          const targets = resolveSeatTargets(io, seat.userId, queuedId);
          if (targets.length === 0) continue;
          // Prefer the first live socket as the canonical seat binding.
          rooms.attachSocketByUser(game, seat.userId, targets[0]!.id);
          for (const target of targets) {
            joinSocketRoom(target, game.id);
            target.emit(SocketEvents.matchmakingFound, {
              gameId: game.id,
              color,
              state,
              ...timing,
            });
            target.emit(SocketEvents.gameStarted, {
              gameId: game.id,
              color,
              state,
              ...timing,
            });
            target.emit(SocketEvents.gameState, {
              state,
              yourColor: color,
              ...timing,
            });
          }
        }
      })
      .catch((err: unknown) => {
        console.error("[matchmaking] failed to create game", err);
        // Put both back without pairing them against each other.
        matchmakingQueue.putBack({
          userId: result.blue.userId,
          nickname: result.blue.nickname,
          socketId: blueSocketId,
        });
        matchmakingQueue.putBack({
          userId: result.red.userId,
          nickname: result.red.nickname,
          socketId: redSocketId,
        });
        emitError(socket, { code: "INTERNAL", message: "Failed to create match" });
      });
  });

  socket.on(SocketEvents.matchmakingCancel, (raw: unknown) => {
    const parsed = MatchmakingCancelPayloadSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      emitError(socket, { code: "INVALID_PAYLOAD", message: "Invalid matchmaking:cancel" });
      return;
    }
    matchmakingQueue.remove(authUser(socket).userId);
  });

  socket.on(SocketEvents.gameCreate, (raw: unknown, ack?: (res: GameCreateAck) => void) => {
    const parsed = GameCreatePayloadSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      emitError(socket, { code: "INVALID_PAYLOAD", message: "Invalid game:create" });
      return;
    }

    const user = authUser(socket);
    void rooms
      .createPrivateRoom({
        userId: user.userId,
        nickname: user.nickname,
        socketId: socket.id,
      })
      .then(({ game, color, roomCode, playerId }) => {
        joinSocketRoom(socket, game.id);
        const payload: GameCreateAck = {
          gameId: game.id,
          roomCode,
          color,
          playerId,
        };
        ack?.(payload);
        // Lobby only — full board + startedAt arrive when opponent joins.
        socket.emit(SocketEvents.gameStarted, {
          gameId: game.id,
          color,
          roomCode,
          state: rooms.waitingPlaceholder(game),
          ...timingFields(game),
        });
      })
      .catch((err: unknown) => {
        const message = err instanceof Error ? err.message : "create failed";
        const code = message === "ALREADY_IN_GAME" ? "ALREADY_IN_GAME" : "INTERNAL";
        emitError(socket, {
          code,
          message: code === "ALREADY_IN_GAME" ? "Already in a game" : message,
        });
      });
  });

  socket.on(SocketEvents.gameJoin, (raw: unknown) => {
    const parsed = GameJoinPayloadSchema.safeParse(raw);
    if (!parsed.success) {
      emitError(socket, { code: "INVALID_PAYLOAD", message: "Invalid game:join" });
      return;
    }

    const user = authUser(socket);
    void rooms
      .joinPrivateRoom({
        gameIdOrCode: parsed.data.gameId,
        userId: user.userId,
        nickname: user.nickname,
        socketId: socket.id,
      })
      .then(({ game, color, justStarted, playerId }) => {
        void playerId;
        joinSocketRoom(socket, game.id);
        const state = rooms.wire(game);

        if (justStarted && state) {
          emitStartedToSeats(io, game, state);
          return;
        }

        if (state) {
          // Reconnect into an in-progress (or finished) game.
          const timing = timingFields(game);
          socket.emit(SocketEvents.gameState, { state, yourColor: color, ...timing });
          const seat = rooms.seatOfUser(game, user.userId);
          socket.to(roomName(game.id)).emit(SocketEvents.gameOpponentReconnected, {
            gameId: game.id,
            playerId: seat!.playerId,
            color,
          });
          if (game.status === "finished" && game.finishedReason) {
            socket.emit(SocketEvents.gameFinished, {
              gameId: game.id,
              reason: game.finishedReason,
              winner: game.winner,
              state,
              ...timing,
            });
          }
          return;
        }

        // Still waiting for second seat — confirm seat to joiner.
        socket.emit(SocketEvents.gameStarted, {
          gameId: game.id,
          color,
          roomCode: game.roomCode ?? undefined,
          state: rooms.waitingPlaceholder(game),
          ...timingFields(game),
        });
      })
      .catch((err: unknown) => {
        const message = err instanceof Error ? err.message : "join failed";
        const code =
          message === "GAME_NOT_FOUND"
            ? "GAME_NOT_FOUND"
            : message === "ROOM_FULL"
              ? "ROOM_FULL"
              : message === "GAME_NOT_IN_PROGRESS"
                ? "GAME_NOT_IN_PROGRESS"
                : message === "ALREADY_IN_GAME"
                  ? "ALREADY_IN_GAME"
                  : "INTERNAL";
        emitError(socket, {
          code,
          message:
            message === "ALREADY_IN_GAME" ? "Already in a game" : message,
          ...(code === "GAME_NOT_FOUND"
            ? { gameId: parsed.data.gameId }
            : {}),
        });
      });
  });

  socket.on(SocketEvents.gameSync, (raw: unknown) => {
    const parsed = GameSyncPayloadSchema.safeParse(raw);
    if (!parsed.success) {
      emitError(socket, { code: "INVALID_PAYLOAD", message: "Invalid game:sync" });
      return;
    }

    const user = authUser(socket);
    const game = rooms.get(parsed.data.gameId) ?? rooms.findByRoomCode(parsed.data.gameId);
    if (!game) {
      emitError(socket, {
        code: "GAME_NOT_FOUND",
        message: "Game not found",
        gameId: parsed.data.gameId,
      });
      return;
    }

    const color = rooms.attachSocketByUser(game, user.userId, socket.id);
    if (!color) {
      emitError(socket, { code: "NOT_IN_GAME", message: "Not a player in this game" });
      return;
    }

    joinSocketRoom(socket, game.id);
    const state = rooms.wire(game);
    const seat = rooms.seatOfUser(game, user.userId)!;

    if (!state && game.status === "waiting") {
      // Waiting private room — restore lobby chrome without an engine board.
      socket.emit(SocketEvents.gameStarted, {
        gameId: game.id,
        color,
        roomCode: game.roomCode ?? undefined,
        state: rooms.waitingPlaceholder(game),
        ...timingFields(game),
      });
      return;
    }

    const timing = timingFields(game);

    if (state) {
      socket.emit(SocketEvents.gameState, { state, yourColor: color, ...timing });
      socket.to(roomName(game.id)).emit(SocketEvents.gameOpponentReconnected, {
        gameId: game.id,
        playerId: seat.playerId,
        color,
      });
    }

    if (game.status === "finished" && state && game.finishedReason) {
      socket.emit(SocketEvents.gameFinished, {
        gameId: game.id,
        reason: game.finishedReason,
        winner: game.winner,
        state,
        ...timing,
      });
    }
  });

  socket.on(SocketEvents.gameLeave, (raw: unknown) => {
    const parsed = GameLeavePayloadSchema.safeParse(raw);
    if (!parsed.success) {
      emitError(socket, { code: "INVALID_PAYLOAD", message: "Invalid game:leave" });
      return;
    }

    const user = authUser(socket);
    const result = rooms.leave(parsed.data.gameId, user.userId);
    if (!result) {
      emitError(socket, { code: "NOT_IN_GAME", message: "Cannot leave this game" });
      return;
    }

    void socket.leave(roomName(parsed.data.gameId));

    if (result.kind === "destroyed") {
      unindexLiveGame(result.gameId);
      return;
    }

    if (result.kind === "noop_finished") {
      return;
    }

    if (result.kind === "seat_freed") {
      socket.to(roomName(result.game.id)).emit(SocketEvents.gameOpponentDisconnected, {
        gameId: result.game.id,
        playerId: result.playerId,
        color: result.color,
      });
      return;
    }

    // in_progress leave → resign: notify presence then finished.
    const seat = rooms.seatOfUser(result.game, user.userId);
    const color = seat ? rooms.colorOf(result.game, seat.playerId) : null;
    if (color && seat) {
      socket.to(roomName(result.game.id)).emit(SocketEvents.gameOpponentDisconnected, {
        gameId: result.game.id,
        playerId: seat.playerId,
        color,
      });
    }
    broadcastFinished(io, result.game);
  });

  socket.on(SocketEvents.gameMove, (raw: unknown) => {
    const parsed = GameMovePayloadSchema.safeParse(raw);
    if (!parsed.success) {
      emitError(socket, { code: "INVALID_PAYLOAD", message: "Invalid game:move" });
      return;
    }

    const user = authUser(socket);
    const game = rooms.get(parsed.data.gameId);
    const seat = game ? rooms.seatOfUser(game, user.userId) : null;
    if (!game || !seat) {
      socket.emit(SocketEvents.gameMoveRejected, {
        requestId: parsed.data.requestId,
        code: "NOT_IN_GAME",
        message: "You are not a player in this game.",
      });
      return;
    }

    const result = rooms.applyPlayerMove({
      ...parsed.data,
      playerId: seat.playerId,
    });

    if (result.kind === "rejected") {
      socket.emit(SocketEvents.gameMoveRejected, result.payload);
      // Late move after timeout — still notify both seats of the finish.
      if (result.game?.status === "finished" && result.game.finishedReason === "timeout") {
        broadcastFinished(io, result.game);
      }
      return;
    }

    // Broadcast accepted move + authoritative state to the Socket.IO room.
    io.to(roomName(result.game.id)).emit(SocketEvents.gameMoveAccepted, result.payload);
    io.to(spectatorRoomName(result.game.id)).emit(
      SocketEvents.gameMoveAccepted,
      result.payload,
    );
    const timing = timingFields(result.game);
    for (const color of ["blue", "red"] as const) {
      const s = result.game.seats[color];
      if (!s?.socketId) continue;
      const target = io.sockets.sockets.get(s.socketId);
      target?.emit(SocketEvents.gameState, {
        state: result.payload.state,
        yourColor: color,
        ...timing,
      });
    }
    emitStateToSpectators(io, result.game, result.payload.state);

    if (result.game.status === "finished") {
      broadcastFinished(io, result.game);
    }
  });

  socket.on(SocketEvents.gameResign, (raw: unknown) => {
    const parsed = GameResignPayloadSchema.safeParse(raw);
    if (!parsed.success) {
      emitError(socket, { code: "INVALID_PAYLOAD", message: "Invalid game:resign" });
      return;
    }

    const user = authUser(socket);
    const gameRef = rooms.get(parsed.data.gameId);
    const seat = gameRef ? rooms.seatOfUser(gameRef, user.userId) : null;
    if (!seat) {
      emitError(socket, {
        code: "GAME_NOT_IN_PROGRESS",
        message: "Cannot resign this game",
      });
      return;
    }

    const game = rooms.resign(parsed.data.gameId, seat.playerId);
    if (!game) {
      emitError(socket, {
        code: "GAME_NOT_IN_PROGRESS",
        message: "Cannot resign this game",
      });
      return;
    }

    broadcastFinished(io, game);
  });

  socket.on(SocketEvents.gameLanding, (raw: unknown) => {
    const parsed = GameLandingPayloadSchema.safeParse(raw);
    if (!parsed.success) {
      emitError(socket, { code: "INVALID_PAYLOAD", message: "Invalid game:landing" });
      return;
    }

    const user = authUser(socket);
    const gameRef = rooms.get(parsed.data.gameId);
    const seat = gameRef ? rooms.seatOfUser(gameRef, user.userId) : null;
    if (!seat) {
      emitError(socket, {
        code: "GAME_NOT_IN_PROGRESS",
        message: "Cannot declare landing for this game",
      });
      return;
    }

    const game = rooms.declarePlayerLanding(parsed.data.gameId, seat.playerId);
    if (!game) {
      emitError(socket, {
        code: "GAME_NOT_IN_PROGRESS",
        message: "Cannot declare landing for this game",
      });
      return;
    }

    broadcastFinished(io, game);
  });

  socket.on(SocketEvents.spectateList, (raw: unknown) => {
    const parsed = SpectateListPayloadSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      emitError(socket, { code: "INVALID_PAYLOAD", message: "Invalid spectate:list" });
      return;
    }
    // Auth is already required by the Socket.IO handshake middleware.
    emitSpectateGames(socket);
  });

  socket.on(SocketEvents.spectateJoin, (raw: unknown) => {
    const parsed = SpectateJoinPayloadSchema.safeParse(raw);
    if (!parsed.success) {
      emitError(socket, { code: "INVALID_PAYLOAD", message: "Invalid spectate:join" });
      return;
    }

    const user = authUser(socket);
    const game = rooms.get(parsed.data.gameId);
    if (!game || game.mode !== "matchmaking") {
      emitError(socket, {
        code: "GAME_NOT_FOUND",
        message: "Live game not found",
        gameId: parsed.data.gameId,
      });
      return;
    }

    // Seated players use game:sync / play path — not spectate.
    if (rooms.colorOfUser(game, user.userId)) {
      emitError(socket, {
        code: "ALREADY_IN_GAME",
        message: "You are a player in this game",
        gameId: game.id,
      });
      return;
    }

    if (game.status === "waiting" || !game.engine) {
      emitError(socket, {
        code: "GAME_NOT_IN_PROGRESS",
        message: "Game is not in progress",
        gameId: game.id,
      });
      return;
    }

    // Drop any prior spectate room on this socket.
    leaveSpectatorRoom(socket);
    joinSpectatorRoom(socket, game.id);

    const state = rooms.wire(game);
    if (!state) {
      emitError(socket, {
        code: "GAME_NOT_FOUND",
        message: "Live game not found",
        gameId: game.id,
      });
      return;
    }

    const timing = timingFields(game);
    socket.emit(SocketEvents.gameState, {
      state,
      yourColor: null,
      ...timing,
    });

    if (game.status === "finished" && game.finishedReason) {
      // Still allow late joiners to see the final board once.
      socket.emit(SocketEvents.gameFinished, {
        gameId: game.id,
        reason: game.finishedReason,
        winner: game.winner,
        state,
        ...timing,
      });
    }
  });

  socket.on(SocketEvents.spectateLeave, (raw: unknown) => {
    const parsed = SpectateLeavePayloadSchema.safeParse(raw);
    if (!parsed.success) {
      emitError(socket, { code: "INVALID_PAYLOAD", message: "Invalid spectate:leave" });
      return;
    }
    leaveSpectatorRoom(socket, parsed.data.gameId);
  });

  socket.on("disconnect", () => {
    // Spectators never hold seats — only clear their watch room binding.
    leaveSpectatorRoom(socket);

    // Keep the queue seat; only clear this socket binding so a later opponent
    // can still pair and so reconnect can refresh the same userId seat.
    matchmakingQueue.clearSocket(socket.id);
    const left = rooms.markDisconnected(socket.id);
    if (!left) return;

    socket.to(roomName(left.game.id)).emit(SocketEvents.gameOpponentDisconnected, {
      gameId: left.game.id,
      playerId: left.playerId,
      color: left.color,
    });
  });
}
