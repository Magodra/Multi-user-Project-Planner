/**
 * Minimal, deterministic PDF writer for reports (no dependencies, no
 * timestamps in the output): text in Helvetica, tables, vector figures and
 * JPEG pictures, with page headers and footers and links from the index. The built-in PDF fonts cover Western European letters;
 * other characters are written as their base letter or '?'.
 */
import {
  type CellName,
  type HeaderCells,
  type HeadingLevel,
  fillVariables,
  joinCells,
} from "@planning/shared";
import {
  type Block,
  COLORS,
  type Drawing,
  MARGIN,
  type PageAreas,
  type JpegImage,
  type PageFormat,
  type Picture,
  type RecordField,
  type ReportDocument,
  type Section,
  type Shape,
  type TableCell,
  type TableColumn,
  fitText,
  headingsOf,
  indexEntries,
  textWidth,
  wrapText,
} from "./document.js";

const TABLE_SIZE = 8;
const ROW_LINE = 10;
const CELL_PAD = 4;
const INDENT = 9;

/** Page headers and footers. */
const AREA_SIZE = 8;
const AREA_LINE = 10;
const MAX_AREA_LINES = 6;
/** From the edge of the page to the outermost line of a header or footer. */
const AREA_EDGE = 18;

const HEADING_SIZES: Record<HeadingLevel, number> = { 1: 17, 2: 12, 3: 10 };

/** Characters of the PDF encoding (WinAnsi) outside Latin-1. */
const WIN_ANSI: Record<string, number> = {
  "€": 0x80,
  "…": 0x85,
  Š: 0x8a,
  Œ: 0x8c,
  Ž: 0x8e,
  "‘": 0x91,
  "’": 0x92,
  "“": 0x93,
  "”": 0x94,
  "•": 0x95,
  "–": 0x96,
  "—": 0x97,
  "™": 0x99,
  š: 0x9a,
  œ: 0x9c,
  ž: 0x9e,
  Ÿ: 0x9f,
};

function encodeChar(ch: string): string {
  const special = WIN_ANSI[ch];
  if (special) return String.fromCharCode(special);
  const code = ch.codePointAt(0)!;
  if ((code >= 0x20 && code < 0x7f) || (code >= 0xa0 && code <= 0xff)) return ch;
  const base = ch.normalize("NFD").charCodeAt(0);
  return base >= 0x20 && base < 0x7f ? String.fromCharCode(base) : "?";
}

function pdfString(text: string): string {
  const encoded = [...text.normalize("NFC")].map(encodeChar).join("");
  return `(${encoded.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)")})`;
}

const n = (v: number) => String(Number(v.toFixed(2)));
const rgb = (hex: string) =>
  [1, 3, 5].map((i) => n(parseInt(hex.slice(i, i + 2), 16) / 255)).join(" ");

interface Page {
  format: PageFormat;
  areas: PageAreas | null;
  ops: string[];
  /** Clickable areas (from the top of the page), each to a heading. */
  links: { x: number; y: number; w: number; h: number; heading: string }[];
}

/** The pages, written from the top down: `y` is the distance from the top of the page. */
class Pages {
  readonly pages: Page[] = [];
  /** Each file once, also when it is drawn more often (profile pictures). */
  readonly pictures: JpegImage[] = [];
  y = MARGIN;
  /** Where the content of the page starts and ends; headers and footers of several lines move it. */
  top = MARGIN;
  bottom = 0;

  private get page(): Page {
    return this.pages.at(-1)!;
  }

  /** Width between the margins. */
  get width(): number {
    return this.page.format.width - 2 * MARGIN;
  }

  /** Height of the content of a whole page. */
  get body(): number {
    return this.bottom - this.top;
  }

  private op(...ops: string[]): void {
    this.page.ops.push(...ops);
  }

  /** The first page of a part of the report. `linesOf`: the height of a header or footer. */
  start(format: PageFormat, areas: PageAreas | null, linesOf: (c: HeaderCells) => number): void {
    this.pages.push({ format, areas, ops: [], links: [] });
    const space = (cells: HeaderCells | undefined) =>
      MARGIN + Math.max(0, (cells ? linesOf(cells) : 0) - 1) * AREA_LINE;
    this.top = space(areas?.header);
    this.bottom = format.height - space(areas?.footer);
    this.y = this.top;
  }

