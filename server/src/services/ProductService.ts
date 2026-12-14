/**
 * Products of a project, their configuration identifiers, the WBS elements
 * and tasks that use or produce them (product links), and saved product views.
 *
 * Reading needs `project.read` on the product's project. Products and views
 * are changed by editors of the project's plans (`requireProjectEditor`).
 * Linking a task needs `plan.edit` on the task's plan; the task may be in any
 * project of the product's project tree.
 */
import { randomUUID } from "node:crypto";
import {
  type CreateProductInput,
  type CreateProductLinkInput,
  type CreateProductViewInput,
  DEFAULT_PRODUCT_SOURCE,
  type Product,
  type ProductLink,
  type ProductOverview,
  type ProductUse,
  type ProductUseTarget,
  type ProductView,
  type UpdateProductInput,
  type UpdateProductLinkInput,
  type UpdateProductViewInput,
  createProductInput,
  createProductLinkInput,
  createProductViewInput,
  masterFirst,
  updateProductInput,
  updateProductViewInput,
} from "@planning/shared";
import { ConflictError, RuleViolationError } from "../domain/errors.js";
import {
  assertConfigurationOf,
  assertNoDuplicateLink,
  buildConfigurations,
  removedConfigurationIds,
  summarizeProduct,
  taskFinish,
} from "../domain/products.js";
import { rootProjectId } from "../domain/projects.js";
import type { StorageAdapter } from "../storage/StorageAdapter.js";
import type { AccessService } from "./AccessService.js";
import type { AuditService } from "./AuditService.js";
import { type EventBus, perProject } from "./events.js";
import { removeFromReports } from "./reports/ReportService.js";
import { assertMembers } from "./resources.js";
import { type ServiceContext, mustGet, newMeta, touch } from "./support.js";
import type { WBSService } from "./wbsService.js";

export class ProductService {
  constructor(
    private readonly storage: StorageAdapter,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly events: EventBus,
    private readonly wbs: WBSService,
  ) {}

  // --- products --------------------------------------------------------------

  async list(ctx: ServiceContext, projectId: string): Promise<Product[]> {
    await this.access.require(ctx, projectId, null, "project.read");
    return (await this.storage.query("product", { projectId })).sort(byTitle);
  }

  async get(ctx: ServiceContext, productId: string): Promise<Product> {
    const product = await mustGet(this.storage, "product", productId);
    await this.access.require(ctx, product.projectId, null, "project.read");
    return product;
  }

  async create(ctx: ServiceContext, projectId: string, raw: CreateProductInput): Promise<Product> {
    const input = createProductInput.parse(raw);
    await mustGet(this.storage, "project", projectId);
    await this.access.requireProjectEditor(ctx, projectId);
    await assertMembers(this.storage, projectId, input.resourceIds);
    const product: Product = {
      ...newMeta(ctx),
      projectId,
      title: input.title,
      description: input.description,
      productType: input.productType,
      source: input.source || DEFAULT_PRODUCT_SOURCE,
      configurations: buildConfigurations(input.configurations, [], randomUUID),
      ...(input.resourceIds?.length && { resourceIds: input.resourceIds }),
      ...(input.progress !== undefined && { progress: input.progress }),
    };
    const saved = await this.storage.transaction(async (tx) => {
      const p = await tx.save("product", product);
      await this.audit.record(tx, ctx, {
        projectId,
        entityType: "product",
        entityId: p.id,
        action: "create",
        details: {
          title: p.title,
          productType: p.productType,
          source: p.source,
          ...(p.progress !== undefined && { progress: p.progress }),
        },
      });
      return p;
    });
    this.emit([projectId], "product", saved.id, "create");
    return saved;
  }

