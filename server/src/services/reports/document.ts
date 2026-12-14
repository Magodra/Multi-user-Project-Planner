/**
 * A report as content, independent of the output format: parts, each starting
 * on a new page in the PDF, with sections of notes, numbers, tables, figures,
 * text and pictures. `html.ts` and `pdf.ts` render it; lists also carry their
 * CSV rows.
 */
import {
  type CellName,
  type HeaderCells,
  type HeadingLevel,
  PAGE_SIZES,
  type PageOrientation,
  type PageSize,
} from "@planning/shared";

export interface TableColumn {
  title: string;
  align?: "right";
}

export interface TableCell {
  text: string;
  /** Levels of indentation (hierarchies). */
  indent?: number;
  bold?: boolean;
  tone?: "late" | "early";
}

/** One labelled value in a record; lines in `text` are kept. */
export interface RecordField {
  label: string;
  text: string;
  /** Grey, e.g. for "None". */
  muted?: boolean;
  bold?: boolean;
}

export type Block =
  | { type: "note"; text: string }
  /**
   * A table about one thing: rows of labelled fields, the fields of a row
   * sharing its width. The first row is shaded, like a table's header. Kept on
   * one page when it fits.
   */
  | { type: "record"; rows: RecordField[][] }
  | { type: "stats"; items: { label: string; value: number }[] }
  | { type: "table"; columns: TableColumn[]; rows: TableCell[][] }
  | { type: "figure"; drawing: Drawing; /** Below it. */ caption?: string }
  | { type: "text"; text: string }
  | Picture
  /** The headings of the report down to a level. */
  | { type: "index"; levels: HeadingLevel };

export interface Picture extends JpegImage {
  type: "picture";
  /** Percent of the width between the margins. */
  percent: number;
  align: CellName;
  /** Text alternative. */
  alt: string;
  /** Below the picture, aligned like it; "" for none. */
  caption: string;
}

export interface Section {
  /** Heading; "" for none. */
  title: string;
  level: HeadingLevel;
  blocks: Block[];
  /** Header and rows; only for lists. */
  csv?: (string | number)[][];
}

/** The size of a page in points. */
export interface PageFormat {
  width: number;
  height: number;
  /** E.g. "A4 landscape". */
  name: string;
}

export function pageFormat(size: PageSize, orientation: PageOrientation): PageFormat {
  const [short, long] = PAGE_SIZES[size];
  const [width, height] = orientation === "portrait" ? [short, long] : [long, short];
  return { width, height, name: `${size} ${orientation}` };
}

/** Pages are A4 landscape unless an element says otherwise. */
export const DEFAULT_FORMAT = "A4 landscape";

export interface PageAreas {
  header: HeaderCells;
  footer: HeaderCells;
}

/** The sections between two page breaks. */
export interface Part {
  format: PageFormat;
  /** Page header and footer, also those set in an earlier part. */
  areas: PageAreas | null;
  /** Are they set in this part? */
  setsAreas: boolean;
  sections: Section[];
}

export interface ReportDocument {
  title: string;
  /** At least one. */
  parts: Part[];
  /** Values of the variables in page headers and footers, except those of the page. */
  variables: Record<string, string>;
  /** The number of the first page: 2 when the front page is not in the report. */
  firstPage: number;
}

export interface ReportHeading {
  id: string;
  title: string;
  level: HeadingLevel;
}

const isIndex = (s: Section) => s.blocks.some((b) => b.type === "index");

/** The report's headings by section, with the ids links point to. An index does not list itself. */
export function headingsOf(doc: ReportDocument): Map<Section, ReportHeading> {
  const sections = doc.parts.flatMap((p) => p.sections).filter((s) => s.title && !isIndex(s));
  return new Map(
    sections.map((s, i) => [s, { id: `heading-${i + 1}`, title: s.title, level: s.level }]),
  );
}

/** What an index shows: the headings down to a level, indented from the highest one in it. */
export function indexEntries(
  headings: Map<Section, ReportHeading>,
  levels: HeadingLevel,
): (ReportHeading & { indent: number })[] {
  const shown = [...headings.values()].filter((h) => h.level <= levels);
  const top = Math.min(...shown.map((h) => h.level));
  return shown.map((h) => ({ ...h, indent: h.level - top }));
}

export interface JpegImage {
  /** The file. */
  data: Buffer;
  width: number;
  height: number;
  /** Colour components: 1 = grey, 3 = colour. */
  components: 1 | 3;
}