  newPage(): void {
    const { format, areas } = this.page;
    this.pages.push({ format, areas, ops: [], links: [] });
    this.y = this.top;
  }

  /** Start a new page unless this much fits (and the page has content). */
  need(height: number): boolean {
    if (this.y + height <= this.bottom || this.y === this.top) return false;
    this.newPage();
    return true;
  }

  text(x: number, y: number, text: string, size: number, fill: string, bold = false): void {
    if (text)
      this.op(
        `${rgb(fill)} rg BT /${bold ? "F2" : "F1"} ${n(size)} Tf ${n(x)} ${n(this.page.format.height - y)} Td ${pdfString(text)} Tj ET`,
      );
  }

  rect(x: number, y: number, w: number, h: number, fill: string, radius = 0): void {
    this.op(`${rgb(fill)} rg ${this.roundedPath(x, y, w, h, radius)} f`);
  }

  /** A rectangle's outline, with rounded corners (a circle when `radius` is half a square's side). */
  private roundedPath(x: number, y: number, w: number, h: number, radius: number): string {
    const r = Math.min(radius, w / 2, h / 2);
    if (r <= 0) return `${n(x)} ${n(this.page.format.height - y - h)} ${n(w)} ${n(h)} re`;
    // Corners as Bézier curves; 0.552 makes them quarter circles.
    const c = r * 0.448;
    const top = this.page.format.height - y;
    const right = x + w;
    const bottom = top - h;
    const at = (...v: number[]) => v.map(n).join(" ");
    return [
      `${at(x + r, top)} m ${at(right - r, top)} l`,
      `${at(right - c, top, right, top - c, right, top - r)} c ${at(right, bottom + r)} l`,
      `${at(right, bottom + c, right - c, bottom, right - r, bottom)} c ${at(x + r, bottom)} l`,
      `${at(x + c, bottom, x, bottom + c, x, bottom + r)} c ${at(x, top - r)} l`,
      `${at(x, top - c, x + c, top, x + r, top)} c h`,
    ].join("\n");
  }

  private path(points: [number, number][]): string {
    return points
      .map(([x, y], i) => `${n(x)} ${n(this.page.format.height - y)} ${i === 0 ? "m" : "l"}`)
      .join(" ");
  }

  line(
    points: [number, number][],
    stroke: string,
    width: number,
    dashed = false,
    dotted = false,
  ): void {
    const line = `${rgb(stroke)} RG ${n(width)} w 1 j ${this.path(points)} S`;
    // Dots: dashes of (almost) no length with round ends.
    if (dotted) this.op(`[0.1 2.2] 0 d 1 J ${line} [] 0 d 0 J`);
    else this.op(dashed ? `[3 2] 0 d ${line} [] 0 d` : line);
  }

  polygon(points: [number, number][], fill: string): void {
    this.op(`${rgb(fill)} rg ${this.path(points)} h f`);
  }

  /** `round`: cut to the circle in its square. */
  picture(image: JpegImage, x: number, y: number, w: number, h: number, round = false): void {
    const known = this.pictures.findIndex((p) => p.data === image.data);
    const number = known >= 0 ? known + 1 : this.pictures.push(image);
    const clip = round ? `${this.roundedPath(x, y, w, h, w / 2)} W n ` : "";
    this.op(
      `q ${clip}${n(w)} 0 0 ${n(h)} ${n(x)} ${n(this.page.format.height - y - h)} cm /Im${number} Do Q`,
    );
  }

  link(x: number, y: number, w: number, h: number, heading: string): void {
    this.page.links.push({ x, y, w, h, heading });
  }

  /** Draw only inside a band of the page, between the margins. */
  clipped(y: number, height: number, draw: () => void): void {
    const { format } = this.page;
    this.op(`q ${MARGIN} ${n(format.height - y - height)} ${n(this.width)} ${n(height)} re W n`);
    draw();
    this.op("Q");
  }
}

/** Top and bottom of a shape, to skip what is not on a page. */
function extent(s: Shape): [number, number] {
  if (s.type === "rect" || s.type === "image") return [s.y, s.y + s.h];
  if (s.type === "text") return [s.y - s.size, s.y + s.size / 3];
  const ys = s.points.map(([, y]) => y);
  return [Math.min(...ys), Math.max(...ys)];
}

