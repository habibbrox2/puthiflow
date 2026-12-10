/**
 * @jest-environment node
 *
 * E0 prototype: page<->viewport coordinate math for the future object editor.
 * The contract under test is round-trip fidelity at every rotation/scale —
 * this is exactly what E1 drag/resize will rely on.
 */

const {
  MIN_OBJECT_SIZE,
  clampRectToPage,
  moveRect,
  normalizeRotation,
  pageRectToViewportRect,
  pageToViewportPoint,
  rectCenter,
  resizeRect,
  rotatePointAroundCenter,
  viewportRectToPageRect,
  viewportSize,
  viewportToPagePoint,
} = require("../src/editor-geometry.js");

const A4 = { pageWidth: 595.28, pageHeight: 841.89 };
const view = (rotation, scale) => ({ ...A4, rotation, scale });

const close = (a, b) => Math.abs(a - b) < 1e-9;

describe("normalizeRotation", () => {
  test("canonicalizes arbitrary angles to 0/90/180/270", () => {
    expect(normalizeRotation(0)).toBe(0);
    expect(normalizeRotation(90)).toBe(90);
    expect(normalizeRotation(450)).toBe(90);
    expect(normalizeRotation(-90)).toBe(270);
    expect(normalizeRotation(-180)).toBe(180);
    expect(normalizeRotation(37)).toBe(0);
    expect(normalizeRotation(undefined)).toBe(0);
  });
});

describe("viewportSize", () => {
  test("swaps dimensions for quarter rotations", () => {
    expect(viewportSize(view(0, 2))).toEqual({ width: 595.28 * 2, height: 841.89 * 2 });
    expect(viewportSize(view(90, 2))).toEqual({ width: 841.89 * 2, height: 595.28 * 2 });
    expect(viewportSize(view(270, 1))).toEqual({ width: 841.89, height: 595.28 });
  });
});

describe("point round-trips (the E1 contract)", () => {
  const points = [
    { x: 0, y: 0 },
    { x: 10, y: 20 },
    { x: 595.28, y: 841.89 },
    { x: 300.5, y: 123.25 },
  ];

  test.each([0, 90, 180, 270])("rotation %i round-trips at scales 0.5/1/2.5", (rotation) => {
    for (const scale of [0.5, 1, 2.5]) {
      const v = view(rotation, scale);
      for (const p of points) {
        const back = viewportToPagePoint(pageToViewportPoint(p, v), v);
        expect(close(back.x, p.x)).toBe(true);
        expect(close(back.y, p.y)).toBe(true);
      }
    }
  });

  test("rotation 0 maps page bottom-left to viewport bottom-left", () => {
    const v = view(0, 1);
    expect(pageToViewportPoint({ x: 0, y: 0 }, v)).toEqual({ x: 0, y: 841.89 });
    expect(pageToViewportPoint({ x: 595.28, y: 841.89 }, v)).toEqual({ x: 595.28, y: 0 });
  });

  test("rejects degenerate views", () => {
    expect(() => pageToViewportPoint({ x: 0, y: 0 }, { pageWidth: 0, pageHeight: 10, scale: 1 })).toThrow(
      /pageWidth/
    );
    expect(() => viewportToPagePoint({ x: 0, y: 0 }, { ...A4, scale: 0 })).toThrow(/scale/);
  });
});

describe("rect round-trips", () => {
  const rect = { x: 72, y: 100, width: 200, height: 120 };

  test.each([0, 90, 180, 270])("rotation %i preserves the page rect", (rotation) => {
    const v = view(rotation, 1.75);
    const back = viewportRectToPageRect(pageRectToViewportRect(rect, v), v);
    expect(close(back.x, rect.x)).toBe(true);
    expect(close(back.y, rect.y)).toBe(true);
    expect(close(back.width, rect.width)).toBe(true);
    expect(close(back.height, rect.height)).toBe(true);
  });

  test("viewport rect at 200% doubles page-space extents / scale", () => {
    const v = view(0, 2);
    const vr = pageRectToViewportRect(rect, v);
    expect(vr.width).toBe(400);
    expect(vr.height).toBe(240);
  });
});

