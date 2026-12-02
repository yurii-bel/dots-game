/** Product display name */
export const APP_NAME = "DOTS" as const;

/**
 * Classic Спортивные точки board size (СКСТ §1.4).
 * Shared reference for UI/server; authoritative size checks live in
 * `@dots/game-engine` `rules/classic`.
 */
export const DEFAULT_BOARD_WIDTH = 39 as const;
export const DEFAULT_BOARD_HEIGHT = 32 as const;

/** How many active ranked public games the Live list shows (by max Classical rating). */
export const LIVE_TOP_N = 3 as const;