/** Wide figures are scaled down to the page. */
const scaleOf = (p: Pages, d: Drawing) => Math.min(1, p.width / d.width);

/** Draw the part of a figure from `from` to `to`, with its top at `y` on the page. */
function drawPart(p: Pages, d: Drawing, scale: number, from: number, to: number, y: number): void {
  const atX = (v: number) => MARGIN + v * scale;
  const atY = (v: number) => y + (v - from) * scale;
  const move = (points: [number, number][]) =>
    points.map(([px, py]): [number, number] => [atX(px), atY(py)]);
  p.clipped(y, (to - from) * scale, () => {
    for (const s of d.shapes) {
      const [top, bottom] = extent(s);
      if (bottom < from || top > to) continue;
      if (s.type === "rect")
        p.rect(atX(s.x), atY(s.y), s.w * scale, s.h * scale, s.fill, (s.radius ?? 0) * scale);
      else if (s.type === "line")
        p.line(move(s.points), s.stroke, s.width * scale, s.dashed, s.dotted);
      else if (s.type === "image")
        p.picture(s.image, atX(s.x), atY(s.y), s.w * scale, s.h * scale, s.round);
      else if (s.type === "polygon") p.polygon(move(s.points), s.fill);
      else {
        const x = s.anchor ? s.x - textWidth(s.text, s.size, s.bold) : s.x;
        p.text(atX(x), atY(s.y), s.text, s.size * scale, s.fill, s.bold);
      }
    }
  });
}

const CAPTION_LINE = 12;

/** A caption in lines, at most a few, and the height it takes below its picture or figure. */
function captionOf(p: Pages, text: string | undefined): { lines: string[]; height: number } {
  const lines = text ? wrapText(text, 9, p.width).slice(0, 12) : [];
  return { lines, height: lines.length > 0 ? lines.length * CAPTION_LINE + 4 : 0 };
}

type Figure = Extract<Block, { type: "figure" }>;

/** The height of a section's heading and what comes before its figure. */
function leadHeight(p: Pages, section: Section): number {
  const size = HEADING_SIZES[section.level];
  const heading = section.title
    ? wrapText(section.title, size, p.width, true).length * (size + 3) + 5
    : 0;
  const before = section.blocks.slice(
    0,
    section.blocks.findIndex((b) => b.type === "figure"),
  );
  return before.reduce(
    (sum, b) => sum + (b.type === "note" ? wrapText(b.text, 9, p.width).length * 12 + 4 : 0),
    heading,
  );
}

/**
 * How a figure is drawn. `whole`: its height with the caption if it goes on
 * one page together with its heading; null when it is split.
 */
function figureSize(p: Pages, section: Section, { drawing: d, caption: text }: Figure) {
  const caption = captionOf(p, text);
  // Also below the report's name on the first page.
  const room = p.body - leadHeight(p, section) - 40 - caption.height;
  const fitting = scaleOf(p, d);
  const scale =
    d.shrink && d.height * fitting <= room / 0.7 ? Math.min(fitting, room / d.height) : fitting;
  const height = d.height * scale;
  return { scale, caption, whole: height <= room + 0.01 ? height + caption.height : null };
}

/** A figure, split at its breaks over as many pages as it needs, repeating its header. */
function drawFigure(p: Pages, section: Section, figure: Figure): void {
  const { drawing: d } = figure;
  const { scale, caption, whole } = figureSize(p, section, figure);
  if (whole !== null) p.need(whole);
  let from = d.header;
  while (from < d.height) {
    const room = (p.bottom - p.y) / scale - d.header;
    let to = d.height;
    // The caption goes on the page of the last part.
    if (d.height - from > room - caption.height / scale)
      // The last break that fits; a part taller than a whole page is cut.
      to = d.breaks.filter((b) => b > from && b - from <= room).at(-1) ?? 0;
    if (to === 0) {
      if (p.y > p.top) {
        p.newPage();
        continue;
      }
      to = Math.min(d.height, from + room);
    }
    if (d.header > 0) drawPart(p, d, scale, 0, d.header, p.y);
    drawPart(p, d, scale, from, to, p.y + d.header * scale);
    p.y += (d.header + to - from) * scale;
    from = to;
    if (from < d.height) p.newPage();
  }
  if (caption.lines.length === 0) return;
  p.need(caption.height);
  caption.lines.forEach((line, i) =>
    p.text(MARGIN, p.y + 4 + i * CAPTION_LINE + 9, line, 9, COLORS.muted),
  );
  p.y += caption.height + 4;
}

