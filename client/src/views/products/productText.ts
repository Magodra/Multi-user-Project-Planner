/** Display text for products: type names, creation dates and link targets. */
import {
  type ConfigurationSummary,
  PRODUCT_TYPE_LABELS,
  type ProductUseTarget,
  type ProductViewFilter,
  formatDateKey,
} from "@planning/shared";

export { PRODUCT_TYPE_LABELS, createdText, targetText } from "@planning/shared";

/** How many tasks produce a configuration (for the warning). */
export function outputTaskCount(line: ConfigurationSummary): number {
  return new Set(line.outputs.flatMap((u) => (u.target.kind === "task" ? [u.target.taskId] : [])))
    .size;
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