/** A JPEG data URL's file and size, or null if it cannot be shown (damaged, or CMYK). */
export function readJpeg(dataUrl: string): JpegImage | null {
  const data = Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");
  if (data.length < 4 || data.readUInt16BE(0) !== 0xffd8) return null;
  // Segments: FF, marker, length (with its own two bytes), content.
  for (let at = 2; at + 9 < data.length && data[at] === 0xff;) {
    const marker = data[at + 1]!;
    // The frame header; C4, C8 and CC are other segments in the same range.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      const height = data.readUInt16BE(at + 5);
      const width = data.readUInt16BE(at + 7);
      const components = data[at + 9];
      return width > 0 && height > 0 && (components === 1 || components === 3)
        ? { data, width, height, components }
        : null;
    }
    at += marker === 0xff ? 1 : 2 + data.readUInt16BE(at + 2);
  }
  return null;
}

/**
 * A figure in points, origin at the top left. Drawn as SVG in HTML and as
 * vector graphics in PDF.
 */
export interface Drawing {
  width: number;
  height: number;
  /** Text alternative. */
  label: string;
  /** Height of the top part repeated on every page the figure spans. */
  header: number;
  /** Where the figure may be split over pages (y, ascending). */
  breaks: number[];
  /** Rather made somewhat smaller than split: a graph is hard to follow over pages. */
  shrink?: boolean;
  shapes: Shape[];
}

export type Shape =
  | {
      type: "rect";
      x: number;
      y: number;
      w: number;
      h: number;
      fill: string;
      /** Of rounded corners. */
      radius?: number;
    }
  | {
      type: "line";
      points: [number, number][];
      stroke: string;
      width: number;
      dashed?: boolean;
      /** Dots instead of dashes. */
      dotted?: boolean;
    }
  | {
      /** A JPEG picture, e.g. a profile picture; `round`: cut to the circle in its square. */
      type: "image";
      x: number;
      y: number;
      w: number;
      h: number;
      /** The data URL (HTML) and the file (PDF). */
      href: string;
      image: JpegImage;
      round?: boolean;
    }
  | { type: "polygon"; points: [number, number][]; fill: string }
  | {
      type: "text";
      x: number;
      /** Baseline. */
      y: number;
      text: string;
      size: number;
      fill: string;
      anchor?: "end";
      bold?: boolean;
    };

/** Between the edge of a page and its content, in points. */
export const MARGIN = 36;

/** Figures are as wide as the content of the page; on small pages they are scaled down. */
export const figureWidth = (format: PageFormat): number => Math.max(480, format.width - 2 * MARGIN);

export const COLORS = {
  text: "#1d2330",
  muted: "#5b6475",
  border: "#d5d9e0",
  grid: "#e6e9ee",
  band: "#f6f7f9",
  primary: "#2f6fde",
  primaryTint: "#eaf1fc",
  /** Some of what a metric graph counts (completed, held). */
  part: "#16a34a",
  pending: "#b54708",
  /** The bars and links of the Gantt panel. */
  gantt: {
    task: "#537cfa",
    activity: "#20b56d",
    milestone: "#d071ef",
    reference: "#98a2b3",
    link: "#a1a4a6",
    nonWorking: "#eff1f5",
  },
  late: "#b42318",
  early: "#067647",
  /** Compared baselines, as in the Gantt's overlay. */
  slots: ["#7c3aed", "#0891b2", "#c2410c"],
} as const;

// Helvetica's character widths (1/1000 em) for codes 32–126, regular and bold.
const REGULAR = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556,
  556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667,
  611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667,
  667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500,
  222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];
const BOLD = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556,
  556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667,
  611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667,
  667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556,
  278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584,
];
const WIDE = new Set(["Æ", "æ", "Œ", "œ", "—", "…", "™"]);

/** The width of a text in Helvetica, in points. */
export function textWidth(text: string, size: number, bold = false): number {
  const widths = bold ? BOLD : REGULAR;
  let sum = 0;
  for (const ch of text) {
    // Accented letters are as wide as their base letter.
    const code = ch.normalize("NFD").charCodeAt(0);
    sum += WIDE.has(ch) ? 1000 : (widths[code - 32] ?? 611);
  }
  return (sum * size) / 1000;
}

/** The text, cut with "…" to fit a width; "" if nothing sensible fits. */
export function fitText(text: string, size: number, width: number, bold = false): string {
  if (textWidth(text, size, bold) <= width) return text;
  const chars = [...text];
  while (chars.length > 0 && textWidth(`${chars.join("")}…`, size, bold) > width) chars.pop();
  return chars.length > 1 ? `${chars.join("").trimEnd()}…` : "";
}

/** The text in lines no wider than `width`, broken between words, or inside too long ones. */
export function wrapText(text: string, size: number, width: number, bold = false): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    let line = "";
    for (const word of paragraph.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (textWidth(next, size, bold) <= width) {
        line = next;
        continue;
      }
      if (line) lines.push(line);
      line = "";
      for (const ch of word) {
        if (line && textWidth(line + ch, size, bold) > width) {
          lines.push(line);
          line = "";
        }
        line += ch;
      }
    }
    lines.push(line);
  }
  return lines;
}
