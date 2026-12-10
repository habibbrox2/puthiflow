/**
 * Image-stamp overlay geometry.
 *
 * The editable stamp lives in DISPLAY space: CSS pixels inside the `.page`
 * element, origin top-left, y pointing down. Storage — what `addImageStamp`
 * expects — lives in UNROTATED PAGE space: fractions of the page in PDF points,
 * with yRatio measured from the top of the page (screen order).
 *
 * The bridge is the view: the page's unrotated size in points, the rotation the
 * viewer applies when painting the page (clockwise, 0/90/180/270) and the
 * current scale. A stamp rotated `S` degrees counter-clockwise in PDF space is
 * painted `displayRotation - S` degrees clockwise in CSS, which is the angle
 * this module reports as `box.angle`.
 *
 * All functions are pure so the interaction maths can be tested without a DOM.
 */
import {
  clampCenterForRotation,
  normalizeRotation,
  pageToViewportPoint,
  viewportToPagePoint,
} from "./editor-geometry.js";

/** Smallest drag-produced size, in CSS pixels. */
export const MIN_STAMP_DISPLAY_SIZE = 8;

/** Normalizes any angle to [0, 360). */
export function normalizeAngle(angle) {
  const value = Number(angle);
  if (!Number.isFinite(value)) return 0;
  return ((value % 360) + 360) % 360;
}

/** Rounds an angle to the nearest `step` degrees, then normalizes it. */
export function snapRotation(angle, step = 5) {
  const size = Number(step) > 0 ? Number(step) : 1;
  return normalizeAngle(Math.round((Number(angle) || 0) / size) * size);
}

function assertPage(page) {
  if (!page || !(page.pageWidth > 0) || !(page.pageHeight > 0)) {
    throw new Error("A stamp needs positive pageWidth/pageHeight.");
  }
  if (!(page.scale > 0)) throw new Error("A stamp needs a positive scale.");
  return page;
}

/** Half-extents of a rotated width x height box, axis-aligned in display space. */
export function rotatedHalfExtents(box) {
  const radians = ((Number(box.angle) || 0) * Math.PI) / 180;
  const cos = Math.abs(Math.cos(radians));
  const sin = Math.abs(Math.sin(radians));
  return {
    x: (box.width * cos + box.height * sin) / 2,
    y: (box.width * sin + box.height * cos) / 2,
  };
}

/**
 * Builds the display-space box for a stamp stored as page fractions.
 *
 * Returns `{ center, width, height, angle }` where center/width/height are CSS
 * pixels and angle is the CSS clockwise rotation.
 */
export function stampBoxFromRatios(stamp, page) {
  const view = {
    pageWidth: page.pageWidth,
    pageHeight: page.pageHeight,
    rotation: page.displayRotation || 0,
    scale: page.scale,
  };
  assertPage(view);
  const widthRatio = clampNumber(stamp.widthRatio, 0, 1);
  const heightRatio = clampNumber(stamp.heightRatio, 0, 1);
  const xRatio = clampNumber(stamp.xRatio, 0, 1);
  const yRatio = clampNumber(stamp.yRatio, 0, 1);
  const rotation = Number(stamp.rotation) || 0;

  const width = widthRatio * view.pageWidth * view.scale;
  const height = heightRatio * view.pageHeight * view.scale;
  const center = pageToViewportPoint(
    {
      x: xRatio * view.pageWidth,
      // Page space is y-up; yRatio is measured from the top of the page.
      y: (1 - yRatio) * view.pageHeight,
    },
    view
  );

  return {
    center,
    width,
    height,
    angle: normalizeAngle(normalizeRotation(view.rotation) - rotation),
  };
}

/**
 * Converts a display-space box back to the storage convention.
 * `rotation` is degrees counter-clockwise in PDF space.
 */
export function stampRatiosFromBox(box, page) {
  const view = {
    pageWidth: page.pageWidth,
    pageHeight: page.pageHeight,
    rotation: page.displayRotation || 0,
    scale: page.scale,
  };
  assertPage(view);
  const point = viewportToPagePoint(box.center, view);
  return {
    widthRatio: clampNumber(box.width / (view.pageWidth * view.scale), 0, 1),
    heightRatio: clampNumber(box.height / (view.pageHeight * view.scale), 0, 1),
    xRatio: clampNumber(point.x / view.pageWidth, 0, 1),
    yRatio: clampNumber(1 - point.y / view.pageHeight, 0, 1),
    rotation: normalizeAngle(normalizeRotation(view.rotation) - box.angle),
  };
}

