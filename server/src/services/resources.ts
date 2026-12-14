/**
 * Resources: project members assigned to tasks, work packages and products
 * (`resourceIds`), and to organization positions (`OrgPosition.userId`).
 */
import { ValidationError } from "../domain/errors.js";
import type { StorageAdapter } from "../storage/StorageAdapter.js";

/** The users with a role in the project (any plan). */
export async function projectMemberIds(
  storage: StorageAdapter,
  projectId: string,
): Promise<Set<string>> {
  return new Set((await storage.query("roleAssignment", { projectId })).map((a) => a.userId));
}

/**
 * Check that the users added to `next` (not in `previous`) are members of the
 * project. Users already assigned may stay after they left the project.
 */
export async function assertMembers(
  storage: StorageAdapter,
  projectId: string,
  next: readonly string[] | undefined,
  previous: readonly string[] = [],
): Promise<void> {
  const added = (next ?? []).filter((id) => !previous.includes(id));
  if (added.length === 0) return;
  const members = await projectMemberIds(storage, projectId);
  const outside = added.filter((id) => !members.has(id));
  if (outside.length === 0) return;
  const names = await Promise.all(
    outside.map(async (id) => (await storage.get("user", id))?.displayName ?? id),
  );
  throw new ValidationError(
    `${names.join(", ")} ${names.length === 1 ? "is not a member" : "are not members"} of the project`,
  );
}

/** The same resources in the same order (missing = none). */
export function sameIds(a: readonly string[] = [], b: readonly string[] = []): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}
