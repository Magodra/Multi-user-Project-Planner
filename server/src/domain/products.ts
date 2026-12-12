/**
 * Product rules (pure logic, no I/O): configuration identifiers, the links of
 * WBS elements and tasks to products, and the per-configuration summary shown
 * in the Products panel (creation dates from the producing tasks).
 */
import {
  type ConfigurationSummary,
  type IsoDateTime,
  type Product,
  type ProductConfiguration,
  type ProductLink,
  type ProductUse,
  type Task,
  compareIso,
  inclusiveEnd,
  maxIso,
  minIso,
} from "@planning/shared";
import { ValidationError } from "./errors.js";

export interface ConfigurationInput {
  id?: string | undefined;
  identifier: string;
  description?: string | undefined;
}

/**
 * The new configuration list of a product: existing ones keep their id, new
 * ones get `newId()`. Identifiers are trimmed and unique (ignoring case).
 */
export function buildConfigurations(
  input: ConfigurationInput[],
  existing: ProductConfiguration[],
  newId: () => string,
): ProductConfiguration[] {
  const known = new Set(existing.map((c) => c.id));
  const seen = new Set<string>();
  return input.map((c) => {
    const identifier = c.identifier.trim();
    if (!identifier) throw new ValidationError("A configuration identifier cannot be empty");
    const key = identifier.toLowerCase();
    if (seen.has(key))
      throw new ValidationError(`Configuration identifier '${identifier}' is used twice`);
    seen.add(key);
    if (c.id !== undefined && !known.has(c.id))
      throw new ValidationError(`Unknown configuration ${c.id}`);
    const description = c.description?.trim();
    return {
      id: c.id ?? newId(),
      identifier,
      ...(description ? { description } : {}),
    };
  });
}

/** The ids of configurations in `before` that are not in `after`. */
export function removedConfigurationIds(
  before: ProductConfiguration[],
  after: ProductConfiguration[],
): Set<string> {
  const kept = new Set(after.map((c) => c.id));
  return new Set(before.filter((c) => !kept.has(c.id)).map((c) => c.id));
}

/** A link's configuration must be one of the product's. */
export function assertConfigurationOf(product: Product, configurationId: string | null): void {
  if (configurationId !== null && !product.configurations.some((c) => c.id === configurationId))
    throw new ValidationError(`'${product.title}' has no configuration ${configurationId}`);
}

/** The same product, configuration and direction is linked to a target once. */
export function assertNoDuplicateLink(
  existing: ProductLink[],
  link: Pick<
    ProductLink,
    "productId" | "configurationId" | "direction" | "wbsElementId" | "taskId"
  > & { id?: string },
): void {
  const duplicate = existing.some(
    (l) =>
      l.id !== link.id &&
      l.productId === link.productId &&
      l.configurationId === link.configurationId &&
      l.direction === link.direction &&
      l.wbsElementId === link.wbsElementId &&
      l.taskId === link.taskId,
  );
  if (duplicate) throw new ValidationError("This product is already linked that way");
}

/** When a task is done: its last instant, or its date for a milestone (zero duration). */
export function taskFinish(task: Pick<Task, "end" | "duration">): IsoDateTime {
  return task.duration === 0 ? task.end : inclusiveEnd(task.end);
}

/**
 * One line per configuration identifier of the product (in its order), then
 * one for uses without a configuration if there are any. The creation date of
 * a configuration is the end of the task producing it; with several producing
 * tasks it is flagged and spans the first to the last end.
 */
export function summarizeProduct(product: Product, uses: ProductUse[]): ConfigurationSummary[] {
  const lines: ConfigurationSummary[] = [];
  const line = (configuration: ProductConfiguration | null): ConfigurationSummary => {
    const own = uses.filter((u) => u.link.configurationId === (configuration?.id ?? null));
    const outputs = own.filter((u) => u.link.direction === "OUTPUT").sort(byTarget);
    const inputs = own.filter((u) => u.link.direction === "INPUT").sort(byTarget);
    const finishes = outputs.flatMap((u) => (u.target.kind === "task" ? [u.target.finish] : []));
    const outputTasks = new Set(
      outputs.flatMap((u) => (u.target.kind === "task" ? [u.target.taskId] : [])),
    );
    return {
      configuration,
      outputs,
      inputs,
      createdFrom: minIso(finishes),
      createdTo: maxIso(finishes),
      multipleOutputTasks: outputTasks.size > 1,
    };
  };
  for (const c of product.configurations) lines.push(line(c));
  const general = line(null);
  if (general.outputs.length + general.inputs.length > 0) lines.push(general);
  return lines;
}

/** Tasks by end date, then WBS elements by title; hidden ones last. */
function byTarget(a: ProductUse, b: ProductUse): number {
  const rank = (u: ProductUse) =>
    u.target.kind === "task" ? 0 : u.target.kind === "wbsElement" ? 1 : 2;
  if (rank(a) !== rank(b)) return rank(a) - rank(b);
  if (a.target.kind === "task" && b.target.kind === "task")
    return (
      compareIso(a.target.finish, b.target.finish) || a.target.name.localeCompare(b.target.name)
    );
  if (a.target.kind === "wbsElement" && b.target.kind === "wbsElement")
    return a.target.title.localeCompare(b.target.title);
  return 0;
}
