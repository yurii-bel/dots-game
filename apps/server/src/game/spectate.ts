/**
 * Spectator socket tracking for ranked public games.
 * Spectators join Socket.IO room `spectate:${gameId}` and never hold seats.
 */

import type { Socket } from "socket.io";

/** Socket.IO room for read-only watchers of a game. */
export function spectatorRoomName(gameId: string): string {
  return `spectate:${gameId}`;
}

export class SpectatorRegistry {
  /** socketId → gameId currently spectating */
  private readonly bySocket = new Map<string, string>();
  /** gameId → set of socketIds */
  private readonly byGame = new Map<string, Set<string>>();

  join(socketId: string, gameId: string): void {
    const prev = this.bySocket.get(socketId);
    if (prev && prev !== gameId) {
      this.leave(socketId);
    }
    this.bySocket.set(socketId, gameId);
    let set = this.byGame.get(gameId);
    if (!set) {
      set = new Set();
      this.byGame.set(gameId, set);
    }
    set.add(socketId);
  }

  leave(socketId: string): string | null {
    const gameId = this.bySocket.get(socketId);
    if (!gameId) return null;
    this.bySocket.delete(socketId);
    const set = this.byGame.get(gameId);
    if (set) {
      set.delete(socketId);
      if (set.size === 0) this.byGame.delete(gameId);
    }
    return gameId;
  }

  gameOf(socketId: string): string | null {
    return this.bySocket.get(socketId) ?? null;
  }

  socketsIn(gameId: string): string[] {
    return [...(this.byGame.get(gameId) ?? [])];
  }

  clear(): void {
    this.bySocket.clear();
    this.byGame.clear();
  }
}

export const spectators = new SpectatorRegistry();

export function joinSpectatorRoom(socket: Socket, gameId: string): void {
  spectators.join(socket.id, gameId);
  void socket.join(spectatorRoomName(gameId));
}

export function leaveSpectatorRoom(socket: Socket, gameId?: string): void {
  const current = spectators.gameOf(socket.id);
  const target = gameId ?? current;
  if (!target) return;
  if (current === target) {
    spectators.leave(socket.id);
  }
  void socket.leave(spectatorRoomName(target));
}