describe("clampRectToPage", () => {
  const page = { width: 595, height: 842 };

  test("pulls overflowing rects back inside", () => {
    expect(clampRectToPage({ x: 500, y: 800, width: 200, height: 100 }, page)).toEqual({
      x: 395,
      y: 742,
      width: 200,
      height: 100,
    });
    expect(clampRectToPage({ x: -20, y: -5, width: 50, height: 50 }, page)).toEqual({
      x: 0,
      y: 0,
      width: 50,
      height: 50,
    });
  });

  test("shrinks rects larger than the page", () => {
    expect(clampRectToPage({ x: 0, y: 0, width: 9999, height: 9999 }, page)).toEqual({
      x: 0,
      y: 0,
      width: 595,
      height: 842,
    });
  });
});

describe("resizeRect", () => {
  const rect = { x: 100, y: 100, width: 200, height: 100 };
  const page = { width: 595.28, height: 841.89 };

  test("east handle grows width only; north handle grows height only (y-up)", () => {
    expect(resizeRect(rect, "e", { x: 50, y: 0 })).toEqual({ x: 100, y: 100, width: 250, height: 100 });
    expect(resizeRect(rect, "n", { x: 0, y: 30 })).toEqual({ x: 100, y: 100, width: 200, height: 130 });
  });

  test("west/south handles move the origin edge and keep the opposite fixed", () => {
    expect(resizeRect(rect, "w", { x: -40, y: 0 })).toEqual({ x: 60, y: 100, width: 240, height: 100 });
    expect(resizeRect(rect, "s", { x: 0, y: -25 })).toEqual({ x: 100, y: 75, width: 200, height: 125 });
  });

  test("aspect-locked corner resize preserves the ratio", () => {
    const out = resizeRect(rect, "se", { x: 100, y: 10 }, { lockAspect: true });
    expect(close(out.width / out.height, 2)).toBe(true);
    expect(out.width).toBe(300);
    expect(out.height).toBe(150);
  });

  test("free corner resize does not preserve ratio", () => {
    // Page space is y-up: dy=+10 on the south handle moves the bottom edge UP.
    const out = resizeRect(rect, "se", { x: 100, y: 10 });
    expect(out.width).toBe(300);
    expect(out.height).toBe(90);
    expect(out.y).toBe(110);
  });

  test("never produces invalid geometry: minimum size and page clamp", () => {
    const shrunk = resizeRect(rect, "se", { x: -1000, y: -1000 }, { page });
    expect(shrunk.width).toBeGreaterThanOrEqual(MIN_OBJECT_SIZE);
    expect(shrunk.height).toBeGreaterThanOrEqual(MIN_OBJECT_SIZE);

    const grown = resizeRect(rect, "ne", { x: 10000, y: 10000 }, { page });
    expect(grown.x + grown.width).toBeLessThanOrEqual(page.width + 1e-9);
    expect(grown.y + grown.height).toBeLessThanOrEqual(page.height + 1e-9);
  });
});

describe("moveRect + rotation helpers", () => {
  test("moves and clamps", () => {
    const page = { width: 595, height: 842 };
    expect(moveRect({ x: 10, y: 10, width: 50, height: 50 }, { x: 5, y: -3 })).toEqual({
      x: 15,
      y: 7,
      width: 50,
      height: 50,
    });
    expect(moveRect({ x: 10, y: 10, width: 50, height: 50 }, { x: 9999, y: 0 }, page).x).toBe(545);
  });

  test("rotatePointAroundCenter rotates clockwise in y-up space", () => {
    const center = { x: 0, y: 0 };
    const east = rotatePointAroundCenter({ x: 10, y: 0 }, center, 90);
    expect(close(east.x, 0)).toBe(true);
    expect(close(east.y, 10)).toBe(true);
    const back = rotatePointAroundCenter(east, center, -90);
    expect(close(back.x, 10)).toBe(true);
    expect(close(back.y, 0)).toBe(true);
  });

  test("rectCenter is the midpoint", () => {
    expect(rectCenter({ x: 10, y: 20, width: 100, height: 60 })).toEqual({ x: 60, y: 50 });
  });
});
