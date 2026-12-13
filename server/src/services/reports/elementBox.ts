/** The box of a WBS element in the figures of a WBS and an activity network, as in their panels. */
import { COLORS, type Shape, fitText, wrapText } from "./document.js";

export interface BoxNode {
  id: string;
  code: string;
  title: string;
  /** A summary element, not a work package. */
  summary: boolean;
}

export const BOX_HEIGHT = 38;
const SIZE = 8;
const LINE = 9.5;

/** `root`: the WBS itself, in a full colour. */
export function elementBox(n: BoxNode, x: number, y: number, w: number, root = false): Shape[] {
  const fill = root ? COLORS.primary : n.summary ? COLORS.primaryTint : "#ffffff";
  const lines = wrapText(n.title, SIZE, w - 10, n.summary);
  // What does not fit on two lines is cut at the end of the second.
  const shown =
    lines.length > 2
      ? [lines[0]!, fitText(lines.slice(1).join(" "), SIZE, w - 10, n.summary)]
      : lines;
  return [
    {
      type: "rect",
      x,
      y,
      w,
      h: BOX_HEIGHT,
      radius: 3,
      fill: n.summary ? COLORS.primary : COLORS.muted,
    },
    {
      type: "rect",
      x: x + 0.8,
      y: y + 0.8,
      w: w - 1.6,
      h: BOX_HEIGHT - 1.6,
      radius: 2.4,
      fill,
    },
    {
      type: "text",
      x: x + 5,
      y: y + 10,
      text: n.code,
      size: 7,
      fill: root ? "#ffffff" : COLORS.muted,
    },
    ...shown.map((text, i): Shape => ({
      type: "text",
      x: x + 5,
      y: y + 20.5 + i * LINE,
      text,
      size: SIZE,
      fill: root ? "#ffffff" : COLORS.text,
      ...(n.summary ? { bold: true } : {}),
    })),
  ];
}
