/**
 * Progress: how much of a task or work package is done, in percent (0–100).
 * Activities and summary elements roll it up (CLAUDE.md §4, §14).
 */

/** The quick choices offered next to a progress field. */
export const PROGRESS_STEPS = [0, 25, 50, 75, 100] as const;

/** A progress value rounded to one decimal, as roll-ups are stored. */
export function roundProgress(progress: number): number {
  return Math.round(progress * 10) / 10;
}

/**
 * The progress of a whole from its parts, each weighted by its size (a task's
 * length). Parts without size (milestones) count only when no part has a size:
 * then every part weighs the same. Null without parts.
 */
export function rollUpProgress(parts: { progress: number; weight: number }[]): number | null {
  if (parts.length === 0) return null;
  const total = parts.reduce((sum, p) => sum + p.weight, 0);
  const sum =
    total > 0
      ? parts.reduce((s, p) => s + p.progress * p.weight, 0) / total
      : parts.reduce((s, p) => s + p.progress, 0) / parts.length;
  return roundProgress(sum);
}

/** The progress of a WBS: every work package of the project weighs the same. */
export function wbsProgress(
  nodes: { isWorkPackage: boolean; progress: number | null }[],
): number | null {
  return rollUpProgress(
    nodes.filter((n) => n.isWorkPackage).map((n) => ({ progress: n.progress ?? 0, weight: 1 })),
  );
}

/** "40%", or "–" without a value. */
export function progressText(progress: number | null | undefined): string {
  return progress === null || progress === undefined ? "–" : `${Math.round(progress)}%`;
}
