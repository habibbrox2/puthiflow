/**
 * Text-zone detection for the "Edit text" tool.
 *
 * pdf.js exposes positioned text as `getTextContent()` items whose `transform`
 * maps text space to page space. Multiplying that by the viewport transform
 * gives CSS-pixel boxes inside the page element — exactly what the read-only
 * detection overlay draws and what click hit-testing needs.
 *
 * The PDF itself cannot be rewritten by pdf.js, so callers treat these boxes as
 * a map of what is on the page; a replacement is added as editable text on top.
 */
import { viewportToPagePoint } from "./editor-geometry.js";

/** Applies pdf.js `Util.transform`'s matrix composition to two affine matrices. */
export function composeTransform(first, second) {
  return [
    first[0] * second[0] + first[2] * second[1],
    first[1] * second[0] + first[3] * second[1],
    first[0] * second[2] + first[2] * second[3],
    first[1] * second[2] + first[3] * second[3],
    first[0] * second[4] + first[2] * second[5] + first[4],
    first[1] * second[4] + first[3] * second[5] + first[5],
  ];
}

/** True when the item carries visible text. */
function hasText(item) {
  return Boolean(item && typeof item.str === "string" && item.str.trim());
}

function normalizeDegrees(value) {
  return ((Math.round(Number(value) || 0) % 360) + 360) % 360;
}

/**
 * Display-space box for one text item: `{ text, left, top, width, height, angle }`.
 *
 * `transform` is the page viewport transform and `scale` its scale factor. The
 * item is mapped through the viewport so rotated pages produce a correct
 * axis-aligned bounding box around the (possibly rotated) glyph run.
 */
export function textBoxForItem(item, transform, scale) {
  if (!hasText(item)) return null;
  const mapped = composeTransform(transform, item.transform || [1, 0, 0, 1, 0, 0]);
  const height = Math.hypot(mapped[2], mapped[3]);
  const fontSize = height || Math.hypot(mapped[0], mapped[1]) || 1;
  const right = { x: mapped[0] / fontSize, y: mapped[1] / fontSize };
  const up = { x: -mapped[2] / fontSize, y: -mapped[3] / fontSize };
  const width = (Number(item.width) || 0) * (Number(scale) || 1);
  const start = { x: mapped[4], y: mapped[5] };

  const corners = [
    start,
    { x: start.x + right.x * width, y: start.y + right.y * width },
    { x: start.x + up.x * height, y: start.y + up.y * height },
    {
      x: start.x + right.x * width + up.x * height,
      y: start.y + right.y * width + up.y * height,
    },
  ];
  const xs = corners.map((point) => point.x);
  const ys = corners.map((point) => point.y);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  return {
    text: item.str,
    left,
    top,
    width: Math.max(...xs) - left,
    height: Math.max(...ys) - top,
    angle: normalizeDegrees((Math.atan2(mapped[1], mapped[0]) * 180) / Math.PI),
  };
}

/** Converts a text-content item list into display-space boxes. */
export function textBoxesForItems(items, transform, scale) {
  return (items || [])
    .map((item) => textBoxForItem(item, transform, scale))
    .filter((box) => box && box.width > 0.5 && box.height > 0.5);
}

/** Same baseline tolerance pdf.js uses to decide two items share a line. */
const LINE_TOLERANCE = 0.6;

function isVertical(box) {
  const radians = ((Number(box.angle) || 0) * Math.PI) / 180;
  return Math.abs(Math.sin(radians)) > Math.abs(Math.cos(radians));
}

function sameLine(a, b) {
  if (isVertical(a) !== isVertical(b)) return false;
  if (isVertical(a)) {
    const aCenter = a.left + a.width / 2;
    const bCenter = b.left + b.width / 2;
    return Math.abs(aCenter - bCenter) <= Math.max(a.width, b.width) * LINE_TOLERANCE;
  }
  const aCenter = a.top + a.height / 2;
  const bCenter = b.top + b.height / 2;
  return Math.abs(aCenter - bCenter) <= Math.max(a.height, b.height) * LINE_TOLERANCE;
}

/** True when `point` lands inside (or just next to) the box. */
export function boxContainsPoint(box, point, tolerance = 2) {
  return (
    point.x >= box.left - tolerance &&
    point.x <= box.left + box.width + tolerance &&
    point.y >= box.top - box.height * 0.25 &&
    point.y <= box.top + box.height * 1.25
  );
}

/**
 * Finds the text line under `point` and returns it as one joined string plus
 * the boxes that make it up. Returns null when the click misses all text.
 */
export function findTextLineAt(boxes, point) {
  if (!Array.isArray(boxes) || !boxes.length) return null;
  const hit = boxes.find((box) => boxContainsPoint(box, point));
  if (!hit) return null;

  const vertical = isVertical(hit);
  const line = boxes
    .filter((box) => sameLine(box, hit))
    .sort((a, b) => (vertical ? a.top - b.top : a.left - b.left));
  const left = Math.min(...line.map((box) => box.left));
  const right = Math.max(...line.map((box) => box.left + box.width));
  const top = Math.min(...line.map((box) => box.top));
  const bottom = Math.max(...line.map((box) => box.top + box.height));

  return {
    hit,
    boxes: line,
    text: line
      .map((box) => box.text)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim(),
    rect: { left, top, width: right - left, height: bottom - top },
  };
}

/**
 * Converts a display-space box's top-left corner into the unrotated,
 * top-left-origin pixel offset that pdf.js' annotation editor layer expects.
 *
 * `view` is `{ pageWidth, pageHeight, rotation, scale }` — the same shape used
 * by `editor-geometry.js`.
 */
export function layerOffsetForBox(box, view) {
  const point = viewportToPagePoint({ x: box.left, y: box.top }, view);
  return {
    x: point.x * view.scale,
    y: (view.pageHeight - point.y) * view.scale,
  };
}
