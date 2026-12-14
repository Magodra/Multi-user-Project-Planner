/** A report as a self-contained HTML page; figures are inline SVG. */
import { fillVariables, joinCells } from "@planning/shared";
import {
  type Block,
  COLORS,
  type Drawing,
  type PageAreas,
  type Part,
  type ReportDocument,
  type ReportHeading,
  type Section,
  type Shape,
  DEFAULT_FORMAT,
  headingsOf,
  indexEntries,
} from "./document.js";

function escapeHtml(s: string): string {
  return s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
}

const RECORD_COLUMNS = 12;

const n = (v: number) => String(Number(v.toFixed(2)));
const points = (list: [number, number][]) => list.map(([x, y]) => `${n(x)},${n(y)}`).join(" ");

function shape(s: Shape): string {
  switch (s.type) {
    case "rect":
      return `<rect x="${n(s.x)}" y="${n(s.y)}" width="${n(s.w)}" height="${n(s.h)}"${s.radius ? ` rx="${n(s.radius)}"` : ""} fill="${s.fill}"/>`;
    case "line":
      return `<polyline points="${points(s.points)}" fill="none" stroke="${s.stroke}" stroke-width="${s.width}" stroke-linejoin="round"${s.dotted ? ' stroke-dasharray="0.1 2.2" stroke-linecap="round"' : s.dashed ? ' stroke-dasharray="3 2"' : ""}/>`;
    case "image": {
      const at = `x="${n(s.x)}" y="${n(s.y)}" width="${n(s.w)}" height="${n(s.h)}"`;
      if (!s.round)
        return `<image ${at} href="${escapeHtml(s.href)}" preserveAspectRatio="xMidYMid slice"/>`;
      // Named by its place: two clips with one name are the same circle.
      const id = `clip-${n(s.x)}-${n(s.y)}-${n(s.w)}`.replace(/\./g, "_");
      return `<clipPath id="${id}"><circle cx="${n(s.x + s.w / 2)}" cy="${n(s.y + s.h / 2)}" r="${n(s.w / 2)}"/></clipPath><image ${at} href="${escapeHtml(s.href)}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${id})"/>`;
    }
    case "polygon":
      return `<polygon points="${points(s.points)}" fill="${s.fill}"/>`;
    case "text":
      return s.text
        ? `<text x="${n(s.x)}" y="${n(s.y)}" font-size="${s.size}" fill="${s.fill}"${s.anchor ? ' text-anchor="end"' : ""}${s.bold ? ' font-weight="bold"' : ""}>${escapeHtml(s.text)}</text>`
        : "";
  }
}

const svg = (d: Drawing) =>
  // Wider on the screen than in the PDF, with the text in all figures equally large.
  `<svg style="max-width:${n(d.width * 1.56)}px" viewBox="0 0 ${n(d.width)} ${n(d.height)}" role="img" aria-label="${escapeHtml(d.label)}">${d.shapes.map(shape).join("")}</svg>`;

function block(b: Block, headings: Map<Section, ReportHeading>): string {
  switch (b.type) {
    case "note":
      return `<p class="note">${escapeHtml(b.text)}</p>`;
    case "stats":
      return `<table class="stats"><tbody>${b.items.map((i) => `<tr><th>${escapeHtml(i.label)}</th><td>${i.value}</td></tr>`).join("")}</tbody></table>`;
    case "figure":
      return b.caption
        ? `<figure>${svg(b.drawing)}<figcaption>${escapeHtml(b.caption)}</figcaption></figure>`
        : svg(b.drawing);
    case "text":
      return `<p class="text">${escapeHtml(b.text)}</p>`;
    case "picture":
      return `<figure style="text-align:${b.align}"><img style="width:${b.percent}%" src="data:image/jpeg;base64,${b.data.toString("base64")}" alt="${escapeHtml(b.alt)}">${b.caption ? `<figcaption>${escapeHtml(b.caption)}</figcaption>` : ""}</figure>`;
    case "index": {
      const entries = indexEntries(headings, b.levels);
      return entries.length === 0
        ? '<p class="note">No headings.</p>'
        : `<ul class="index">${entries.map((e) => `<li style="padding-left:${n(e.indent * 1.5)}em"><a href="#${e.id}">${escapeHtml(e.title)}</a></li>`).join("")}</ul>`;
    }
    case "record": {
      // A grid of 12 columns: rows of 1, 2, 3, 4 or 6 fields share it evenly.
      const rows = b.rows.map((fields) => {
        const span = Math.floor(RECORD_COLUMNS / fields.length);
        const tds = fields.map((f, i) => {
          const colspan = i === fields.length - 1 ? RECORD_COLUMNS - span * i : span;
          const cls = ["value", f.muted && "note", f.bold && "bold"].filter(Boolean).join(" ");
          return `<td colspan="${colspan}"><div class="field">${escapeHtml(f.label)}</div><div class="${cls}">${escapeHtml(f.text)}</div></td>`;
        });
        return `<tr>${tds.join("")}</tr>`;
      });
      return `<table class="record"><colgroup>${"<col>".repeat(RECORD_COLUMNS)}</colgroup><tbody>\n${rows.join("\n")}\n</tbody></table>`;
    }
    case "table": {
      const right = b.columns.map((c) => (c.align ? ' class="right"' : ""));
      const head = b.columns.map((c, i) => `<th${right[i]}>${escapeHtml(c.title)}</th>`).join("");
      const rows = b.rows
        .map((cells) => {
          const tds = cells.map((c, i) => {
            const cls = [b.columns[i]?.align, c.tone, c.bold && "bold"].filter(Boolean).join(" ");
            const indent = c.indent ? ` style="padding-left:${n(0.5 + c.indent * 1.25)}em"` : "";
            return `<td${cls ? ` class="${cls}"` : ""}${indent}>${escapeHtml(c.text)}</td>`;
          });
          return `<tr>${tds.join("")}</tr>`;
        })
        .join("\n");
      return `<table><thead><tr>${head}</tr></thead><tbody>\n${rows}\n</tbody></table>`;
    }
  }
}