/** Column widths: as wide as the content where possible; wide columns share what is left. */
export function columnWidths(
  columns: TableColumn[],
  rows: TableCell[][],
  available: number,
): number[] {
  const natural = columns.map((c, i) =>
    Math.max(
      textWidth(c.title, TABLE_SIZE, true),
      ...rows.map(
        (r) =>
          textWidth(r[i]?.text ?? "", TABLE_SIZE, r[i]?.bold) +
          Math.min(r[i]?.indent ?? 0, 8) * INDENT,
      ),
    ),
  );
  const wanted = natural.map((w) => w + 2 * CELL_PAD + 0.5);
  const total = wanted.reduce((a, b) => a + b, 0);
  if (total <= available) return wanted.map((w) => (w * available) / total);
  // Narrow columns keep their width; the others share the rest by their need.
  const widths: (number | null)[] = wanted.map(() => null);
  let rest = available;
  for (;;) {
    const open = wanted.map((_, i) => i).filter((i) => widths[i] === null);
    const fits = open.filter((i) => wanted[i]! <= rest / open.length);
    if (fits.length === 0) {
      // Capped, so one very long text does not starve the other columns.
      const weight = (i: number) => Math.min(wanted[i]!, (3 * rest) / open.length);
      const sum = open.reduce((a, i) => a + weight(i), 0);
      for (const i of open) widths[i] = (weight(i) * rest) / sum;
      return widths as number[];
    }
    for (const i of fits) {
      widths[i] = wanted[i]!;
      rest -= wanted[i]!;
    }
  }
}

function drawTable(p: Pages, columns: TableColumn[], rows: TableCell[][]): void {
  const tableWidth = p.width;
  const widths = columnWidths(columns, rows, tableWidth);
  // Hierarchies leave room for their text in narrow columns.
  const indentOf = (c: TableCell, i: number) =>
    Math.min(Math.min(c.indent ?? 0, 8) * INDENT, widths[i]! / 2);
  const x = widths.map((_, i) => MARGIN + widths.slice(0, i).reduce((a, b) => a + b, 0));
  const drawRow = (cells: TableCell[], header: boolean) => {
    const lines = cells.map((c, i) => {
      const room = widths[i]! - 2 * CELL_PAD - indentOf(c, i);
      return wrapText(c.text, TABLE_SIZE, room, header || c.bold);
    });
    // A row never spans pages: a very long text is cut.
    const most = Math.min(40, Math.floor((p.body - 40) / ROW_LINE));
    const count = Math.min(most, Math.max(...lines.map((l) => l.length)));
    const height = count * ROW_LINE + 4;
    if (!header && p.need(height)) drawRow(head, true);
    if (header) p.rect(MARGIN, p.y, tableWidth, height, "#f1f3f6");
    cells.forEach((c, i) => {
      const bold = header || c.bold;
      lines[i]!.slice(0, count).forEach((text, l) => {
        const right = columns[i]!.align === "right";
        p.text(
          right
            ? x[i]! + widths[i]! - CELL_PAD - textWidth(text, TABLE_SIZE, bold)
            : x[i]! + CELL_PAD + indentOf(c, i),
          p.y + 10 + l * ROW_LINE,
          text,
          TABLE_SIZE,
          c.tone ? COLORS[c.tone] : COLORS.text,
          bold,
        );
      });
    });
    p.y += height;
    p.line(
      [
        [MARGIN, p.y],
        [MARGIN + tableWidth, p.y],
      ],
      COLORS.border,
      0.5,
    );
  };
  const head = columns.map((c): TableCell => ({ text: c.title }));
  drawRow(head, true);
  for (const r of rows) drawRow(r, false);
}

const LABEL_SIZE = 7;
/** The label line above a record field's value. */
const LABEL_LINE = 10;

/**
 * A record: rows of labelled fields, the fields of a row sharing its width.
 * On one page when it fits; otherwise it is split between rows. A row never
 * spans pages: a very long value is cut.
 */
