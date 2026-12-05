import type { WBSDependency } from "../wbs.types.js";

/** A WBS dependency's label: "FS", "SS+2d", "FS-1w" (negative lag = lead). */
export function dependencyLabel(
  d: Pick<WBSDependency, "linkType" | "lagValue" | "lagUnit">,
): string {
  const lag = d.lagValue ?? 0;
  return lag === 0 ? d.linkType : `${d.linkType}${lag > 0 ? "+" : ""}${lag}${d.lagUnit ?? "d"}`;
}
