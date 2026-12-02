import { z } from "zod";
import { GameClocksSchema } from "./clocks";

/** Opaque player id (server-issued UUID for live games / engine seats). */
export const PlayerIdSchema = z.string().uuid();
export type PlayerId = z.infer<typeof PlayerIdSchema>;

/** Prisma User id (cuid) — authenticated account, distinct from seat playerId. */
export const UserIdSchema = z.string().min(1);
export type UserId = z.infer<typeof UserIdSchema>;

export const PlayerColorSchema = z.enum(["blue", "red"]);
export type PlayerColor = z.infer<typeof PlayerColorSchema>;

export const GameStatusSchema = z.enum(["in_progress", "finished"]);
export type GameStatus = z.infer<typeof GameStatusSchema>;

export const MoveErrorCodeSchema = z.enum([
  "GAME_NOT_IN_PROGRESS",
  "UNKNOWN_PLAYER",
  "NOT_YOUR_TURN",
  "OUT_OF_BOUNDS",
  "OCCUPIED",
  "DISABLED",
  "VERSION_MISMATCH",
  "INVALID_PAYLOAD",
  "NOT_IN_GAME",
  "GAME_NOT_FOUND",
  "ROOM_FULL",
  "ALREADY_IN_QUEUE",
  "ALREADY_IN_GAME",
  "UNAUTHORIZED",
  "NICKNAME_REQUIRED",
]);
export type MoveErrorCode = z.infer<typeof MoveErrorCodeSchema>;

/** Socket.IO handshake auth — Clerk JWT only; no client identity claims. */
export const SocketHandshakeAuthSchema = z.object({
  token: z.string().min(1),
});
export type SocketHandshakeAuth = z.infer<typeof SocketHandshakeAuthSchema>;

/** One board intersection on the wire. */
export const WireCellSchema = z.object({
  color: PlayerColorSchema.nullable(),
  disabled: z.boolean(),
  capturedBy: PlayerColorSchema.nullable(),
});
export type WireCell = z.infer<typeof WireCellSchema>;

export const WireBoardSchema = z.object({
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  cells: z.array(WireCellSchema),
});
export type WireBoard = z.infer<typeof WireBoardSchema>;

/** Authoritative game snapshot sent to clients (no rules logic). */
export const WireGameStateSchema = z.object({
  gameId: z.string().min(1),
  ruleset: z.literal("classic"),
  rulesetVersion: z.string().min(1),
  board: WireBoardSchema,
  currentPlayer: PlayerColorSchema,
  players: z.object({
    blue: PlayerIdSchema,
    red: PlayerIdSchema,
  }),
  /** Display nicknames per seat (null while seat empty). */
  nicknames: z.object({
    blue: z.string().min(1).nullable(),
    red: z.string().min(1).nullable(),
  }),
  scores: z.object({
    blue: z.number().int().nonnegative(),
    red: z.number().int().nonnegative(),
  }),
  /** Same as engine moveNumber; used as optimistic concurrency version. */
  version: z.number().int().nonnegative(),
  status: GameStatusSchema,
  winner: PlayerColorSchema.nullable().optional(),
});
export type WireGameState = z.infer<typeof WireGameStateSchema>;

export const SocketEvents = {
  // Client → server
  matchmakingJoin: "matchmaking:join",
  matchmakingCancel: "matchmaking:cancel",
  gameCreate: "game:create",
  gameJoin: "game:join",
  gameMove: "game:move",
  gameResign: "game:resign",
  gameLanding: "game:landing",
  gameLeave: "game:leave",
  gameSync: "game:sync",
  spectateList: "spectate:list",
  spectateJoin: "spectate:join",
  spectateLeave: "spectate:leave",
  // Server → client
  matchmakingFound: "matchmaking:found",
  gameStarted: "game:started",
  gameMoveAccepted: "game:move:accepted",
  gameMoveRejected: "game:move:rejected",
  gameState: "game:state",
  gameOpponentDisconnected: "game:opponent:disconnected",
  gameOpponentReconnected: "game:opponent:reconnected",
  gameFinished: "game:finished",
  spectateGames: "spectate:games",
  serverError: "server:error",
} as const;

export type SocketEventName = (typeof SocketEvents)[keyof typeof SocketEvents];

// --- Client → server payloads ---
// Identity (userId / nickname / color / seat playerId) comes from the verified
// socket session — never trust client-sent identity fields.

export const MatchmakingJoinPayloadSchema = z.object({}).strict();
export type MatchmakingJoinPayload = z.infer<typeof MatchmakingJoinPayloadSchema>;

export const MatchmakingCancelPayloadSchema = z.object({}).strict();
export type MatchmakingCancelPayload = z.infer<typeof MatchmakingCancelPayloadSchema>;

export const GameCreatePayloadSchema = z.object({}).strict();
export type GameCreatePayload = z.infer<typeof GameCreatePayloadSchema>;

export const GameJoinPayloadSchema = z.object({
  gameId: z.string().min(1),
});
export type GameJoinPayload = z.infer<typeof GameJoinPayloadSchema>;

export const GameMovePayloadSchema = z.object({
  gameId: z.string().min(1),
  x: z.number().int(),
  y: z.number().int(),
  /** Client's last known version; must match server or move is rejected. */
  expectedVersion: z.number().int().nonnegative(),
  /** Idempotency key — duplicate requestId returns the prior result. */
  requestId: z.string().uuid(),
});
export type GameMovePayload = z.infer<typeof GameMovePayloadSchema>;

export const GameResignPayloadSchema = z.object({
  gameId: z.string().min(1),
});
export type GameResignPayload = z.infer<typeof GameResignPayloadSchema>;

