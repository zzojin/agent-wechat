import type { CSSProperties } from "react";
import type { ImageSize } from "./media-frame-state.ts";

/** The official Mac client's photo sizes, in CSS pixels. They don't change with the window. */
const SHORT_EDGE = 160;
const LONG_EDGE = 246;
const MAX_RATIO = 3;

/**
 * The size a photo is shown at in a chat, as the official Mac client shows it: the short
 * edge is 160, unless that makes the long edge pass 246, which then sets the scale. Small
 * photos are enlarged. A photo longer than 3:1 is shown at 3:1, cropped to its middle.
 */
export function chatPhotoSize({ width, height }: ImageSize): ImageSize {
  const ratio = Math.min(Math.max(width, height) / Math.min(width, height), MAX_RATIO);
  const long = Math.min(SHORT_EDGE * ratio, LONG_EDGE);
  const edges = [Math.round(long), Math.round(long / ratio)];
  return width >= height ? { width: edges[0], height: edges[1] } : { width: edges[1], height: edges[0] };
}

/** Inline style for a chat photo. It keeps its shape when a narrow bubble makes it smaller. */
export function chatPhotoStyle(natural: ImageSize): CSSProperties {
  const { width, height } = chatPhotoSize(natural);
  return { width, height: "auto", aspectRatio: `${width} / ${height}`, objectFit: "cover" };
}
