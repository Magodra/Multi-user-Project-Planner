/** How WBS codes are shown, the same in the client and in reports. */
import type { WBSNode, WBSProject } from "../wbs.types.js";

/** An element's code in its WBS, followed by a work package's master WBS code: "2.1 (1.3)". */
export function wbsCodeText(node: Pick<WBSNode, "calculatedWBSCode" | "masterWBSCode">): string {
  return node.masterWBSCode
    ? `${node.calculatedWBSCode} (${node.masterWBSCode})`
    : node.calculatedWBSCode;
}

/** A project's WBSes by project number, the master first: its codes name the work packages. */
export function masterFirst<T extends Pick<WBSProject, "isMaster" | "projectNumber">>(
  list: T[],
): T[] {
  return [...list].sort(
    (a, b) => Number(b.isMaster) - Number(a.isMaster) || a.projectNumber - b.projectNumber,
  );
}