function clampNumber(value, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return min;
  return Math.min(Math.max(number, min), max);
}

/**
 * Keeps a rotated box's centre inside the display page. Sizes are preserved:
 * the committed PDF operation clamps the centre the same way, so what the user
 * sees while dragging matches what gets written.
 */
export function constrainStampBox(box, page) {
  const center = clampCenterForRotation(
    box.center,
    { width: box.width, height: box.height },
    box.angle,
    { width: page.width, height: page.height }
  );
  return { ...box, center };
}

/** Moves a box by a display-space delta. */
export function moveStampBox(box, delta) {
  return {
    ...box,
    center: {
      x: box.center.x + (Number(delta.x) || 0),
      y: box.center.y + (Number(delta.y) || 0),
    },
  };
}

function localAxes(angle) {
  const radians = ((Number(angle) || 0) * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return {
    u: { x: cos, y: sin }, // local +x, "east"
    v: { x: -sin, y: cos }, // local +y, "south"
  };
}

/**
 * Resizes a box by dragging one corner handle (nw/ne/se/sw) to `pointer`.
 *
 * With `lockAspect` (the default) the stamp keeps its proportions; the
 * dominant axis of the drag wins. The corner opposite the dragged one stays
 * put. Sizes are clamped to [minWidth, maxWidth] / [minHeight, maxHeight]
 * when provided.
 */
export function resizeStampBox(box, handle, pointer, options = {}) {
  const { u, v } = localAxes(box.angle);
  const movesEast = String(handle).includes("e");
  const movesSouth = String(handle).includes("s");
  const sx = movesEast ? 1 : -1;
  const sy = movesSouth ? 1 : -1;

  // The fixed opposite corner, in the box's local frame.
  const fixed = { x: (-sx * box.width) / 2, y: (-sy * box.height) / 2 };
  const relative = {
    x: pointer.x - box.center.x,
    y: pointer.y - box.center.y,
  };
  const local = {
    x: relative.x * u.x + relative.y * u.y,
    y: relative.x * v.x + relative.y * v.y,
  };

  let width = sx * (local.x - fixed.x);
  let height = sy * (local.y - fixed.y);
  const minWidth = options.minWidth || MIN_STAMP_DISPLAY_SIZE;
  const minHeight = options.minHeight || MIN_STAMP_DISPLAY_SIZE;

  if (options.lockAspect !== false && box.width > 0 && box.height > 0) {
    const scaleX = width / box.width;
    const scaleY = height / box.height;
    const scale =
      Math.abs(scaleX - 1) >= Math.abs(scaleY - 1) ? scaleX : scaleY;
    const ratio = box.width / box.height;
    width = box.width * scale;
    height = box.height * scale;
    if (width < minWidth) {
      width = minWidth;
      height = width / ratio;
    }
    if (height < minHeight) {
      height = minHeight;
      width = height * ratio;
    }
  } else {
    width = Math.max(width, minWidth);
    height = Math.max(height, minHeight);
  }

  if (options.maxWidth > 0 && options.maxHeight > 0) {
    const limit = Math.min(options.maxWidth / width, options.maxHeight / height, 1);
    width *= limit;
    height *= limit;
  }

  // Re-centre so the opposite corner does not move.
  const centerLocal = {
    x: fixed.x + (sx * width) / 2,
    y: fixed.y + (sy * height) / 2,
  };
  return {
    center: {
      x: box.center.x + centerLocal.x * u.x + centerLocal.y * v.x,
      y: box.center.y + centerLocal.x * u.y + centerLocal.y * v.y,
    },
    width,
    height,
    angle: box.angle,
  };
}

/**
 * CSS clockwise angle of the box's rotation handle when it is dragged to
 * `pointer`. The handle sits above the box's top edge, so straight up is 0°.
 */
export function rotationFromPointer(center, pointer) {
  const dx = pointer.x - center.x;
  const dy = pointer.y - center.y;
  return normalizeAngle((Math.atan2(dy, dx) * 180) / Math.PI + 90);
}
