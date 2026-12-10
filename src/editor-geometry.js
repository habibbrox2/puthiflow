/**
 * Editor geometry prototype (E0 spike — not yet wired into the renderer).
 *
 * Pure math for the future object editor: converts between unrotated PDF page
 * coordinates (points, origin bottom-left — the storage format for editable
 * objects) and pdf.js viewport coordinates (CSS pixels, origin top-left of the
 * page at the current scale/rotation — what pointer events produce).
 *
 * Conventions:
 *   - PagePoint  { x, y }                 PDF points, origin bottom-left.
 *   - ViewPoint  { x, y }                 CSS px, origin at page top-left.
 *   - PageRect   { x, y, width, height }  (x, y) is the BOTTOM-left corner in
 *                                         page space; width/height >= 0.
 *   - ViewRect   { x, y, width, height }  (x, y) is the TOP-left corner in
 *                                         viewport space; width/height >= 0.
 *   - View       { pageWidth, pageHeight, rotation, scale } — unrotated page
 *                                         size in points, rotation clockwise
 *                                         in {0, 90, 180, 270}, current scale.
 *
 * Round-trip correctness (page -> viewport -> page) is the contract the E1
 * editor will rely on at every zoom and rotation. When E1 wires this into
 * pdf.js, the view is derived from `page.getViewport({ scale, rotation })`;
 * the transforms here mirror pdf.js' axis conventions for those rotations.
 */

export const MIN_OBJECT_SIZE = 2; // points; below this a handle drag is noise

/** Normalizes any rotation to one of 0/90/180/270 (clockwise, pdf.js style). */
export function normalizeRotation(rotation) {
  const value = Math.round((Number(rotation) || 0) / 90) * 90;
  return ((value % 360) + 360) % 360;
}

function assertView(view) {
  if (!view || !(view.pageWidth > 0) || !(view.pageHeight > 0)) {
    throw new Error("A view needs positive pageWidth/pageHeight.");
  }
  if (!(view.scale > 0)) throw new Error("A view needs a positive scale.");
  return {
    pageWidth: view.pageWidth,
    pageHeight: view.pageHeight,
    rotation: normalizeRotation(view.rotation),
    scale: view.scale,
  };
}

/** Viewport (CSS px) size of the page at this view, as pdf.js would report. */
export function viewportSize(view) {
  const { pageWidth: w, pageHeight: h, rotation, scale } = assertView(view);
  return rotation % 180 === 0
    ? { width: w * scale, height: h * scale }
    : { width: h * scale, height: w * scale };
}

export function pageToViewportPoint(point, view) {
  const { pageWidth: w, pageHeight: h, rotation, scale: s } = assertView(view);
  switch (rotation) {
    case 90:
      return { x: point.y * s, y: point.x * s };
    case 180:
      return { x: (w - point.x) * s, y: point.y * s };
    case 270:
      return { x: (h - point.y) * s, y: (w - point.x) * s };
    default:
      return { x: point.x * s, y: (h - point.y) * s };
  }
}

export function viewportToPagePoint(point, view) {
  const { pageWidth: w, pageHeight: h, rotation, scale: s } = assertView(view);
  switch (rotation) {
    case 90:
      return { x: point.y / s, y: point.x / s };
    case 180:
      return { x: w - point.x / s, y: point.y / s };
    case 270:
      return { x: w - point.y / s, y: h - point.x / s };
    default:
      return { x: point.x / s, y: h - point.y / s };
  }
}

function cornersOfRect(rect) {
  return [
    { x: rect.x, y: rect.y },
    { x: rect.x + rect.width, y: rect.y },
    { x: rect.x, y: rect.y + rect.height },
    { x: rect.x + rect.width, y: rect.y + rect.height },
  ];
}

function boundingRect(points) {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return {
    x,
    y,
    width: Math.max(...xs) - x,
    height: Math.max(...ys) - y,
  };
}

/** Page-space rect -> viewport rect (axis-aligned bounding box of corners). */
export function pageRectToViewportRect(rect, view) {
  return boundingRect(cornersOfRect(rect).map((p) => pageToViewportPoint(p, view)));
}

/** Viewport rect -> page-space rect (axis-aligned bounding box of corners). */
export function viewportRectToPageRect(rect, view) {
  return boundingRect(cornersOfRect(rect).map((p) => viewportToPagePoint(p, view)));
}

/** Clamps a page rect inside the page: position and size both constrained. */
export function clampRectToPage(rect, page) {
  const width = Math.min(Math.max(rect.width, 0), page.width);
  const height = Math.min(Math.max(rect.height, 0), page.height);
  return {
    x: Math.min(Math.max(rect.x, 0), page.width - width),
    y: Math.min(Math.max(rect.y, 0), page.height - height),
    width,
    height,
  };
}

