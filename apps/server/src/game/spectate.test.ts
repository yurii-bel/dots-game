import { describe, expect, it, beforeEach } from "vitest";
import { SpectatorRegistry, spectatorRoomName } from "./spectate.js";

describe("SpectatorRegistry", () => {
  let registry: SpectatorRegistry;

  beforeEach(() => {
    registry = new SpectatorRegistry();
  });

  it("tracks join/leave per socket", () => {
    registry.join("s1", "g1");
    expect(registry.gameOf("s1")).toBe("g1");
    expect(registry.socketsIn("g1")).toEqual(["s1"]);

    registry.join("s2", "g1");
    expect(registry.socketsIn("g1").sort()).toEqual(["s1", "s2"]);

    expect(registry.leave("s1")).toBe("g1");
    expect(registry.gameOf("s1")).toBeNull();
    expect(registry.socketsIn("g1")).toEqual(["s2"]);
  });

  it("moves a socket to a new game on re-join", () => {
    registry.join("s1", "g1");
    registry.join("s1", "g2");
    expect(registry.gameOf("s1")).toBe("g2");
    expect(registry.socketsIn("g1")).toEqual([]);
    expect(registry.socketsIn("g2")).toEqual(["s1"]);
  });
});

describe("spectatorRoomName", () => {
  it("namespaces spectate rooms separately from player rooms", () => {
    expect(spectatorRoomName("abc")).toBe("spectate:abc");
  });
});
