/**
 * @jest-environment node
 *
 * Image-stamp overlay geometry: the round trip between display-space boxes
 * (what the handles manipulate) and page-fraction storage (what pdf-lib writes)
 * must hold at every zoom and display rotation.
 */
const {
  MIN_STAMP_DISPLAY_SIZE,
  constrainStampBox,
  moveStampBox,
  normalizeAngle,
  resizeStampBox,
  rotationFromPointer,
  snapRotation,
  stampBoxFromRatios,
  stampRatiosFromBox,
} = require("../src/stamp-overlay.js");

const PAGE = { pageWidth: 600, pageHeight: 800 };
const close = (value, expected) => expect(value).toBeCloseTo(expected, 6);

const page = (displayRotation, scale) => ({
  ...PAGE,
  displayRotation,
  scale,
});

const stamp = (overrides = {}) => ({
  widthRatio: 0.32,
  heightRatio: 0.12,
  xRatio: 0.4,
  yRatio: 0.7,
  rotation: 0,
  ...overrides,
});

const box = (overrides = {}) => ({
  center: { x: 200, y: 300 },
  width: 120,
  height: 60,
  angle: 0,
  ...overrides,
});

describe("normalizeAngle / snapRotation", () => {
  test("wraps angles into [0, 360)", () => {
    expect(normalizeAngle(0)).toBe(0);
    expect(normalizeAngle(360)).toBe(0);
    expect(normalizeAngle(-90)).toBe(270);
    expect(normalizeAngle(450)).toBe(90);
    expect(normalizeAngle(NaN)).toBe(0);
  });

  test("snaps to the nearest step", () => {
    expect(snapRotation(2.4)).toBe(0);
    expect(snapRotation(2.5)).toBe(5);
    expect(snapRotation(178, 5)).toBe(180);
    expect(snapRotation(-3, 5)).toBe(355);
    expect(snapRotation(87, 15)).toBe(90);
  });
});

describe("stampBoxFromRatios", () => {
  test("places the centre at the stored fraction", () => {
    const result = stampBoxFromRatios(stamp(), page(0, 2));
    // xRatio 0.4 * 600pt * scale 2 = 480px. yRatio is measured from the top,
    // so 0.7 lands 0.3 * 800 * 2 = 480px below the page top; display y is
    // measured from the top, giving 800 * 2 - 480 = 1120px.
    close(result.center.x, 480);
    close(result.center.y, 1120);
    close(result.width, 0.32 * 600 * 2);
    close(result.height, 0.12 * 800 * 2);
    close(result.angle, 0);
  });

  test("paints a PDF rotation as the mirrored CSS angle at each display rotation", () => {
    close(stampBoxFromRatios(stamp({ rotation: 45 }), page(0, 1)).angle, 315);
    close(stampBoxFromRatios(stamp({ rotation: 0 }), page(90, 1)).angle, 90);
    close(stampBoxFromRatios(stamp({ rotation: 45 }), page(90, 1)).angle, 45);
    close(stampBoxFromRatios(stamp({ rotation: 10 }), page(180, 1)).angle, 170);
    close(stampBoxFromRatios(stamp({ rotation: 10 }), page(270, 1)).angle, 260);
  });

  test("rotation moves the centre to the rotated viewport position", () => {
    const result = stampBoxFromRatios(stamp({ xRatio: 1, yRatio: 0 }), page(90, 1));
    // Page (600, 800) rotates 90deg clockwise: display width becomes 800.
    close(result.center.x, 800);
    close(result.center.y, 600);
  });

  test("rejects a view without a positive size or scale", () => {
    expect(() => stampBoxFromRatios(stamp(), page(0, 0))).toThrow(/scale/);
    expect(() =>
      stampBoxFromRatios(stamp(), { pageWidth: 0, pageHeight: 800, scale: 1 })
    ).toThrow(/pageWidth/);
  });
});

describe("stampRatiosFromBox", () => {
  test.each([
    [0, 0.5],
    [90, 1],
    [180, 2],
    [270, 0.5],
  ])("round-trips storage at display rotation %i, scale %f", (rotation, scale) => {
    const original = stamp({ rotation: 35 });
    const display = stampBoxFromRatios(original, page(rotation, scale));
    const restored = stampRatiosFromBox(display, page(rotation, scale));
    close(restored.widthRatio, original.widthRatio);
    close(restored.heightRatio, original.heightRatio);
    close(restored.xRatio, original.xRatio);
    close(restored.yRatio, original.yRatio);
    close(restored.rotation, original.rotation);
  });

  test("round-trips arbitrary stamp rotations", () => {
    for (const rotation of [0, 17, 90, 180, 270, 355]) {
      const original = stamp({ rotation });
      const restored = stampRatiosFromBox(
        stampBoxFromRatios(original, page(270, 1.75)),
        page(270, 1.75)
      );
      close(restored.rotation, rotation);
    }
  });

  test("keeps ratios inside the unit square", () => {
    const restored = stampRatiosFromBox(
      box({ center: { x: 5000, y: 9000 }, width: 9999, height: 9999 }),
      page(0, 1)
    );
    expect(restored.widthRatio).toBe(1);
    expect(restored.heightRatio).toBe(1);
    expect(restored.xRatio).toBe(1);
    expect(restored.yRatio).toBe(1);
  });
});

