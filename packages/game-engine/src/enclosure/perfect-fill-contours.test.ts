import { describe, expect, it } from "vitest";
import {
  findClosedContoursAfterPerfectFill,
  findLandingCaptures,
  toIndex,
  withEmptiesFilled,
} from "../index";
import { buildClassicGame } from "../test-utils/build-game";

describe("findClosedContoursAfterPerfectFill (draw-only)", () => {
  it("matches §8.4 landing contours for a lone surroundable stone", () => {
    const game = buildClassicGame({
      currentPlayer: "red",
      dots: [{ x: 20, y: 16, color: "blue" }],
    });
    const interiorIdx = toIndex(game.board, 20, 16);
    const captures = findLandingCaptures(game.board, "blue");
    expect(captures.length).toBeGreaterThanOrEqual(1);
    const region = captures.find((c) => c.interior.includes(interiorIdx));
    expect(region).toBeDefined();
    if (!region) return;

    const draw = findClosedContoursAfterPerfectFill(
      game.board,
      "red",
      region.interior,
    );
    expect(new Set(draw.indices)).toEqual(new Set(region.contour.indices));
    expect(draw.color).toBe("red");
    expect(draw.indices.length).toBeGreaterThanOrEqual(3);
  });

  it("does not treat disabled / captured declarer stones as walls", () => {
    const game = buildClassicGame({
      currentPlayer: "red",
      dots: [{ x: 20, y: 16, color: "blue" }],
    });
    const idx = toIndex(game.board, 20, 16);
    // Post-§8.4 style: stone already forfeited on the real board.
    game.board.cells[idx] = {
      color: "blue",
      disabled: true,
      capturedBy: "red",
    };

    const contour = findClosedContoursAfterPerfectFill(game.board, "red", [idx]);
    expect(contour.indices).not.toContain(idx);
    expect(contour.indices.length).toBeGreaterThanOrEqual(3);
    for (const wall of contour.indices) {
      const cell = game.board.cells[wall]!;
      // Contour vertices are either real red stones or empty (ghost fillers).
      expect(cell.color === "red" || cell.color === null).toBe(true);
      expect(cell.disabled).toBe(false);
    }
  });

  it("withEmptiesFilled only fills empty enabled cells", () => {
    const game = buildClassicGame({
      dots: [
        { x: 5, y: 5, color: "blue" },
        { x: 6, y: 5, color: "red" },
      ],
    });
    const disabledIdx = toIndex(game.board, 7, 5);
    game.board.cells[disabledIdx] = {
      color: null,
      disabled: true,
      capturedBy: "red",
    };

    const hyp = withEmptiesFilled(game.board, "red");
    expect(hyp.cells[toIndex(hyp, 5, 5)]?.color).toBe("blue");
    expect(hyp.cells[toIndex(hyp, 6, 5)]?.color).toBe("red");
    expect(hyp.cells[disabledIdx]?.color).toBeNull();
    expect(hyp.cells[disabledIdx]?.disabled).toBe(true);
    expect(hyp.cells[toIndex(hyp, 8, 5)]?.color).toBe("red");
  });
});
