/** Display text for products: type names, creation dates and link targets. */
import {
  type ConfigurationSummary,
  type ProductType,
  type ProductUseTarget,
  type ProductViewFilter,
  formatDateKey,
} from "@planning/shared";

export const PRODUCT_TYPE_LABELS: Record<ProductType, string> = {
  DOCUMENT: "Document",
  PRODUCT: "Product",
  PART: "Part",
  SOFTWARE: "Software",
  DRAWING: "Drawing",
};

/** "2026-01-09", "2026-01-09 – 2026-02-13" (several producing tasks) or "" (none). */
export function createdText(line: ConfigurationSummary): string {
  if (!line.createdFrom || !line.createdTo) return "";
  const from = formatDateKey(line.createdFrom);
  const to = formatDateKey(line.createdTo);
  return from === to ? from : `${from} – ${to}`;
}

/** How many tasks produce a configuration (for the warning). */
export function outputTaskCount(line: ConfigurationSummary): number {
  return new Set(line.outputs.flatMap((u) => (u.target.kind === "task" ? [u.target.taskId] : [])))
    .size;
}

/** "Contract #4 Design", "1.2 Review" or "Hidden task". */
export function targetText(target: ProductUseTarget): string {
  switch (target.kind) {
    case "task":
      return `${target.planName} #${target.taskNumber} ${target.name}`;
    case "wbsElement": {
      const code = target.codes[0]?.code;
      return code ? `${code} ${target.title}` : target.title;
    }
    case "hidden":
      return "A task you cannot see";
  }
}

/** Tooltip of a link target: the task's end, or the element's code in every WBS. */
export function targetTitle(target: ProductUseTarget): string {
  switch (target.kind) {
    case "task":
      return `Task ${target.taskNumber} in ${target.planName}, ends ${formatDateKey(target.finish)}`;
    case "wbsElement":
      return [
        target.isWorkPackage ? "Work package" : "Summary element",
        ...target.codes.map((c) => `${c.wbsName}: ${c.code}`),
      ].join("\n");
    case "hidden":
      return "A task in a plan you cannot read";
  }
}

/** "Documents · GFI", or "All products" for an empty filter. */
export function filterText(filter: ProductViewFilter): string {
  const parts = [
    filter.productTypes.map((t) => PRODUCT_TYPE_LABELS[t]).join(", "),
    filter.sources.join(", "),
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "All products";
}

export function sameFilter(a: ProductViewFilter, b: ProductViewFilter): boolean {
  const key = (f: ProductViewFilter) =>
    JSON.stringify([[...f.productTypes].sort(), f.sources.map((s) => s.toLowerCase()).sort()]);
  return key(a) === key(b);
}