describe("moveStampBox", () => {
  test("translates the centre without touching size or angle", () => {
    const moved = moveStampBox(box(), { x: 15, y: -20 });
    close(moved.center.x, 215);
    close(moved.center.y, 280);
    expect(moved.width).toBe(120);
    expect(moved.height).toBe(60);
    expect(moved.angle).toBe(0);
  });
});

describe("constrainStampBox", () => {
  const pageSize = { width: 800, height: 1000 };

  test("pulls an axis-aligned box fully inside the page", () => {
    const result = constrainStampBox(box({ center: { x: 10, y: 1990 } }), pageSize);
    close(result.center.x, 60);
    close(result.center.y, 970);
  });

  test("accounts for rotation when measuring the footprint", () => {
    const result = constrainStampBox(
      box({ center: { x: 20, y: 20 }, width: 100, height: 200, angle: 90 }),
      pageSize
    );
    // Turned 90deg the footprint is 200 x 100, so the centre needs 100/50.
    close(result.center.x, 100);
    close(result.center.y, 50);
  });

  test("pins an oversized footprint to the middle of that axis", () => {
    const result = constrainStampBox(
      box({ center: { x: 0, y: 0 }, width: 2000, height: 100 }),
      pageSize
    );
    close(result.center.x, 400);
    close(result.center.y, 50);
  });
});

describe("resizeStampBox", () => {
  test("dragging the se corner keeps the nw corner fixed and locks aspect", () => {
    const original = box();
    const result = resizeStampBox(original, "se", { x: 380, y: 390 });
    expect(result.width).toBeCloseTo(240);
    expect(result.height).toBeCloseTo(120);
    // nw corner unchanged: centre + left/top offsets
    close(result.center.x - result.width / 2, original.center.x - 60);
    close(result.center.y - result.height / 2, original.center.y - 30);
  });

  test("dragging the nw corner keeps the se corner fixed", () => {
    const original = box();
    const result = resizeStampBox(original, "nw", { x: 120, y: 250 });
    expect(result.width).toBeCloseTo(160);
    expect(result.height).toBeCloseTo(80);
    close(result.center.x + result.width / 2, original.center.x + 60);
    close(result.center.y + result.height / 2, original.center.y + 30);
  });

  test("the dominant axis wins when the drag is lopsided", () => {
    const result = resizeStampBox(box(), "se", { x: 260, y: 700 });
    // The huge vertical drag drives the scale; the 2:1 aspect is preserved.
    expect(result.height).toBeCloseTo(430);
    expect(result.width).toBeCloseTo(860);
  });

  test("never shrinks below the minimum display size", () => {
    const result = resizeStampBox(box(), "se", { x: -400, y: -400 });
    expect(result.width).toBeGreaterThanOrEqual(MIN_STAMP_DISPLAY_SIZE);
    expect(result.height).toBeGreaterThanOrEqual(MIN_STAMP_DISPLAY_SIZE);
  });

  test("respects explicit minimum and maximum sizes", () => {
    const tiny = resizeStampBox(box(), "se", { x: 180, y: 290 }, {
      minWidth: 40,
      minHeight: 20,
    });
    expect(tiny.width).toBeGreaterThanOrEqual(40);
    expect(tiny.height).toBeGreaterThanOrEqual(20);
    const capped = resizeStampBox(box(), "se", { x: 5000, y: 5000 }, {
      maxWidth: 300,
      maxHeight: 150,
    });
    expect(capped.width).toBeCloseTo(300);
    expect(capped.height).toBeCloseTo(150);
  });

  test("free resize allows each axis to move independently", () => {
    const result = resizeStampBox(
      box(),
      "se",
      { x: 380, y: 370 },
      { lockAspect: false }
    );
    expect(result.width).toBeCloseTo(240);
    expect(result.height).toBeCloseTo(100);
  });

  test("works in the box's rotated frame", () => {
    // A 90deg box: dragging its local east (screen down) widens it.
    const result = resizeStampBox(
      box({ angle: 90 }),
      "se",
      { x: 200, y: 420 }
    );
    expect(result.width).toBeGreaterThan(120);
    expect(result.width).toBeCloseTo(result.height * 2);
    expect(result.angle).toBe(90);
  });
});

describe("rotationFromPointer", () => {
  const center = { x: 100, y: 100 };
  test("reports 0 when the handle is straight up", () => {
    close(rotationFromPointer(center, { x: 100, y: 20 }), 0);
  });
  test("reports 90 when the handle is to the right", () => {
    close(rotationFromPointer(center, { x: 180, y: 100 }), 90);
  });
  test("reports 180 when the handle is straight down", () => {
    close(rotationFromPointer(center, { x: 100, y: 180 }), 180);
  });
  test("reports 270 when the handle is to the left", () => {
    close(rotationFromPointer(center, { x: 20, y: 100 }), 270);
  });
});
