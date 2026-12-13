/** Display text for products, used by the client and in reports. */
import type { ConfigurationSummary, ProductType, ProductUseTarget } from "../product.types.js";
import { formatDateKey } from "../time/index.js";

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