  /**
   * Change a product. A configuration left out of `configurations` is removed;
   * links to it then refer to the product in general.
   */
  async update(ctx: ServiceContext, productId: string, raw: UpdateProductInput): Promise<Product> {
    const input = updateProductInput.parse(raw);
    const existing = await mustGet(this.storage, "product", productId);
    await this.access.requireProjectEditor(ctx, existing.projectId);
    await assertMembers(this.storage, existing.projectId, input.resourceIds, existing.resourceIds);
    const saved = await this.storage.transaction(async (tx) => {
      const current = await mustGet(tx, "product", productId);
      if (current.version !== input.version)
        throw new ConflictError("Product was changed by someone else");
      const configurations = input.configurations
        ? buildConfigurations(input.configurations, current.configurations, randomUUID)
        : current.configurations;
      const removed = removedConfigurationIds(current.configurations, configurations);
      for (const link of await tx.query("productLink", { productId }))
        if (link.configurationId !== null && removed.has(link.configurationId))
          await tx.save("productLink", touch(link, ctx, { configurationId: null }));
      const p = await tx.save(
        "product",
        touch(current, ctx, {
          ...(input.title !== undefined && { title: input.title }),
          ...(input.description !== undefined && { description: input.description }),
          ...(input.productType !== undefined && { productType: input.productType }),
          ...(input.source !== undefined && { source: input.source || DEFAULT_PRODUCT_SOURCE }),
          ...(input.resourceIds !== undefined && { resourceIds: input.resourceIds }),
          ...(input.progress !== undefined && { progress: input.progress }),
          configurations,
        }),
      );
      await this.audit.record(tx, ctx, {
        projectId: p.projectId,
        entityType: "product",
        entityId: p.id,
        action: "update",
        details: {
          title: p.title,
          removedConfigurations: [...removed],
          ...(input.progress !== undefined &&
            input.progress !== (current.progress ?? 0) && { progress: input.progress }),
        },
      });
      return p;
    });
    this.emit([saved.projectId], "product", saved.id, "update");
    return saved;
  }

  /** Delete a product with its links to WBS elements and tasks. */
  async delete(ctx: ServiceContext, productId: string): Promise<void> {
    const product = await mustGet(this.storage, "product", productId);
    await this.access.requireProjectEditor(ctx, product.projectId);
    const projectIds = new Set([product.projectId]);
    await this.storage.transaction(async (tx) => {
      for (const link of await tx.query("productLink", { productId })) {
        if (link.taskId) {
          const task = await tx.get("task", link.taskId);
          if (task) projectIds.add(task.projectId);
        }
        await tx.delete("productLink", link.id, link.version);
      }
      await tx.delete("product", product.id, product.version);
      await this.audit.record(tx, ctx, {
        projectId: product.projectId,
        entityType: "product",
        entityId: product.id,
        action: "delete",
        details: { title: product.title },
      });
    });
    this.emit(projectIds, "product", product.id, "delete");
  }

  /**
   * The project's products, each with a line per configuration identifier:
   * the tasks and WBS elements producing and using it, and its creation date
   * (the end of the producing task; a span when several tasks produce it).
   */
  async overview(ctx: ServiceContext, projectId: string): Promise<ProductOverview[]> {
    await this.access.require(ctx, projectId, null, "project.read");
    const products = (await this.storage.query("product", { projectId })).sort(byTitle);
    const links = await this.storage.query("productLink", { projectId });
    const resolve = await this.resolver(ctx, projectId);
    const usesOf = new Map<string, ProductUse[]>();
    for (const link of links) {
      const uses = usesOf.get(link.productId) ?? [];
      const target = await resolve(link);
      if (target) uses.push({ link, target });
      usesOf.set(link.productId, uses);
    }
    return products.map((product) => ({
      product,
      configurations: summarizeProduct(product, usesOf.get(product.id) ?? []),
    }));
  }