/** Declare заземление / landing (§8.1г). */
export const GameLandingPayloadSchema = z.object({
  gameId: z.string().min(1),
});
export type GameLandingPayload = z.infer<typeof GameLandingPayloadSchema>;

export const GameSyncPayloadSchema = z.object({
  gameId: z.string().min(1),
});
export type GameSyncPayload = z.infer<typeof GameSyncPayloadSchema>;

/** Explicit leave: waiting → release seat / destroy empty room; in_progress → resign. */
export const GameLeavePayloadSchema = z.object({
  gameId: z.string().min(1),
});
export type GameLeavePayload = z.infer<typeof GameLeavePayloadSchema>;

/** Request the current top live ranked public games. */
export const SpectateListPayloadSchema = z.object({}).strict();
export type SpectateListPayload = z.infer<typeof SpectateListPayloadSchema>;

/** Join a ranked public game as a read-only spectator. */
export const SpectateJoinPayloadSchema = z.object({
  gameId: z.string().min(1),
});
export type SpectateJoinPayload = z.infer<typeof SpectateJoinPayloadSchema>;

/** Leave a spectate room. */
export const SpectateLeavePayloadSchema = z.object({
  gameId: z.string().min(1),
});
export type SpectateLeavePayload = z.infer<typeof SpectateLeavePayloadSchema>;

// --- Server → client payloads ---

/** One row on the Live games list (ranked public 1v1 only). */
export const LiveGameEntrySchema = z.object({
  gameId: z.string().min(1),
  blue: z.object({
    nickname: z.string().min(1),
    rating: z.number().int(),
  }),
  red: z.object({
    nickname: z.string().min(1),
    rating: z.number().int(),
  }),
  /** max(blue.rating, red.rating) — sort key for the Live list. */
  sortKey: z.number().int(),
});
export type LiveGameEntry = z.infer<typeof LiveGameEntrySchema>;

export const SpectateGamesPayloadSchema = z.object({
  games: z.array(LiveGameEntrySchema),
});
export type SpectateGamesPayload = z.infer<typeof SpectateGamesPayloadSchema>;

/** Server wall-clock ms epoch + Option B clocks; omitted while waiting. */
export const GameTimingFieldsSchema = z.object({
  startedAt: z.number().int().nonnegative().optional(),
  finishedAt: z.number().int().nonnegative().optional(),
  clocks: GameClocksSchema.optional(),
});
export type GameTimingFields = z.infer<typeof GameTimingFieldsSchema>;

export const MatchmakingFoundPayloadSchema = z
  .object({
    gameId: z.string().min(1),
    color: PlayerColorSchema,
    state: WireGameStateSchema,
  })
  .merge(GameTimingFieldsSchema);
export type MatchmakingFoundPayload = z.infer<typeof MatchmakingFoundPayloadSchema>;

export const GameStartedPayloadSchema = z
  .object({
    gameId: z.string().min(1),
    color: PlayerColorSchema,
    state: WireGameStateSchema,
    /** Present for private rooms so the host can share a join code. */
    roomCode: z.string().min(1).optional(),
  })
  .merge(GameTimingFieldsSchema);
export type GameStartedPayload = z.infer<typeof GameStartedPayloadSchema>;

export const GameMoveAcceptedPayloadSchema = z.object({
  requestId: z.string().uuid(),
  move: z.object({
    playerId: PlayerIdSchema,
    color: PlayerColorSchema,
    x: z.number().int(),
    y: z.number().int(),
    moveNumber: z.number().int().positive(),
  }),
  state: WireGameStateSchema,
});
export type GameMoveAcceptedPayload = z.infer<typeof GameMoveAcceptedPayloadSchema>;

export const GameMoveRejectedPayloadSchema = z.object({
  requestId: z.string().uuid(),
  code: MoveErrorCodeSchema,
  message: z.string(),
  /** Current authoritative state when available (e.g. version mismatch). */
  state: WireGameStateSchema.optional(),
});
export type GameMoveRejectedPayload = z.infer<typeof GameMoveRejectedPayloadSchema>;

export const GameStatePayloadSchema = z
  .object({
    state: WireGameStateSchema,
    yourColor: PlayerColorSchema.nullable(),
  })
  .merge(GameTimingFieldsSchema);
export type GameStatePayload = z.infer<typeof GameStatePayloadSchema>;

export const GameOpponentPresencePayloadSchema = z.object({
  gameId: z.string().min(1),
  playerId: PlayerIdSchema,
  color: PlayerColorSchema,
});
export type GameOpponentPresencePayload = z.infer<
  typeof GameOpponentPresencePayloadSchema
>;

export const GameFinishedPayloadSchema = z
  .object({
    gameId: z.string().min(1),
    reason: z.enum([
      "board_full",
      "resign",
      "disconnect_forfeit",
      "landing",
      "timeout",
    ]),
    winner: PlayerColorSchema.nullable(),
    state: WireGameStateSchema,
  })
  .merge(GameTimingFieldsSchema);
export type GameFinishedPayload = z.infer<typeof GameFinishedPayloadSchema>;

export const ServerErrorPayloadSchema = z.object({
  code: MoveErrorCodeSchema.or(z.literal("INTERNAL")),
  message: z.string(),
  /** Present when the error is scoped to a specific game (e.g. sync miss). */
  gameId: z.string().min(1).optional(),
});
export type ServerErrorPayload = z.infer<typeof ServerErrorPayloadSchema>;

/** Private room create ack (waiting for opponent). */
export const GameCreateAckSchema = z.object({
  gameId: z.string().min(1),
  roomCode: z.string().min(1),
  color: PlayerColorSchema,
  /** Server-issued seat id for this connection (engine playerId). */
  playerId: PlayerIdSchema,
});
export type GameCreateAck = z.infer<typeof GameCreateAckSchema>;