/**
 * Resizes a page rect by dragging one handle by (dx, dy) in PAGE points.
 * Handles: nw/ne/se/sw corners, n/s/e/w edges. Page space is y-up, so the
 * "n" handle moves the TOP edge (y + height) and "s" the bottom (y).
 * With lockAspect, corner drags scale proportionally (driven by the larger
 * axis delta) and edge drags scale the cross-axis around the fixed opposite
 * edge. The result is clamped to the page and to MIN_OBJECT_SIZE.
 */
export function resizeRect(rect, handle, delta, options = {}) {
  const lockAspect = Boolean(options.lockAspect);
  const page = options.page || null;
  let { x, y, width, height } = rect;
  const dx = Number(delta.x) || 0;
  const dy = Number(delta.y) || 0;

  const movesWest = handle.includes("w");
  const movesEast = handle.includes("e");
  const movesNorth = handle.includes("n");
  const movesSouth = handle.includes("s");
  const movesCorner = handle.length === 2;

  if (lockAspect && movesCorner && width > 0 && height > 0) {
    // Dominant-axis proportional resize about the fixed opposite corner.
    const scaleX = movesEast ? (width + dx) / width : (width - dx) / width;
    const scaleY = movesNorth ? (height + dy) / height : (height - dy) / height;
    const scale = Math.abs(scaleX - 1) >= Math.abs(scaleY - 1) ? scaleX : scaleY;
    const nextWidth = Math.max(MIN_OBJECT_SIZE, width * scale);
    const nextHeight = Math.max(MIN_OBJECT_SIZE, height * scale);
    if (movesWest) x = x + width - nextWidth;
    if (movesSouth) y = y + height - nextHeight;
    width = nextWidth;
    height = nextHeight;
  } else {
    if (movesEast) width += dx;
    if (movesWest) {
      x += dx;
      width -= dx;
    }
    if (movesNorth) height += dy;
    if (movesSouth) {
      y += dy;
      height -= dy;
    }
    if (lockAspect && !movesCorner && width > 0 && height > 0) {
      const ratio = width / height;
      if (movesEast || movesWest) {
        const nextHeight = Math.max(MIN_OBJECT_SIZE, width / ratio);
        if (movesNorth || movesSouth) {
          /* pure edge handle: cross-axis anchored at bottom */
        }
        y = rect.y;
        height = nextHeight;
      } else if (movesNorth || movesSouth) {
        const nextWidth = Math.max(MIN_OBJECT_SIZE, height * ratio);
        x = rect.x;
        width = nextWidth;
      }
    }
    if (width < MIN_OBJECT_SIZE) width = MIN_OBJECT_SIZE;
    if (height < MIN_OBJECT_SIZE) height = MIN_OBJECT_SIZE;
  }

  const resized = { x, y, width, height };
  return page ? clampRectToPage(resized, page) : resized;
}

/** Moves a rect by (dx, dy) in page points, clamped to the page if given. */
export function moveRect(rect, delta, page = null) {
  const moved = {
    x: rect.x + (Number(delta.x) || 0),
    y: rect.y + (Number(delta.y) || 0),
    width: rect.width,
    height: rect.height,
  };
  return page ? clampRectToPage(moved, page) : moved;
}

/** Rotates a point around a center by degrees (clockwise positive, y-up). */
export function rotatePointAroundCenter(point, center, degrees) {
  const radians = ((Number(degrees) || 0) * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const dx = point.x - center.x;
  const dy = point.y - center.y;
  return {
    x: center.x + dx * cos - dy * sin,
    y: center.y + dx * sin + dy * cos,
  };
}

export function rectCenter(rect) {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

/**
 * Keeps the centre of a rotated width x height box inside `page`.
 *
 * A stamp rotated by `rotation` degrees sweeps an axis-aligned box of
 * half-extents (|w/2·cos| + |h/2·sin|, |w/2·sin| + |h/2·cos|). When that box
 * fits, the centre is clamped so the whole stamp stays on the page; when it
 * cannot fit (a wide stamp turned 90° on a narrow page) the centre is pinned
 * to the middle of the available axis instead of producing a nonsense value.
 *
 * `center` is in page points with the y-up origin, `size` is the unrotated
 * stamp size, `rotation` is degrees counter-clockwise (pdf-lib convention).
 */
export function clampCenterForRotation(center, size, rotation, page) {
  const radians = ((Number(rotation) || 0) * Math.PI) / 180;
  const cos = Math.abs(Math.cos(radians));
  const sin = Math.abs(Math.sin(radians));
  const halfWidth = (size.width * cos + size.height * sin) / 2;
  const halfHeight = (size.width * sin + size.height * cos) / 2;

  const clampAxis = (value, half, limit) =>
    half * 2 <= limit
      ? Math.min(Math.max(value, half), limit - half)
      : limit / 2;

  return {
    x: clampAxis(center.x, halfWidth, page.width),
    y: clampAxis(center.y, halfHeight, page.height),
  };
}