function drawRecord(p: Pages, rows: RecordField[][]): void {
  const width = p.width;
  const most = Math.max(1, Math.floor((p.body - 40 - LABEL_LINE) / ROW_LINE));
  const laid = rows.map((fields) => {
    const w = width / fields.length;
    const lines = fields.map((f) => wrapText(f.text, TABLE_SIZE, w - 2 * CELL_PAD, f.bold));
    const count = Math.min(most, Math.max(1, ...lines.map((l) => l.length)));
    return { fields, w, lines, count, height: LABEL_LINE + count * ROW_LINE + 5 };
  });
  const total = laid.reduce((sum, r) => sum + r.height, 0);
  if (total <= p.body - 40) p.need(total);
  laid.forEach((row, i) => {
    p.need(row.height);
    const top = p.y;
    if (i === 0) p.rect(MARGIN, top, width, row.height, "#f1f3f6");
    row.fields.forEach((f, j) => {
      const x = MARGIN + j * row.w;
      p.text(x + CELL_PAD, top + 8, f.label, LABEL_SIZE, COLORS.muted);
      row.lines[j]!.slice(0, row.count).forEach((text, l) =>
        p.text(
          x + CELL_PAD,
          top + LABEL_LINE + 8 + l * ROW_LINE,
          text,
          TABLE_SIZE,
          f.muted ? COLORS.muted : COLORS.text,
          f.bold,
        ),
      );
    });
    const bottom = top + row.height;
    p.line(
      [
        [MARGIN, top],
        [MARGIN + width, top],
      ],
      COLORS.border,
      0.5,
    );
    p.line(
      [
        [MARGIN, bottom],
        [MARGIN + width, bottom],
      ],
      COLORS.border,
      0.5,
    );
    for (let j = 0; j <= row.fields.length; j++)
      p.line(
        [
          [MARGIN + j * row.w, top],
          [MARGIN + j * row.w, bottom],
        ],
        COLORS.border,
        0.5,
      );
    p.y = bottom;
  });
  p.y += 10;
}

/** A picture and its caption, together at most as high as the page. `height` is that of both. */
function pictureSize(p: Pages, picture: Picture) {
  const { lines: caption, height: below } = captionOf(p, picture.caption);
  const w = (p.width * picture.percent) / 100;
  const h = (w * picture.height) / picture.width;
  const scale = Math.min(1, (p.body - 40 - below) / h);
  return { w: w * scale, h: h * scale, caption, height: h * scale + below };
}

/** Where something `width` wide goes in the room from `x`. */
const alignedAt = (align: CellName, x: number, room: number, width: number) =>
  align === "left" ? x : align === "right" ? x + room - width : x + (room - width) / 2;

/** The height a section's start needs: its heading stays with what follows, also the next section. */
function startHeight(p: Pages, sections: Section[], index: number): number {
  const section = sections[index];
  if (!section) return 0;
  const heading = section.title ? HEADING_SIZES[section.level] + 22 : 0;
  if (section.blocks.length === 0) return heading + startHeight(p, sections, index + 1);
  const figure = section.blocks.find((b) => b.type === "figure" || b.type === "picture");
  let content = section.blocks[0]!.type === "text" ? 28 : 46;
  if (figure?.type === "picture") content = pictureSize(p, figure).height + 8;
  else if (figure?.type === "figure") {
    const { whole } = figureSize(p, section, figure);
    // A higher one is split.
    if (whole !== null) return leadHeight(p, section) + whole;
  }
  return heading + content;
}

/**
 * Lay out the report. An index needs the page number of each heading
 * (`headingPages`), known after an earlier round. They take the same space
 * whatever they are, so the pages are the same in both rounds.
 */
