/**
 * @jest-environment node
 *
 * Text-zone detection: display-space boxes from pdf.js text content, the
 * click -> line hit test used by the "Edit text" tool, and the conversion into
 * annotation-editor layer coordinates.
 */
const {
  boxContainsPoint,
  composeTransform,
  findTextLineAt,
  layerOffsetForBox,
  textBoxForItem,
  textBoxesForItems,
} = require("../src/text-detect.js");

const SCALE = 2;
const transform = [SCALE, 0, 0, SCALE, 0, 0];

const item = (str, x, y, width, fontSize = 10) => ({
  str,
  width,
  transform: [fontSize, 0, 0, fontSize, x, y],
});

describe("composeTransform", () => {
  test("matches pdf.js' affine composition order", () => {
    const translate = [1, 0, 0, 1, 10, 20];
    const scale = [2, 0, 0, 3, 0, 0];
    expect(composeTransform(translate, scale)).toEqual([2, 0, 0, 3, 10, 20]);
  });
});

describe("textBoxForItem", () => {
  test("maps a text item into display pixels", () => {
    const box = textBoxForItem(item("Hello", 10, 100, 30), transform, SCALE);
    expect(box).toEqual({
      text: "Hello",
      left: 20,
      top: 180, // baseline 200 - font height 20
      width: 60,
      height: 20,
      angle: 0,
    });
  });

  test("skips whitespace-only and empty items", () => {
    expect(textBoxForItem(item("   ", 0, 0, 10), transform, SCALE)).toBeNull();
    expect(textBoxForItem({ str: "", width: 10, transform: [1, 0, 0, 1, 0, 0] }, transform, SCALE)).toBeNull();
  });

  test("boxes every visible item and drops zero-width runs", () => {
    const boxes = textBoxesForItems(
      [item("One", 0, 100, 20), item("", 0, 80, 10), item("Two", 40, 100, 20)],
      transform,
      SCALE
    );
    expect(boxes.map((box) => box.text)).toEqual(["One", "Two"]);
  });

  test("reports the text angle for a rotated viewport", () => {
    // 90° clockwise viewport: PDF x becomes display y.
    const rotated = [0, SCALE, -SCALE, 0, 0, 0];
    const box = textBoxForItem(item("Sideways", 10, 100, 40), rotated, SCALE);
    expect(box.angle).toBe(90);
    expect(box.width).toBeGreaterThan(0);
    expect(box.height).toBeGreaterThan(0);
  });
});

describe("boxContainsPoint", () => {
  const box = { text: "x", left: 20, top: 180, width: 60, height: 20, angle: 0 };

  test("hits inside the box and near its edges", () => {
    expect(boxContainsPoint(box, { x: 50, y: 190 })).toBe(true);
    expect(boxContainsPoint(box, { x: 20, y: 190 })).toBe(true);
    expect(boxContainsPoint(box, { x: 80, y: 190 })).toBe(true);
  });

  test("misses outside the box", () => {
    expect(boxContainsPoint(box, { x: 5, y: 190 })).toBe(false);
    expect(boxContainsPoint(box, { x: 50, y: 100 })).toBe(false);
  });
});

describe("findTextLineAt", () => {
  const boxes = textBoxesForItems(
    [
      item("The quick", 10, 100, 45),
      item("brown fox", 60, 100, 45),
      item("Jumps high", 10, 80, 50),
    ],
    transform,
    SCALE
  );

  test("joins the items on the clicked line", () => {
    const line = findTextLineAt(boxes, { x: 30, y: 190 });
    expect(line.text).toBe("The quick brown fox");
    expect(line.boxes).toHaveLength(2);
    expect(line.rect.width).toBeCloseTo((60 + 45 - 10) * SCALE);
  });

  test("returns null when the click misses the text", () => {
    expect(findTextLineAt(boxes, { x: 30, y: 20 })).toBeNull();
    expect(findTextLineAt([], { x: 0, y: 0 })).toBeNull();
  });

  test("tolerates a click near the top or bottom edge of the line", () => {
    expect(findTextLineAt(boxes, { x: 30, y: 181 })).not.toBeNull();
    expect(findTextLineAt(boxes, { x: 30, y: 201 })).not.toBeNull();
  });

  test("picks the line the click actually landed on", () => {
    const line = findTextLineAt(boxes, { x: 30, y: 150 });
    expect(line.text).toBe("Jumps high");
  });

  test("groups vertical text by its x centre instead of its y centre", () => {
    const vertical = [
      { text: "A", left: 100, top: 40, width: 10, height: 20, angle: 90 },
      { text: "B", left: 100, top: 70, width: 10, height: 20, angle: 90 },
      { text: "C", left: 160, top: 40, width: 10, height: 20, angle: 90 },
    ];
    const line = findTextLineAt(vertical, { x: 105, y: 50 });
    expect(line.text).toBe("A B");
    expect(line.boxes).toHaveLength(2);
  });
});

describe("layerOffsetForBox", () => {
  test("maps a display box to the unrotated layer origin", () => {
    const view = { pageWidth: 600, pageHeight: 800, rotation: 0, scale: 2 };
    // Display (40, 160) -> page (20, 720) with y-up, then scaled: (40, 160).
    expect(layerOffsetForBox({ left: 40, top: 160 }, view)).toEqual({ x: 40, y: 160 });
  });

  test("accounts for a 90° viewport rotation", () => {
    const view = { pageWidth: 600, pageHeight: 800, rotation: 90, scale: 1 };
    // Display (10, 20): viewportToPagePoint -> { x: 20, y: 10 }.
    expect(layerOffsetForBox({ left: 10, top: 20 }, view)).toEqual({ x: 20, y: 790 });
  });
});