  /** Resolves link targets for display, with the WBS codes and plan names cached. */
  private async resolver(ctx: ServiceContext, projectId: string) {
    const codes = new Map<string, { wbsProjectId: string; wbsName: string; code: string }[]>();
    for (const wbs of masterFirst(await this.wbs.listWBSProjects(ctx, projectId)))
      for (const node of await this.wbs.getElementTree(ctx, wbs.id)) {
        const list = codes.get(node.id) ?? [];
        list.push({ wbsProjectId: wbs.id, wbsName: wbs.name, code: node.calculatedWBSCode });
        codes.set(node.id, list);
      }
    const plans = new Map<string, { name: string; readable: boolean }>();
    const planOf = async (projectId: string, planId: string) => {
      let plan = plans.get(planId);
      if (!plan) {
        plan = {
          name: (await this.storage.get("plan", planId))?.name ?? "",
          readable: await this.access.canDo(ctx, projectId, planId, "plan.read"),
        };
        plans.set(planId, plan);
      }
      return plan;
    };
    return async (link: ProductLink): Promise<ProductUseTarget | null> => {
      if (link.taskId) {
        const task = await this.storage.get("task", link.taskId);
        if (!task) return null;
        const plan = await planOf(task.projectId, task.planId);
        if (!plan.readable) return { kind: "hidden" };
        return {
          kind: "task",
          taskId: task.id,
          projectId: task.projectId,
          planId: task.planId,
          planName: plan.name,
          taskNumber: task.taskNumber,
          name: task.name,
          finish: taskFinish(task),
        };
      }
      const element = link.wbsElementId
        ? await this.storage.get("wbsElement", link.wbsElementId)
        : null;
      if (!element) return null;
      return {
        kind: "wbsElement",
        elementId: element.id,
        title: element.title,
        isWorkPackage: element.isWorkPackage,
        codes: codes.get(element.id) ?? [],
      };
    };
  }

  // --- links -----------------------------------------------------------------

  /** The products a task uses and produces. */
  async linksOfTask(ctx: ServiceContext, taskId: string): Promise<ProductLink[]> {
    const task = await mustGet(this.storage, "task", taskId);
    await this.access.require(ctx, task.projectId, task.planId, "plan.read");
    return this.storage.query("productLink", { taskId });
  }

  /** The products a WBS element uses and produces. */
  async linksOfElement(ctx: ServiceContext, elementId: string): Promise<ProductLink[]> {
    const element = await mustGet(this.storage, "wbsElement", elementId);
    await this.access.require(ctx, element.projectId, null, "project.read");
    return this.storage.query("productLink", { wbsElementId: elementId });
  }

  async addLink(
    ctx: ServiceContext,
    productId: string,
    raw: CreateProductLinkInput,
  ): Promise<ProductLink> {
    const input = createProductLinkInput.parse(raw);
    const product = await mustGet(this.storage, "product", productId);
    assertConfigurationOf(product, input.configurationId);
    const projectIds = await this.requireLinkEditor(ctx, product, input);
    const link: ProductLink = {
      ...newMeta(ctx),
      projectId: product.projectId,
      productId,
      configurationId: input.configurationId,
      direction: input.direction,
      wbsElementId: input.wbsElementId,
      taskId: input.taskId,
    };
    const saved = await this.storage.transaction(async (tx) => {
      const existing = await tx.query(
        "productLink",
        link.taskId ? { taskId: link.taskId } : { wbsElementId: link.wbsElementId },
      );
      assertNoDuplicateLink(existing, link);
      const l = await tx.save("productLink", link);
      await this.audit.record(tx, ctx, {
        projectId: auditProjectOf(projectIds),
        entityType: "productLink",
        entityId: l.id,
        action: "create",
        details: linkDetails(l, product),
      });
      return l;
    });
    this.emit(projectIds, "productLink", saved.id, "create");
    return saved;
  }

