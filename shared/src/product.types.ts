/**
 * Products of a project: documents, products, parts, software and drawings,
 * each with its configuration identifiers (revisions, versions, baselines).
 *
 * - A product belongs to one project and has a free-text `source` (default
 *   "Project"; e.g. "GFI" for government-furnished items).
 * - WBS elements and tasks use products as inputs and produce them as outputs
 *   (`ProductLink`), optionally of one configuration identifier.
 * - A configuration identifier that is the output of a task is created on the
 *   task's end date (`ConfigurationSummary.createdFrom`/`createdTo`).
 * - Product views are saved filters (types, sources) over the project's products.
 */

import type { IsoDateTime, UUID, Versioned } from "./types.js";

export const PRODUCT_TYPES = ["DOCUMENT", "PRODUCT", "PART", "SOFTWARE", "DRAWING"] as const;
export type ProductType = (typeof PRODUCT_TYPES)[number];

/** The source of a product when none is given. */
export const DEFAULT_PRODUCT_SOURCE = "Project";

/** One configuration identifier of a product, e.g. "Rev A", "1.2.0" or "PDR baseline". */
export interface ProductConfiguration {
  id: UUID;
  /** Unique within the product. */
  identifier: string;
  description?: string;
}

export interface Product extends Versioned {
  projectId: UUID;
  title: string;
  description: string;
  productType: ProductType;
  /** Where the product comes from, e.g. "Project" (default), "GFI", a supplier. */
  source: string;
  /** Its configuration identifiers, in the order the user gave them. */
  configurations: ProductConfiguration[];
  /** Project members responsible for the product (user ids; missing = none). */
  resourceIds?: UUID[];
  /** Percent done, 0–100 (missing = 0). */
  progress?: number;
}

export const PRODUCT_DIRECTIONS = ["INPUT", "OUTPUT"] as const;
export type ProductDirection = (typeof PRODUCT_DIRECTIONS)[number];

/**
 * A product used (INPUT) or produced (OUTPUT) by a WBS element or a task:
 * exactly one of `wbsElementId` and `taskId` is set. Stored with the product's
 * project; the task may be in another project of the same project tree.
 */
export interface ProductLink extends Versioned {
  /** The product's project. */
  projectId: UUID;
  productId: UUID;
  /** One configuration identifier of the product; null = the product in general. */
  configurationId: UUID | null;
  direction: ProductDirection;
  wbsElementId: UUID | null;
  taskId: UUID | null;
}

/** Which products a product view shows. Empty lists mean "any". */
export interface ProductViewFilter {
  productTypes: ProductType[];
  sources: string[];
}

/** A saved, named filter over the project's products (e.g. "GFI documents"). */
export interface ProductView extends Versioned {
  projectId: UUID;
  name: string;
  description: string;
  filter: ProductViewFilter;
}

/** What a product link points at, resolved for display. */
export type ProductUseTarget =
  | {
      kind: "task";
      taskId: UUID;
      projectId: UUID;
      planId: UUID;
      planName: string;
      taskNumber: number;
      name: string;
      /** The task's end: the last instant of the task (its date for a milestone). */
      finish: IsoDateTime;
    }
  | {
      kind: "wbsElement";
      elementId: UUID;
      title: string;
      isWorkPackage: boolean;
      /** Its full code in each WBS that shows it, the master WBS first. */
      codes: { wbsProjectId: UUID; wbsName: string; code: string }[];
    }
  /** A task the user cannot read (in another project of the tree). */
  | { kind: "hidden" };

export interface ProductUse {
  link: ProductLink;
  target: ProductUseTarget;
}

/** One line under a product: a configuration identifier (or none) with its uses. */
export interface ConfigurationSummary {
  /** null: uses of the product without a configuration identifier. */
  configuration: ProductConfiguration | null;
  outputs: ProductUse[];
  inputs: ProductUse[];
  /** The earliest end date of the tasks producing it; null without output tasks. */
  createdFrom: IsoDateTime | null;
  /** The latest end date of the tasks producing it (= createdFrom with one task). */
  createdTo: IsoDateTime | null;
  /** More than one task produces this configuration identifier. */
  multipleOutputTasks: boolean;
}

/** A product with a line per configuration identifier: what the Products panel shows. */
export interface ProductOverview {
  product: Product;
  configurations: ConfigurationSummary[];
}

/** Does a product pass a view's filter? */
export function productMatches(product: Product, filter: ProductViewFilter): boolean {
  return (
    (filter.productTypes.length === 0 || filter.productTypes.includes(product.productType)) &&
    (filter.sources.length === 0 ||
      filter.sources.some((s) => s.toLowerCase() === product.source.toLowerCase()))
  );
}