function layOut(doc: ReportDocument, headingPages: Map<string, number>) {
  const p = new Pages();
  const headings = headingsOf(doc);
  const targets = new Map<string, { page: number; y: number }>();
  const paragraph = (text: string, size: number, lineHeight: number, fill: string) => {
    for (const line of wrapText(text, size, p.width)) {
      p.need(lineHeight);
      p.text(MARGIN, p.y + size, line, size, fill);
      p.y += lineHeight;
    }
    p.y += 4;
  };

  const drawIndex = (levels: HeadingLevel) => {
    const entries = indexEntries(headings, levels);
    if (entries.length === 0) paragraph("No headings.", 9, 12, COLORS.muted);
    const dot = textWidth(". ", 10);
    for (const e of entries) {
      p.need(16);
      const right = MARGIN + p.width;
      const x = MARGIN + e.indent * 14;
      const number = String(headingPages.get(e.id) ?? "");
      const text = fitText(e.title, 10, right - x - 40);
      const dots = Math.floor((right - 34 - x - textWidth(text, 10)) / dot);
      const leader = ". ".repeat(Math.max(0, dots));
      p.text(x, p.y + 11, text, 10, COLORS.text);
      p.text(right - 28 - dots * dot, p.y + 11, leader, 10, COLORS.muted);
      p.text(right - textWidth(number, 10), p.y + 11, number, 10, COLORS.text);
      p.link(x, p.y, right - x, 16, e.id);
      p.y += 16;
    }
  };

  doc.parts.forEach((part, i) => {
    p.start(part.format, part.areas, (cells) =>
      // With the widest page numbers, so every page has the same room.
      lineCount(areaCells(doc, cells, part.format, "9999", "9999")),
    );
    if (i === 0)
      for (const line of wrapText(doc.title, 18, p.width, true)) {
        p.text(MARGIN, p.y + 16, line, 18, COLORS.text, true);
        p.y += 22;
      }
    part.sections.forEach((section, s) => {
      p.need(startHeight(p, part.sections, s) + 14);
      if (p.y > p.top) p.y += section.title ? 14 : 6;
      if (section.title) {
        const size = HEADING_SIZES[section.level];
        const id = headings.get(section)?.id;
        if (id) targets.set(id, { page: p.pages.length - 1, y: p.y });
        for (const line of wrapText(section.title, size, p.width, true)) {
          p.text(MARGIN, p.y + size - 1, line, size, COLORS.text, true);
          p.y += size + 3;
        }
        p.y += 5;
      }
      for (const b of section.blocks) {
        switch (b.type) {
          case "note":
            paragraph(b.text, 9, 12, COLORS.muted);
            break;
          case "text":
            paragraph(b.text, 10, 14, COLORS.text);
            break;
          case "stats":
            for (const item of b.items) {
              p.need(18);
              const value = String(item.value);
              const x = MARGIN + 180 - textWidth(value, 14, true);
              p.text(MARGIN, p.y + 13, item.label, 10, COLORS.muted);
              p.text(x, p.y + 13, value, 14, COLORS.text, true);
              p.y += 18;
            }
            break;
          case "table":
            drawTable(p, b.columns, b.rows);
            break;
          case "record":
            drawRecord(p, b.rows);
            break;
          case "figure":
            drawFigure(p, section, b);
            break;
          case "picture": {
            const { w, h, caption, height } = pictureSize(p, b);
            p.need(height);
            p.picture(b, alignedAt(b.align, MARGIN, p.width, w), p.y, w, h);
            caption.forEach((line, i) => {
              const x = alignedAt(b.align, MARGIN, p.width, textWidth(line, 9));
              p.text(x, p.y + h + 4 + i * CAPTION_LINE + 9, line, 9, COLORS.muted);
            });
            p.y += height + 4;
            break;
          }
          case "index":
            drawIndex(b.levels);
            break;
        }
      }
    });
  });
  return { p, targets };
}

/** The areas of a page header or footer with their text in lines. */
function areaCells(
  doc: ReportDocument,
  cells: HeaderCells,
  format: PageFormat,
  page: string,
  pages: string,
) {
  const third = (format.width - 2 * MARGIN) / 3;
  return joinCells(cells).map(({ from, to, align, text }) => {
    const room = (to - from + 1) * third;
    const filled = fillVariables(text, { ...doc.variables, page, pages });
    const lines = filled ? wrapText(filled, AREA_SIZE, room - 6).slice(0, MAX_AREA_LINES) : [];
    return { x: MARGIN + from * third, room, align, lines };
  });
}

const lineCount = (cells: { lines: string[] }[]) => Math.max(...cells.map((c) => c.lines.length));