  /** Change a link's direction or configuration. */
  async updateLink(
    ctx: ServiceContext,
    linkId: string,
    input: UpdateProductLinkInput,
  ): Promise<ProductLink> {
    const existing = await mustGet(this.storage, "productLink", linkId);
    const product = await mustGet(this.storage, "product", existing.productId);
    const projectIds = await this.requireLinkEditor(ctx, product, existing);
    const saved = await this.storage.transaction(async (tx) => {
      const current = await mustGet(tx, "productLink", linkId);
      if (current.version !== input.version)
        throw new ConflictError("Product link was changed by someone else");
      const next = {
        ...current,
        ...(input.direction !== undefined && { direction: input.direction }),
        ...(input.configurationId !== undefined && { configurationId: input.configurationId }),
      };
      assertConfigurationOf(product, next.configurationId);
      const others = await tx.query(
        "productLink",
        next.taskId ? { taskId: next.taskId } : { wbsElementId: next.wbsElementId },
      );
      assertNoDuplicateLink(others, next);
      const l = await tx.save("productLink", touch(current, ctx, next));
      await this.audit.record(tx, ctx, {
        projectId: auditProjectOf(projectIds),
        entityType: "productLink",
        entityId: l.id,
        action: "update",
        details: linkDetails(l, product),
      });
      return l;
    });
    this.emit(projectIds, "productLink", saved.id, "update");
    return saved;
  }

  async removeLink(ctx: ServiceContext, linkId: string): Promise<void> {
    const link = await mustGet(this.storage, "productLink", linkId);
    const product = await mustGet(this.storage, "product", link.productId);
    const projectIds = await this.requireLinkEditor(ctx, product, link);
    await this.storage.transaction(async (tx) => {
      await tx.delete("productLink", link.id, link.version);
      await this.audit.record(tx, ctx, {
        projectId: auditProjectOf(projectIds),
        entityType: "productLink",
        entityId: link.id,
        action: "delete",
        details: linkDetails(link, product),
      });
    });
    this.emit(projectIds, "productLink", link.id, "delete");
  }

  /**
   * Who may link a product to a target: editors of the task's plan (a task in
   * the product's project tree, the product readable), or editors of the
   * project for a WBS element of the product's project. Returns the projects
   * to notify.
   */
  private async requireLinkEditor(
    ctx: ServiceContext,
    product: Product,
    target: { taskId: string | null; wbsElementId: string | null },
  ): Promise<string[]> {
    if (target.taskId) {
      const task = await mustGet(this.storage, "task", target.taskId);
      await this.access.require(ctx, task.projectId, task.planId, "plan.edit");
      await this.access.require(ctx, product.projectId, null, "project.read");
      if (task.projectId !== product.projectId) {
        const projects = new Map((await this.storage.query("project")).map((p) => [p.id, p]));
        if (rootProjectId(task.projectId, projects) !== rootProjectId(product.projectId, projects))
          throw new RuleViolationError(
            "A task can only use products of projects in its own project tree",
          );
      }
      return [product.projectId, task.projectId];
    }
    const element = await mustGet(this.storage, "wbsElement", target.wbsElementId ?? "");
    if (element.projectId !== product.projectId)
      throw new RuleViolationError("A WBS element can only use products of its own project");
    await this.access.requireProjectEditor(ctx, product.projectId);
    return [product.projectId];
  }

  // --- views -----------------------------------------------------------------

  async listViews(ctx: ServiceContext, projectId: string): Promise<ProductView[]> {
    await this.access.require(ctx, projectId, null, "project.read");
    return (await this.storage.query("productView", { projectId })).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
  }

  async getView(ctx: ServiceContext, viewId: string): Promise<ProductView> {
    const view = await mustGet(this.storage, "productView", viewId);
    await this.access.require(ctx, view.projectId, null, "project.read");
    return view;
  }