/** A page header or footer; nothing if it is empty. The page has no number here. */
function areaLine(
  side: keyof PageAreas,
  areas: PageAreas | null,
  variables: Record<string, string>,
): string {
  const cells = areas ? joinCells(areas[side]) : [];
  if (cells.every((c) => !c.text)) return "";
  const tds = cells.map(
    (c) =>
      `<td colspan="${c.to - c.from + 1}" style="text-align:${c.align}">${escapeHtml(fillVariables(c.text, { ...variables, page: "#", pages: "#" }))}</td>`,
  );
  return `<table class="areas"><tbody><tr><th>${side === "header" ? "Header" : "Footer"}</th>${tds.join("")}</tr></tbody></table>`;
}

/**
 * The report on one page. What only counts in the PDF (page breaks, headers
 * and footers, the first page number) is shown as a mark: a header where it
 * starts to count, its footer after the last page it counts for.
 */
export function renderHtml(doc: ReportDocument): string {
  const headings = headingsOf(doc);
  // From <h2>, whatever the highest level used is.
  const top = Math.min(...[...headings.values()].map((h) => h.level), 2);
  const section = (s: Section) => {
    const tag = `h${s.level - top + 2}`;
    const title = s.title ? `<${tag}>${escapeHtml(s.title)}</${tag}>\n` : "";
    const id = headings.get(s)?.id;
    return `<section class="level${s.level}"${id ? ` id="${id}"` : ""}>${title}${s.blocks.map((b) => block(b, headings)).join("\n")}</section>`;
  };
  const part = (p: Part, i: number) => {
    const next = doc.parts[i + 1];
    return [
      i > 0 ? `<div class="page">New page: ${p.format.name}</div>` : "",
      i === 0 || p.setsAreas ? areaLine("header", p.areas, doc.variables) : "",
      ...p.sections.map(section),
      !next || next.setsAreas ? areaLine("footer", p.areas, doc.variables) : "",
    ]
      .filter(Boolean)
      .join("\n");
  };
  const first = [
    doc.parts[0]!.format.name === DEFAULT_FORMAT ? "" : `First page: ${doc.parts[0]!.format.name}`,
    doc.firstPage > 1 ? `Page numbers start at ${doc.firstPage}` : "",
  ].filter(Boolean);
  const sections = doc.parts.map(part).join("\n");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(doc.title)}</title>
<style>
body{font:14px system-ui,sans-serif;margin:2em;color:${COLORS.text}}
h2{margin:1.6em 0 .5em;break-after:avoid}
table{border-collapse:collapse;width:100%}
th,td{border:1px solid ${COLORS.border};padding:.3em .5em;text-align:left;vertical-align:top;font-variant-numeric:tabular-nums}
th{background:#f1f3f6}tr{break-inside:avoid}
.record{table-layout:fixed;margin:.6em 0 1.2em;break-inside:avoid}.record tr:first-child td{background:#f1f3f6}
.record .field{color:${COLORS.muted};font-size:.8em}.record .value{white-space:pre-wrap}
.right{text-align:right}.bold{font-weight:600}
.late{color:${COLORS.late}}.early{color:${COLORS.early}}.note{color:${COLORS.muted}}
.stats{width:auto}.stats th,.stats td{border:0;background:none;padding:.15em 2em .15em 0;vertical-align:baseline}
.stats th{font-weight:normal;color:${COLORS.muted}}.stats td{font-size:1.5em;font-weight:600;text-align:right}
.level1>h2{font-size:1.9em}.level3>:is(h2,h3,h4){font-size:1.1em}
.text{white-space:pre-wrap;max-width:60em}img{max-width:100%}
figure{margin:1em 0;break-inside:avoid}figcaption{margin-top:.3em;color:${COLORS.muted};font-size:.9em}
.index{list-style:none;padding:0}.index li{margin:.3em 0}.index a{color:inherit}
.page{margin:2em 0;border-top:2px dashed ${COLORS.border};padding-top:.3em;color:${COLORS.muted};font-size:.85em}
.areas{margin:1em 0;table-layout:fixed;color:${COLORS.muted};font-size:.85em}.areas th{width:5em;font-weight:normal}.areas td{white-space:pre-wrap}
@media print{.areas,.first{display:none}.page{break-before:page;visibility:hidden;margin:0;height:0}}
svg{display:block;width:100%;font-family:Helvetica,Arial,sans-serif}
</style></head><body>
<h1>${escapeHtml(doc.title)}</h1>
${first.length > 0 ? `<p class="note first">${first.join(". ")}.</p>\n` : ""}${sections}
</body></html>
`;
}