/** A page's header and footer, as drawing operators. */
function drawAreas(doc: ReportDocument, page: Page, number: number, pages: number): void {
  if (!page.areas) return;
  const { height } = page.format;
  for (const side of ["header", "footer"] as const) {
    const cells = areaCells(doc, page.areas[side], page.format, String(number), String(pages));
    // The last line of the footer, and the first one of the header, is at the edge.
    const first =
      side === "header"
        ? AREA_EDGE + 6
        : height - AREA_EDGE - Math.max(0, lineCount(cells) - 1) * AREA_LINE;
    for (const { x, room, align, lines } of cells)
      lines.forEach((line, i) => {
        const at = alignedAt(align, x, room, textWidth(line, AREA_SIZE));
        const y = height - first - i * AREA_LINE;
        if (line)
          page.ops.push(
            `${rgb(COLORS.muted)} rg BT /F1 ${AREA_SIZE} Tf ${n(at)} ${n(y)} Td ${pdfString(line)} Tj ET`,
          );
      });
  }
}

export function renderPdf(doc: ReportDocument): Buffer {
  const pageNumber = (index: number) => index + doc.firstPage;
  const draft = layOut(doc, new Map());
  const { p, targets } = layOut(
    doc,
    new Map([...draft.targets].map(([id, t]) => [id, pageNumber(t.page)])),
  );
  const last = pageNumber(p.pages.length - 1);
  p.pages.forEach((page, i) => drawAreas(doc, page, pageNumber(i), last));
  return writePdf(doc.title, p, targets);
}

/** The PDF file around the pages' drawing operators. */
function writePdf(
  title: string,
  { pages, pictures }: Pages,
  targets: Map<string, { page: number; y: number }>,
): Buffer {
  const objects: string[] = [];
  const add = (body: string) => objects.push(body); // returns the 1-based object number
  const stream = (dictionary: string, content: string) =>
    add(
      `<< ${dictionary}/Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}\nendstream`,
    );
  const catalog = add("");
  const pagesObj = add("");
  const font = (name: string) =>
    add(`<< /Type /Font /Subtype /Type1 /BaseFont /${name} /Encoding /WinAnsiEncoding >>`);
  const regular = font("Helvetica");
  const bold = font("Helvetica-Bold");
  const info = add(`<< /Title ${pdfString(title)} /Producer (Multi-user Project Planner) >>`);
  // JPEG files go in as they are.
  const images = pictures.map((image, i) => {
    const space = image.components === 1 ? "DeviceGray" : "DeviceRGB";
    const dictionary = `/Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} /ColorSpace /${space} /BitsPerComponent 8 /Filter /DCTDecode `;
    return `/Im${i + 1} ${stream(dictionary, image.data.toString("latin1"))} 0 R`;
  });
  const xObjects = images.length > 0 ? ` /XObject << ${images.join(" ")} >>` : "";
  const resources = `<< /Font << /F1 ${regular} 0 R /F2 ${bold} 0 R >>${xObjects} >>`;
  const contents = pages.map((page) => stream("", page.ops.join("\n")));
  // The pages come last, one after the other, so links can refer to any of them.
  const firstPage = objects.length + 1;
  pages.forEach(({ format, links }, i) => {
    const annotations = links.flatMap(({ x, y, w, h, heading }) => {
      const target = targets.get(heading);
      if (!target) return [];
      const area = [x, format.height - y - h, x + w, format.height - y].map(n).join(" ");
      const top = n(pages[target.page]!.format.height - target.y);
      return [
        `<< /Type /Annot /Subtype /Link /Border [0 0 0] /Rect [${area}] /Dest [${firstPage + target.page} 0 R /XYZ 0 ${top} 0] >>`,
      ];
    });
    const annots = annotations.length > 0 ? ` /Annots [${annotations.join(" ")}]` : "";
    add(
      `<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${format.width} ${format.height}] /Resources ${resources}${annots} /Contents ${contents[i]} 0 R >>`,
    );
  });
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
  objects[pagesObj - 1] =
    `<< /Type /Pages /Kids [${pages.map((_, i) => `${firstPage + i} 0 R`).join(" ")}] /Count ${pages.length} >>`;

  const chunks: Buffer[] = [];
  let length = 0;
  const write = (text: string) => {
    const chunk = Buffer.from(text, "latin1");
    chunks.push(chunk);
    length += chunk.length;
  };
  write("%PDF-1.4\n");
  const offsets = objects.map((body, i) => {
    const at = length;
    write(`${i + 1} 0 obj\n${body}\nendobj\n`);
    return at;
  });
  const xref = length;
  write(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`);
  for (const o of offsets) write(`${String(o).padStart(10, "0")} 00000 n \n`);
  write(
    `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`,
  );
  return Buffer.concat(chunks);
}