  async createView(
    ctx: ServiceContext,
    projectId: string,
    raw: CreateProductViewInput,
  ): Promise<ProductView> {
    const input = createProductViewInput.parse(raw);
    await mustGet(this.storage, "project", projectId);
    await this.access.requireProjectEditor(ctx, projectId);
    const view: ProductView = { ...newMeta(ctx), projectId, ...input };
    const saved = await this.storage.transaction(async (tx) => {
      const v = await tx.save("productView", view);
      await this.audit.record(tx, ctx, {
        projectId,
        entityType: "productView",
        entityId: v.id,
        action: "create",
        details: { name: v.name },
      });
      return v;
    });
    this.emit([projectId], "productView", saved.id, "create");
    return saved;
  }

  async updateView(
    ctx: ServiceContext,
    viewId: string,
    raw: UpdateProductViewInput,
  ): Promise<ProductView> {
    const input = updateProductViewInput.parse(raw);
    const existing = await mustGet(this.storage, "productView", viewId);
    await this.access.requireProjectEditor(ctx, existing.projectId);
    const saved = await this.storage.transaction(async (tx) => {
      const current = await mustGet(tx, "productView", viewId);
      if (current.version !== input.version)
        throw new ConflictError("Product view was changed by someone else");
      const { version: _v, ...changes } = input;
      const v = await tx.save(
        "productView",
        touch(current, ctx, {
          ...(changes.name !== undefined && { name: changes.name }),
          ...(changes.description !== undefined && { description: changes.description }),
          ...(changes.filter !== undefined && { filter: changes.filter }),
        }),
      );
      await this.audit.record(tx, ctx, {
        projectId: v.projectId,
        entityType: "productView",
        entityId: v.id,
        action: "update",
        details: { name: v.name },
      });
      return v;
    });
    this.emit([saved.projectId], "productView", saved.id, "update");
    return saved;
  }

  async deleteView(ctx: ServiceContext, viewId: string): Promise<void> {
    const view = await mustGet(this.storage, "productView", viewId);
    await this.access.requireProjectEditor(ctx, view.projectId);
    await this.storage.transaction(async (tx) => {
      await removeFromReports(tx, ctx.user.id, view.projectId, { viewId });
      await tx.delete("productView", view.id, view.version);
      await this.audit.record(tx, ctx, {
        projectId: view.projectId,
        entityType: "productView",
        entityId: view.id,
        action: "delete",
        details: { name: view.name },
      });
    });
    this.emit([view.projectId], "productView", view.id, "delete");
  }

  private emit(projectIds: Iterable<string>, entityType: string, entityId: string, action: string) {
    this.events.emit(perProject(projectIds, { entityType, entityId, action, planIds: [] }));
  }
}

/**
 * Remove the product links of deleted tasks or WBS elements, inside the
 * transaction of the delete. Returns how many were removed.
 */
export async function removeProductLinks(
  tx: StorageAdapter,
  target: { taskIds?: Iterable<string>; elementIds?: Iterable<string> },
): Promise<number> {
  let removed = 0;
  for (const taskId of target.taskIds ?? [])
    for (const l of await tx.query("productLink", { taskId })) {
      await tx.delete("productLink", l.id, l.version);
      removed++;
    }
  for (const wbsElementId of target.elementIds ?? [])
    for (const l of await tx.query("productLink", { wbsElementId })) {
      await tx.delete("productLink", l.id, l.version);
      removed++;
    }
  return removed;
}

/** A task link is logged in the task's project (last), so it is in the task's audit log. */
const auditProjectOf = (projectIds: string[]): string => projectIds[projectIds.length - 1]!;

const byTitle = (a: Product, b: Product) => a.title.localeCompare(b.title);

/** Audit details of a link; `itemId` puts task links in the task's audit log. */
function linkDetails(link: ProductLink, product: Product): Record<string, unknown> {
  const configuration = product.configurations.find((c) => c.id === link.configurationId);
  return {
    productId: product.id,
    productTitle: product.title,
    direction: link.direction,
    configuration: configuration?.identifier ?? null,
    ...(link.taskId ? { itemId: link.taskId } : { wbsElementId: link.wbsElementId }),
  };
}
