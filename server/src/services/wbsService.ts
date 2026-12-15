/**
 * WBS Service: Work Breakdown Structures, their elements and dependencies.
 *
 * A project can have several WBSes, each a different hierarchy over the same
 * work. Work packages belong to the project and are in every WBS; summary
 * elements belong to one WBS. Where an element sits in a WBS (parent, order)
 * is its placement there (`wbsPlacement`); its code follows from that and is
 * never stored. A new work package is placed where it was added and standalone
 * at the top level of every other WBS. One WBS of a project is the master: its
 * codes name the work packages outside a WBS.
 *
 * Reading needs project.read; changes need edit rights on the project's plans,
 * project-wide or on one plan (`AccessService.requireProjectEditor`).
 */

import type {
  CreateWBSDependencyInput,
  CreateWBSElementInput,
  CreateWBSProjectInput,
  Task,
  TaskWorkPackageLinks,
  UUID,
  UpdateWBSDependencyInput,
  UpdateWBSElementInput,
  UpdateWBSProjectInput,
  WBSDeleteCascadeInfo,
  WBSDependency,
  WBSElement,
  WBSNode,
  WBSPlacement,
  WBSProject,
  WorkPackage,
  WorkPackageTask,
  WorkPackageTasks,
  WorkPackageUsage,
} from "@planning/shared";
import { masterFirst } from "@planning/shared";
import { ConflictError, ValidationError } from "../domain/errors.js";
import { assertMoveKeepsDependencies, assertWBSDependency } from "../domain/wbsDependencies.js";
import {
  assertParent,
  buildNodes,
  byCreation,
  descendants,
  siblingsWith,
} from "../domain/wbsTree.js";
import { taskFinish } from "../domain/products.js";
import type { StorageAdapter } from "../storage/StorageAdapter.js";
import type { AccessService } from "./AccessService.js";
import type { AuditService } from "./AuditService.js";
import type { EventBus } from "./events.js";
import { removeProductLinks } from "./ProductService.js";
import { removeFromReports } from "./reports/ReportService.js";
import { assertMembers } from "./resources.js";
import { type ServiceContext, mustGet, timeOrderedId } from "./support.js";

export class WBSService {
  constructor(
    private storage: StorageAdapter,
    private access: AccessService,
    private auditService: AuditService,
    private events?: EventBus,
  ) {}

  /** Live update for the project's workspaces (WBS panels, activity networks, top bar). */
  private emit(
    projectId: UUID,
    entityType: "wbsProject" | "wbsElement" | "wbsDependency",
    entityId: UUID,
    action: string,
  ): void {
    this.events?.emit({ projectId, entityType, entityId, action, planIds: [] });
  }

  /** The WBS, if the user may read its project. */
  private async readable(ctx: ServiceContext, wbsProjectId: UUID): Promise<WBSProject> {
    const wbs = await mustWBS(this.storage, wbsProjectId);
    await this.access.require(ctx, wbs.projectId, null, "project.read");
    return wbs;
  }

  /** The WBS, if the user may change it. */
  private async editable(ctx: ServiceContext, wbsProjectId: UUID): Promise<WBSProject> {
    const wbs = await mustWBS(this.storage, wbsProjectId);
    await this.access.requireProjectEditor(ctx, wbs.projectId);
    return wbs;
  }

  // ============================================================================
  // WBS projects
  // ============================================================================

  async createWBSProject(
    ctx: ServiceContext,
    projectId: UUID,
    input: CreateWBSProjectInput,
  ): Promise<WBSProject> {
    await this.access.requireProjectEditor(ctx, projectId);
    const userId = ctx.user.id;
    const saved = await this.storage.transaction(async (tx) => {
      const now = new Date().toISOString();
      const others = await tx.query("wbsProject", { projectId });
      const wbs = await tx.save("wbsProject", {
        id: crypto.randomUUID(),
        version: 0,
        createdAt: now,
        createdBy: userId,
        updatedAt: now,
        updatedBy: userId,
        projectId,
        name: input.name,
        description: input.description || "",
        projectNumber: input.projectNumber,
        sortOrder: 0,
        isMaster: others.length === 0,
      });
      // Every work package of the project is in the new WBS, standalone at the top level.
      const packages = byCreation(
        (await tx.query("wbsElement", { projectId })).filter((e) => e.isWorkPackage),
      );
      for (const [i, wp] of packages.entries())
        await tx.save("wbsPlacement", newPlacement(wbs, wp.id, null, i + 1, userId));
      await this.auditService.record(tx, ctx, {
        projectId,
        entityType: "wbsProject",
        entityId: wbs.id,
        action: "create_wbs_project",
        details: { name: wbs.name, projectNumber: wbs.projectNumber, isMaster: wbs.isMaster },
      });
      return wbs;
    });
    this.emit(saved.projectId, "wbsProject", saved.id, "create");
    return saved;
  }

  async getWBSProject(ctx: ServiceContext, id: UUID): Promise<WBSProject | null> {
    const wbs = await this.storage.get("wbsProject", id);
    if (wbs) await this.access.require(ctx, wbs.projectId, null, "project.read");
    return wbs;
  }

  async updateWBSProject(
    ctx: ServiceContext,
    id: UUID,
    input: UpdateWBSProjectInput,
  ): Promise<WBSProject> {
    await this.editable(ctx, id);
    const userId = ctx.user.id;
    const { saved, replaced } = await this.storage.transaction(async (tx) => {
      const existing = await mustWBS(tx, id);
      if (input.isMaster === false && existing.isMaster)
        throw new ValidationError(
          "A project always has a master WBS: make another WBS the master instead",
        );
      const now = new Date().toISOString();
      const replaced = input.isMaster
        ? (await tx.query("wbsProject", { projectId: existing.projectId })).filter(
            (w) => w.isMaster && w.id !== id,
          )
        : [];
      for (const w of replaced)
        await tx.save("wbsProject", { ...w, isMaster: false, updatedAt: now, updatedBy: userId });
      const saved = await tx.save("wbsProject", {
        ...existing,
        name: input.name ?? existing.name,
        description: input.description ?? existing.description,
        projectNumber: input.projectNumber ?? existing.projectNumber,
        sortOrder: input.sortOrder ?? existing.sortOrder,
        isMaster: input.isMaster ?? existing.isMaster,
        // The client's version, so a concurrent change fails with ConflictError.
        version: input.version,
        updatedAt: now,
        updatedBy: userId,
      });
      const { version: _, ...changes } = input;
      await this.auditService.record(tx, ctx, {
        projectId: saved.projectId,
        entityType: "wbsProject",
        entityId: id,
        action: "update_wbs_project",
        details: { name: saved.name, changes, replacedMasterIds: replaced.map((w) => w.id) },
      });
      return { saved, replaced };
    });
    for (const w of [...replaced, saved]) this.emit(w.projectId, "wbsProject", w.id, "update");
    return saved;
  }

  /**
   * Delete a WBS: its summary elements, its placements, its own dependencies
   * and activity networks. Work packages stay: they are in the other WBSes. If
   * it was the master, the first created of the others becomes the master.
   */
  async deleteWBSProject(ctx: ServiceContext, id: UUID): Promise<WBSDeleteCascadeInfo> {
    const userId = ctx.user.id;
    const wbs = await this.editable(ctx, id);
    const cascade = emptyCascade();
    await this.storage.transaction(async (tx) => {
      const removed = new Set<UUID>();
      const summaries = (await tx.query("wbsElement", { wbsProjectId: id })).filter(
        (e) => !e.isWorkPackage,
      );
      cascade.removedProductLinks = await removeProductLinks(tx, {
        elementIds: summaries.map((s) => s.id),
      });
      for (const s of summaries) {
        cascade.removedLinks += await deleteDependenciesOf(tx, s.id, removed);
        await tx.delete("wbsElement", s.id, s.version);
        cascade.deletedElements += 1;
      }
      for (const p of await tx.query("wbsPlacement", { wbsProjectId: id }))
        await tx.delete("wbsPlacement", p.id, p.version);
      for (const d of await tx.query("wbsDependency", { wbsProjectId: id }))
        if (!removed.has(d.id)) {
          await tx.delete("wbsDependency", d.id, d.version);
          cascade.removedLinks += 1;
        }
      for (const n of await tx.query("activityNetwork", { wbsProjectId: id })) {
        await removeFromReports(tx, userId, wbs.projectId, { activityNetworkId: n.id });
        await tx.delete("activityNetwork", n.id, n.version);
      }
      await removeFromReports(tx, userId, wbs.projectId, { wbsProjectId: id });
      await tx.delete("wbsProject", wbs.id, wbs.version);
      await ensureMaster(tx, wbs.projectId);
      await this.auditService.record(tx, ctx, {
        projectId: wbs.projectId,
        entityType: "wbsProject",
        entityId: id,
        action: "delete_wbs_project",
        details: { name: wbs.name, ...cascade },
      });
    });
    this.emit(wbs.projectId, "wbsProject", wbs.id, "delete");
    return cascade;
  }

  async listWBSProjects(ctx: ServiceContext, projectId: UUID): Promise<WBSProject[]> {
    await this.access.require(ctx, projectId, null, "project.read");
    return this.storage.query("wbsProject", { projectId });
  }

  // ============================================================================
  // Elements
  // ============================================================================

  /**
   * The nodes of one WBS: its summary elements and every work package of the
   * project, at their placements there. The tree follows from `parentId`.
   */
  async getElementTree(ctx: ServiceContext, wbsProjectId: UUID): Promise<WBSNode[]> {
    return nodesWithMaster(this.storage, await this.readable(ctx, wbsProjectId));
  }

  async getElement(ctx: ServiceContext, id: UUID): Promise<WBSElement | null> {
    const element = await this.storage.get("wbsElement", id);
    if (element) await this.access.require(ctx, element.projectId, null, "project.read");
    return element;
  }

  /**
   * Where an element is, with its code there: in its own WBS for a summary
   * element, in every WBS for a work package (the master first).
   */
  async getPlacements(ctx: ServiceContext, elementId: UUID): Promise<WBSNode[]> {
    const element = await this.getElement(ctx, elementId);
    if (!element) return [];
    const result: WBSNode[] = [];
    for (const wbs of masterFirst(await this.listWBSProjects(ctx, element.projectId))) {
      if (element.wbsProjectId && element.wbsProjectId !== wbs.id) continue;
      const node = (await this.getElementTree(ctx, wbs.id)).find((n) => n.id === elementId);
      if (node) result.push(node);
    }
    return result;
  }

  /** The project's work packages (shared by all its WBSes), in the order and with the codes of the master WBS. */
  async listWorkPackages(ctx: ServiceContext, projectId: UUID): Promise<WorkPackage[]> {
    await this.access.require(ctx, projectId, null, "project.read");
    const packages = byCreation(
      (await this.storage.query("wbsElement", { projectId })).filter((e) => e.isWorkPackage),
    );
    const codes = await masterCodes(this.storage, projectId);
    const order = [...codes.keys()];
    return packages
      .map((e) => ({ ...e, wbsCode: codes.get(e.id) ?? null }))
      .sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  }

  /**
   * What each of the project's work packages is used by: product links (input,
   * output) and linked tasks in any plan, also plans the user cannot read (as
   * `tasksOfWorkPackage` counts them). Keyed by work package id.
   */
  async workPackageUsage(
    ctx: ServiceContext,
    projectId: UUID,
  ): Promise<Record<UUID, WorkPackageUsage>> {
    await this.access.require(ctx, projectId, null, "project.read");
    const usage: Record<UUID, WorkPackageUsage> = {};
    for (const e of await this.storage.query("wbsElement", { projectId }))
      if (e.isWorkPackage) usage[e.id] = { inputProducts: 0, outputProducts: 0, tasks: 0 };
    // A WBS element links only products of its own project.
    for (const link of await this.storage.query("productLink", { projectId })) {
      const u = link.wbsElementId ? usage[link.wbsElementId] : undefined;
      if (!u) continue;
      if (link.direction === "INPUT") u.inputProducts++;
      else u.outputProducts++;
    }
    // Tasks of any project may be linked, so they are found per work package.
    for (const [id, u] of Object.entries(usage))
      u.tasks = (await this.storage.query("task", { wbsWorkPackageId: id })).length;
    return usage;
  }

  /**
   * The tasks linked to a work package, in any plan. Those in plans the user
   * cannot read are only counted. A summary element has none.
   */
  async tasksOfWorkPackage(ctx: ServiceContext, elementId: UUID): Promise<WorkPackageTasks> {
    const element = await mustGet(this.storage, "wbsElement", elementId);
    await this.access.require(ctx, element.projectId, null, "project.read");
    const linked = await this.storage.query("task", { wbsWorkPackageId: elementId });
    const tasks = (await this.readableTasks(ctx, linked)).map((r) => r.shown);
    return { tasks, hidden: linked.length - tasks.length };
  }

  /**
   * The connections between tasks and work packages that concern a project: the
   * task or the work package belongs to it. Optionally of one plan, task and/or
   * work package.
   */
  async listTaskLinks(
    ctx: ServiceContext,
    projectId: UUID,
    filter: { planId?: UUID; taskId?: UUID; workPackageId?: UUID } = {},
  ): Promise<TaskWorkPackageLinks> {
    await this.access.require(ctx, projectId, null, "project.read");
    const { planId, taskId, workPackageId } = filter;
    // An unknown id is an error, not an empty list.
    const task = taskId ? await mustGet(this.storage, "task", taskId) : null;
    if (planId) await mustGet(this.storage, "plan", planId);
    if (workPackageId) await mustGet(this.storage, "wbsElement", workPackageId);

    const own = new Set(
      (await this.storage.query("wbsElement", { projectId }))
        .filter((e) => e.isWorkPackage)
        .map((e) => e.id),
    );
    const candidates: Task[] = [];
    if (task) candidates.push(task);
    else if (workPackageId)
      candidates.push(...(await this.storage.query("task", { wbsWorkPackageId: workPackageId })));
    else if (planId) candidates.push(...(await this.storage.query("task", { planId })));
    else {
      candidates.push(...(await this.storage.query("task", { projectId })));
      // Tasks of other projects linked to this one's work packages.
      for (const id of own)
        for (const t of await this.storage.query("task", { wbsWorkPackageId: id }))
          if (t.projectId !== projectId) candidates.push(t);
    }
    const linked = candidates.filter(
      (t) =>
        t.wbsWorkPackageId &&
        (t.projectId === projectId || own.has(t.wbsWorkPackageId)) &&
        (!planId || t.planId === planId) &&
        (!workPackageId || t.wbsWorkPackageId === workPackageId),
    );

    const readable = await this.readableTasks(ctx, linked);
    const packages = new Map<UUID, { title: string; code: string | null } | null>();
    const codes = new Map<UUID, Map<UUID, string>>();
    const links: TaskWorkPackageLinks["links"] = [];
    for (const { task: t, shown } of readable) {
      const id = t.wbsWorkPackageId!;
      if (!packages.has(id)) {
        const element = await this.storage.get("wbsElement", id);
        if (element && (await this.access.canDo(ctx, element.projectId, null, "project.read"))) {
          if (!codes.has(element.projectId))
            codes.set(element.projectId, await masterCodes(this.storage, element.projectId));
          const code = codes.get(element.projectId)!.get(id) ?? null;
          packages.set(id, { title: element.title, code });
        } else packages.set(id, null);
      }
      const work = packages.get(id);
      links.push({
        ...shown,
        workPackageId: id,
        workPackageTitle: work?.title ?? null,
        workPackageCode: work?.code ?? null,
      });
    }
    return { links, hidden: linked.length - readable.length };
  }

  /** The tasks in plans the user can read, for display, by start. */
  private async readableTasks(
    ctx: ServiceContext,
    tasks: Task[],
  ): Promise<{ task: Task; shown: WorkPackageTask }[]> {
    /** Plan names; null for a plan the user cannot read. */
    const planNames = new Map<UUID, string | null>();
    const result: { task: Task; shown: WorkPackageTask }[] = [];
    for (const task of tasks) {
      if (!planNames.has(task.planId)) {
        const readable = await this.access.canDo(ctx, task.projectId, task.planId, "plan.read");
        const plan = readable ? await this.storage.get("plan", task.planId) : null;
        planNames.set(task.planId, plan?.name ?? null);
      }
      const planName = planNames.get(task.planId) ?? null;
      if (planName === null) continue;
      const shown = {
        taskId: task.id,
        projectId: task.projectId,
        planId: task.planId,
        planName,
        taskNumber: task.taskNumber,
        name: task.name,
        start: task.start,
        finish: taskFinish(task),
      };
      result.push({ task, shown });
    }
    return result.sort(
      (a, b) => a.task.start.localeCompare(b.task.start) || a.task.name.localeCompare(b.task.name),
    );
  }

  /**
   * A new element in WBS `wbsProjectId`, under `parentId` (a summary element of
   * that WBS) or at the top level, at place `sortOrder` or last. A work package is
   * also added to every other WBS of the project, last at the top level.
   */
  async createElement(
    ctx: ServiceContext,
    wbsProjectId: UUID,
    input: CreateWBSElementInput,
  ): Promise<WBSNode> {
    await this.editable(ctx, wbsProjectId);
    const userId = ctx.user.id;
    const node = await this.storage.transaction(async (tx) => {
      const wbs = await mustWBS(tx, wbsProjectId);
      const nodes = await nodesOf(tx, wbs);
      const parentId = input.parentId ?? null;
      assertParent(nodes, parentId, null);
      const isWorkPackage = input.isWorkPackage ?? true;
      const now = new Date().toISOString();
      const element = await tx.save("wbsElement", {
        // Time-ordered: work packages created in one millisecond keep their order.
        id: timeOrderedId(),
        version: 0,
        createdAt: now,
        createdBy: userId,
        updatedAt: now,
        updatedBy: userId,
        projectId: wbs.projectId,
        wbsProjectId: isWorkPackage ? null : wbs.id,
        title: input.title,
        description: input.description || "",
        isWorkPackage,
      });
      const order = siblingsWith(nodes, parentId, element.id, input.sortOrder);
      await saveOrder(tx, wbs, parentId, order, userId);
      if (isWorkPackage)
        for (const other of await tx.query("wbsProject", { projectId: wbs.projectId }))
          if (other.id !== wbs.id)
            await saveOrder(
              tx,
              other,
              null,
              siblingsWith(await nodesOf(tx, other), null, element.id),
              userId,
            );
      await this.auditService.record(tx, ctx, {
        projectId: wbs.projectId,
        entityType: "wbsElement",
        entityId: element.id,
        action: "create_wbs_element",
        details: { title: element.title, isWorkPackage },
      });
      return mustNode(tx, wbs, element.id);
    });
    this.emit(node.projectId, "wbsElement", node.id, "create");
    return node;
  }

  /**
   * Change an element's content (title, description) and/or its placement in
   * one WBS (parent, order). The WBS is `input.wbsProjectId`, by default a
   * summary element's own WBS or, for a work package, the project's master.
   * Codes follow from the places, so a move can change others' codes too.
   */
  async updateElement(
    ctx: ServiceContext,
    id: UUID,
    input: UpdateWBSElementInput,
  ): Promise<WBSNode> {
    const existing = await this.storage.get("wbsElement", id);
    if (!existing) throw new ValidationError("Element not found", "not_found");
    await this.access.requireProjectEditor(ctx, existing.projectId);
    if (input.resourceIds !== undefined && !existing.isWorkPackage)
      throw new ValidationError("Resources are assigned to work packages");
    await assertMembers(this.storage, existing.projectId, input.resourceIds, existing.resourceIds);
    const userId = ctx.user.id;
    const node = await this.storage.transaction(async (tx) => {
      const element = await tx.get("wbsElement", id);
      if (!element) throw new ValidationError("Element not found", "not_found");
      if (
        !element.isWorkPackage &&
        input.wbsProjectId &&
        input.wbsProjectId !== element.wbsProjectId
      )
        throw new ValidationError("A summary element is only in its own WBS");
      const wbsId =
        input.wbsProjectId ?? element.wbsProjectId ?? (await masterOf(tx, element.projectId))?.id;
      if (!wbsId) throw new ValidationError("The project has no WBS");
      const wbs = await mustWBS(tx, wbsId);
      const nodes = await nodesOf(tx, wbs);
      const current = nodes.find((n) => n.id === id);
      if (!current) throw new ValidationError("The element is not in this WBS");

      if (input.progress !== undefined && !element.isWorkPackage)
        throw new ValidationError(
          "A summary element's progress follows the work packages below it",
        );
      if (
        input.title !== undefined ||
        input.description !== undefined ||
        input.progress !== undefined ||
        input.resourceIds !== undefined
      )
        await tx.save("wbsElement", {
          ...element,
          title: input.title ?? element.title,
          description: input.description ?? element.description,
          ...(input.progress !== undefined && { progress: input.progress }),
          ...(input.resourceIds !== undefined && { resourceIds: input.resourceIds }),
          version: input.version,
          updatedAt: new Date().toISOString(),
          updatedBy: userId,
        });

      if (input.parentId !== undefined || input.sortOrder !== undefined) {
        if (
          input.placementVersion !== undefined &&
          input.placementVersion !== current.placementVersion
        )
          throw new ConflictError("The element has been moved by someone else");
        const parentId = input.parentId !== undefined ? input.parentId : current.parentId;
        const moved = parentId !== current.parentId;
        if (moved) {
          assertParent(nodes, parentId, id);
          const after = nodes.map((n) => (n.id === id ? { ...n, parentId } : n));
          assertMoveKeepsDependencies(after, await visibleDependencies(tx, wbs));
        }
        const place = input.sortOrder ?? (moved ? undefined : current.sortOrder);
        await saveOrder(tx, wbs, parentId, siblingsWith(nodes, parentId, id, place), userId);
      }
      const { version: _v, placementVersion: _p, wbsProjectId: _w, ...changes } = input;
      if (Object.values(changes).some((v) => v !== undefined))
        await this.auditService.record(tx, ctx, {
          projectId: element.projectId,
          entityType: "wbsElement",
          entityId: id,
          action: "update_wbs_element",
          details: { title: input.title ?? element.title, wbsProjectId: wbs.id, changes },
        });
      return mustNode(tx, wbs, id);
    });
    this.emit(node.projectId, "wbsElement", node.id, "update");
    return node;
  }

  /** Set a work package's percent done (summary elements roll it up). */
  async setElementProgress(ctx: ServiceContext, id: UUID, progress: number): Promise<WBSNode> {
    const element = await this.storage.get("wbsElement", id);
    if (!element) throw new ValidationError("Element not found", "not_found");
    return this.updateElement(ctx, id, { version: element.version, progress });
  }

  /**
   * Delete an element. A work package goes from every WBS: its placements, task
   * links and dependencies are removed. A summary element is deleted with the
   * summary elements below it; the work packages below it stay and become
   * standalone at the top level of its WBS.
   */
  async deleteElement(ctx: ServiceContext, id: UUID): Promise<WBSDeleteCascadeInfo> {
    const userId = ctx.user.id;
    const element = await this.storage.get("wbsElement", id);
    if (!element) throw new ValidationError("Element not found", "not_found");
    await this.access.requireProjectEditor(ctx, element.projectId);
    const cascade = emptyCascade();
    await this.storage.transaction(async (tx) => {
      const removed = new Set<UUID>();
      const log = () =>
        this.auditService.record(tx, ctx, {
          projectId: element.projectId,
          entityType: "wbsElement",
          entityId: id,
          action: "delete_wbs_element",
          details: {
            title: element.title,
            isWorkPackage: element.isWorkPackage,
            // Lets metrics count the element over time (domain/metrics.ts).
            createdAt: element.createdAt,
            ...cascade,
          },
        });
      if (element.isWorkPackage) {
        for (const p of await tx.query("wbsPlacement", { elementId: id }))
          await tx.delete("wbsPlacement", p.id, p.version);
        for (const task of await tx.query("task", { wbsWorkPackageId: id })) {
          await tx.save("task", { ...task, wbsWorkPackageId: null });
          cascade.removedTaskLinks += 1;
        }
        cascade.removedLinks += await deleteDependenciesOf(tx, id, removed);
        cascade.removedProductLinks = await removeProductLinks(tx, { elementIds: [id] });
        await tx.delete("wbsElement", id, element.version);
        cascade.deletedElements = 1;
        await log();
        return;
      }
      const wbs = await mustWBS(tx, element.wbsProjectId!);
      const nodes = await nodesOf(tx, wbs);
      const below = descendants(nodes, id);
      const doomed = [nodes.find((n) => n.id === id)!, ...below.filter((n) => !n.isWorkPackage)];
      const lifted = nodes.filter((n) => n.isWorkPackage && below.includes(n));
      const placements = await tx.query("wbsPlacement", { wbsProjectId: wbs.id });
      cascade.removedProductLinks = await removeProductLinks(tx, {
        elementIds: doomed.map((n) => n.id),
      });
      for (const n of doomed) {
        cascade.removedLinks += await deleteDependenciesOf(tx, n.id, removed);
        const p = placements.find((x) => x.elementId === n.id);
        if (p) await tx.delete("wbsPlacement", p.id, p.version);
        const e = await tx.get("wbsElement", n.id);
        if (e) await tx.delete("wbsElement", e.id, e.version);
        cascade.deletedElements += 1;
      }
      // The work packages below become standalone, last at the top level.
      const gone = new Set(doomed.map((n) => n.id));
      const top = nodes.filter((n) => n.parentId === null && !gone.has(n.id));
      await saveOrder(
        tx,
        wbs,
        null,
        [...top, ...lifted].map((n) => n.id),
        userId,
      );
      cascade.liftedWorkPackages = lifted.length;
      await log();
    });
    this.emit(element.projectId, "wbsElement", id, "delete");
    return cascade;
  }

  // ============================================================================
  // Dependencies (shown by the WBSes and their activity networks)
  // ============================================================================

  /** The dependencies shown in a WBS: the project's (between work packages) and the WBS's own. */
  async listDependencies(ctx: ServiceContext, wbsProjectId: UUID): Promise<WBSDependency[]> {
    return visibleDependencies(this.storage, await this.readable(ctx, wbsProjectId));
  }

  /** Add a dependency between two elements shown in WBS `wbsProjectId`. */
  async addDependency(
    ctx: ServiceContext,
    wbsProjectId: UUID,
    input: CreateWBSDependencyInput,
  ): Promise<WBSDependency> {
    await this.editable(ctx, wbsProjectId);
    const userId = ctx.user.id;
    const saved = await this.storage.transaction(async (tx) => {
      const { wbs, nodes, all } = await dependencyContext(tx, wbsProjectId);
      const saved = await saveDependency(tx, wbs, nodes, all, input, userId);
      await this.logDependency(tx, ctx, saved, "create_wbs_dependency");
      return saved;
    });
    this.emit(saved.projectId, "wbsDependency", saved.id, "create");
    return saved;
  }

  /**
   * Link elements in the given order with Finish-to-Start dependencies, each to
   * the next, in one transaction. Pairs that are already linked are skipped.
   */
  async linkElements(
    ctx: ServiceContext,
    wbsProjectId: UUID,
    elementIds: UUID[],
  ): Promise<WBSDependency[]> {
    await this.editable(ctx, wbsProjectId);
    const userId = ctx.user.id;
    const created = await this.storage.transaction(async (tx) => {
      const { wbs, nodes, all } = await dependencyContext(tx, wbsProjectId);
      const result: WBSDependency[] = [];
      for (let i = 0; i + 1 < elementIds.length; i++) {
        const [fromElementId, toElementId] = [elementIds[i]!, elementIds[i + 1]!];
        if (all.some((d) => d.fromElementId === fromElementId && d.toElementId === toElementId))
          continue;
        const saved = await saveDependency(
          tx,
          wbs,
          nodes,
          all,
          { fromElementId, toElementId, linkType: "FS" },
          userId,
        );
        await this.logDependency(tx, ctx, saved, "create_wbs_dependency");
        all.push(saved);
        result.push(saved);
      }
      return result;
    });
    for (const d of created) this.emit(d.projectId, "wbsDependency", d.id, "create");
    return created;
  }

  async updateDependency(
    ctx: ServiceContext,
    id: UUID,
    input: UpdateWBSDependencyInput,
  ): Promise<WBSDependency> {
    const userId = ctx.user.id;
    const existing = await this.storage.get("wbsDependency", id);
    if (!existing) throw new ValidationError("Dependency not found", "not_found");
    await this.access.requireProjectEditor(ctx, existing.projectId);
    const saved = await this.storage.transaction(async (tx) => {
      const saved = await tx.save("wbsDependency", {
        ...existing,
        linkType: input.linkType ?? existing.linkType,
        lagValue: input.lagValue ?? existing.lagValue,
        lagUnit: input.lagUnit ?? existing.lagUnit,
        version: input.version,
        updatedAt: new Date().toISOString(),
        updatedBy: userId,
      });
      await this.logDependency(tx, ctx, saved, "update_wbs_dependency");
      return saved;
    });
    this.emit(saved.projectId, "wbsDependency", saved.id, "update");
    return saved;
  }

  async deleteDependency(ctx: ServiceContext, id: UUID): Promise<void> {
    const existing = await this.storage.get("wbsDependency", id);
    if (!existing) throw new ValidationError("Dependency not found", "not_found");
    await this.access.requireProjectEditor(ctx, existing.projectId);
    await this.storage.transaction(async (tx) => {
      await tx.delete("wbsDependency", id, existing.version);
      await this.logDependency(tx, ctx, existing, "delete_wbs_dependency");
    });
    this.emit(existing.projectId, "wbsDependency", id, "delete");
  }

  /** Log a dependency change, with the elements' titles: they may be deleted later. */
  private async logDependency(
    tx: StorageAdapter,
    ctx: ServiceContext,
    d: WBSDependency,
    action: "create_wbs_dependency" | "update_wbs_dependency" | "delete_wbs_dependency",
  ): Promise<void> {
    const titleOf = async (id: UUID) => (await tx.get("wbsElement", id))?.title ?? "";
    await this.auditService.record(tx, ctx, {
      projectId: d.projectId,
      entityType: "wbsDependency",
      entityId: d.id,
      action,
      details: {
        fromElementId: d.fromElementId,
        toElementId: d.toElementId,
        fromTitle: await titleOf(d.fromElementId),
        toTitle: await titleOf(d.toElementId),
        linkType: d.linkType,
        ...(d.lagValue !== undefined ? { lagValue: d.lagValue, lagUnit: d.lagUnit ?? "d" } : {}),
      },
    });
  }

  // ============================================================================
  // One-off conversions of stored data (idempotent; run at startup)
  // ============================================================================

  /**
   * Links stored per activity network (before dependencies belonged to the WBS)
   * become dependencies. Duplicates and links to missing elements are dropped;
   * `convertToPlacements` then gives the rest their scope.
   */
  async convertNetworkLinks(): Promise<number> {
    return this.storage.transaction(async (tx) => {
      let converted = 0;
      for (const link of await tx.query("activityNetworkLink", {})) {
        const from = await tx.get("wbsElement", link.fromWorkPackageId);
        const to = await tx.get("wbsElement", link.toWorkPackageId);
        const existing = from
          ? await tx.query("wbsDependency", { fromElementId: link.fromWorkPackageId })
          : [];
        if (
          from &&
          to &&
          from.id !== to.id &&
          from.projectId === to.projectId &&
          !existing.some((d) => d.toElementId === to.id)
        ) {
          await tx.save("wbsDependency", {
            id: crypto.randomUUID(),
            version: 0,
            createdAt: link.createdAt,
            createdBy: link.createdBy,
            updatedAt: link.updatedAt,
            updatedBy: link.updatedBy,
            projectId: from.projectId,
            wbsProjectId: from.wbsProjectId,
            fromElementId: from.id,
            toElementId: to.id,
            linkType: link.linkType,
            ...(link.lagValue !== undefined ? { lagValue: link.lagValue } : {}),
            ...(link.lagUnit !== undefined ? { lagUnit: link.lagUnit } : {}),
          });
          converted++;
        }
        await tx.delete("activityNetworkLink", link.id, link.version);
      }
      return converted;
    });
  }

  /**
   * Elements stored before placements (their parent and code on the element)
   * get a placement in their WBS. Elements with sub-elements become summary
   * elements; the others become work packages, shared by every WBS of the
   * project (standalone at the top level of the other WBSes), and dependencies
   * between two work packages become project-wide. Returns the number converted.
   */
  async convertToPlacements(): Promise<number> {
    return this.storage.transaction(async (tx) => {
      const legacy = (await tx.query("wbsElement", {})).filter((e) => e.code !== undefined);
      if (legacy.length === 0) return 0;
      const placementsOf = new Map<UUID, WBSPlacement[]>();
      const placementsIn = async (wbsId: UUID) => {
        let list = placementsOf.get(wbsId);
        if (!list)
          placementsOf.set(wbsId, (list = await tx.query("wbsPlacement", { wbsProjectId: wbsId })));
        return list;
      };
      const packages: WBSElement[] = [];
      /** A converted work package's old full code: the order it gets in the other WBSes. */
      const oldCode = new Map(legacy.map((e) => [e.id, e.calculatedWBSCode ?? e.code ?? ""]));
      for (const e of byCreation(legacy)) {
        const wbs = e.wbsProjectId ? await tx.get("wbsProject", e.wbsProjectId) : null;
        const isWorkPackage = !legacy.some((c) => c.parentId === e.id);
        const { parentId, code, calculatedWBSCode: _c, sortOrder, wbsIndex: _i, ...rest } = e;
        const element = await tx.save("wbsElement", {
          ...rest,
          projectId: wbs?.projectId ?? e.projectId,
          wbsProjectId: isWorkPackage ? null : e.wbsProjectId,
          isWorkPackage,
        });
        if (isWorkPackage) packages.push(element);
        if (!wbs) continue;
        const placement = await tx.save("wbsPlacement", {
          ...newPlacement(wbs, e.id, parentId ?? null, sortOrder ?? 0, e.updatedBy),
          code: code!,
        });
        (await placementsIn(wbs.id)).push(placement);
      }
      packages.sort((a, b) =>
        oldCode.get(a.id)!.localeCompare(oldCode.get(b.id)!, undefined, { numeric: true }),
      );
      for (const wp of packages)
        for (const wbs of await tx.query("wbsProject", { projectId: wp.projectId })) {
          const list = await placementsIn(wbs.id);
          if (list.some((p) => p.elementId === wp.id)) continue;
          const top = list.filter((p) => p.parentId === null).map((p) => p.sortOrder);
          const last = Math.max(0, ...top);
          list.push(
            await tx.save("wbsPlacement", newPlacement(wbs, wp.id, null, last + 1, wp.updatedBy)),
          );
        }
      const isPackage = new Set(packages.map((p) => p.id));
      for (const projectId of new Set(packages.map((p) => p.projectId)))
        for (const d of await tx.query("wbsDependency", { projectId }))
          if (d.wbsProjectId && isPackage.has(d.fromElementId) && isPackage.has(d.toElementId))
            await tx.save("wbsDependency", { ...d, wbsProjectId: null });
      return legacy.length;
    });
  }

  /** Projects from before there was a master WBS: the first created becomes it. Returns how many. */
  async chooseMasters(): Promise<number> {
    return this.storage.transaction(async (tx) => {
      let chosen = 0;
      const projects = new Set((await tx.query("wbsProject", {})).map((w) => w.projectId));
      for (const projectId of projects) if (await ensureMaster(tx, projectId)) chosen++;
      return chosen;
    });
  }
}

// ============================================================================
// Helpers (inside a transaction, only `tx` is used)
// ============================================================================

async function mustWBS(tx: StorageAdapter, id: UUID): Promise<WBSProject> {
  const wbs = await tx.get("wbsProject", id);
  if (!wbs) throw new ValidationError("WBS project not found", "not_found");
  return wbs;
}

/** The project's master WBS (the first created, should none be marked); undefined without a WBS. */
async function masterOf(tx: StorageAdapter, projectId: UUID): Promise<WBSProject | undefined> {
  const all = byCreation(await tx.query("wbsProject", { projectId }));
  return all.find((w) => w.isMaster) ?? all[0];
}

/** Make the project's first created WBS the master if it has none; whether that was needed. */
async function ensureMaster(tx: StorageAdapter, projectId: UUID): Promise<boolean> {
  const master = await masterOf(tx, projectId);
  if (!master || master.isMaster) return false;
  await tx.save("wbsProject", { ...master, isMaster: true });
  return true;
}

/** Each element's code in the project's master WBS, in WBS order. */
async function masterCodes(tx: StorageAdapter, projectId: UUID): Promise<Map<UUID, string>> {
  const master = await masterOf(tx, projectId);
  const nodes = master ? await nodesOf(tx, master) : [];
  return new Map(nodes.map((n) => [n.id, n.calculatedWBSCode]));
}

/** The nodes of one WBS; unless it is the master, work packages also have their master code. */
async function nodesWithMaster(tx: StorageAdapter, wbs: WBSProject): Promise<WBSNode[]> {
  const nodes = await nodesOf(tx, wbs);
  if ((await masterOf(tx, wbs.projectId))?.id === wbs.id) return nodes;
  const codes = await masterCodes(tx, wbs.projectId);
  return nodes.map((n) => (n.isWorkPackage ? { ...n, masterWBSCode: codes.get(n.id) ?? null } : n));
}

async function mustNode(tx: StorageAdapter, wbs: WBSProject, id: UUID): Promise<WBSNode> {
  const node = (await nodesWithMaster(tx, wbs)).find((n) => n.id === id);
  if (!node) throw new ValidationError("The element is not in this WBS");
  return node;
}

/** Place the elements `ids` under `parentId` in this order; saves only those whose place changes. */
async function saveOrder(
  tx: StorageAdapter,
  wbs: WBSProject,
  parentId: UUID | null,
  ids: UUID[],
  userId: UUID,
): Promise<void> {
  const stored = new Map(
    (await tx.query("wbsPlacement", { wbsProjectId: wbs.id })).map((p) => [p.elementId, p]),
  );
  for (const [i, id] of ids.entries()) {
    const placement = stored.get(id);
    const sortOrder = i + 1;
    if (!placement)
      await tx.save("wbsPlacement", newPlacement(wbs, id, parentId, sortOrder, userId));
    else if (placement.parentId !== parentId || placement.sortOrder !== sortOrder)
      await tx.save("wbsPlacement", {
        ...placement,
        parentId,
        sortOrder,
        updatedAt: new Date().toISOString(),
        updatedBy: userId,
      });
  }
}

/** The nodes of one WBS: its summary elements and the project's work packages, as placed there. */
export async function nodesOf(tx: StorageAdapter, wbs: WBSProject): Promise<WBSNode[]> {
  const summaries = (await tx.query("wbsElement", { wbsProjectId: wbs.id })).filter(
    (e) => !e.isWorkPackage,
  );
  const packages = (await tx.query("wbsElement", { projectId: wbs.projectId })).filter(
    (e) => e.isWorkPackage,
  );
  const placements = await tx.query("wbsPlacement", { wbsProjectId: wbs.id });
  return buildNodes(wbs.id, [...summaries, ...packages], placements);
}

function newPlacement(
  wbs: WBSProject,
  elementId: UUID,
  parentId: UUID | null,
  sortOrder: number,
  userId: UUID,
): WBSPlacement {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    version: 0,
    createdAt: now,
    createdBy: userId,
    updatedAt: now,
    updatedBy: userId,
    projectId: wbs.projectId,
    wbsProjectId: wbs.id,
    elementId,
    parentId,
    sortOrder,
  };
}

/** The dependencies shown in a WBS: between work packages (project-wide) and its own. */
export async function visibleDependencies(
  tx: StorageAdapter,
  wbs: WBSProject,
): Promise<WBSDependency[]> {
  return (await tx.query("wbsDependency", { projectId: wbs.projectId })).filter(
    (d) => d.wbsProjectId === null || d.wbsProjectId === undefined || d.wbsProjectId === wbs.id,
  );
}

async function dependencyContext(tx: StorageAdapter, wbsProjectId: UUID) {
  const wbs = await mustWBS(tx, wbsProjectId);
  return {
    wbs,
    nodes: await nodesOf(tx, wbs),
    // Every dependency of the project: a loop may run through any WBS.
    all: await tx.query("wbsDependency", { projectId: wbs.projectId }),
  };
}

/** Check and save a dependency between two nodes of `wbs`; between two work packages it is project-wide. */
async function saveDependency(
  tx: StorageAdapter,
  wbs: WBSProject,
  nodes: WBSNode[],
  all: WBSDependency[],
  input: CreateWBSDependencyInput,
  userId: UUID,
): Promise<WBSDependency> {
  assertWBSDependency(nodes, all, input.fromElementId, input.toElementId);
  const from = nodes.find((n) => n.id === input.fromElementId)!;
  const to = nodes.find((n) => n.id === input.toElementId)!;
  const now = new Date().toISOString();
  return tx.save("wbsDependency", {
    id: crypto.randomUUID(),
    version: 0,
    createdAt: now,
    createdBy: userId,
    updatedAt: now,
    updatedBy: userId,
    projectId: wbs.projectId,
    wbsProjectId: from.isWorkPackage && to.isWorkPackage ? null : wbs.id,
    fromElementId: input.fromElementId,
    toElementId: input.toElementId,
    linkType: input.linkType ?? "FS",
    ...(input.lagValue !== undefined ? { lagValue: input.lagValue } : {}),
    ...(input.lagUnit !== undefined ? { lagUnit: input.lagUnit } : {}),
  });
}

/** Delete an element's dependencies (not those already in `removed`); returns how many. */
async function deleteDependenciesOf(
  tx: StorageAdapter,
  elementId: UUID,
  removed: Set<UUID>,
): Promise<number> {
  let count = 0;
  const list = [
    ...(await tx.query("wbsDependency", { fromElementId: elementId })),
    ...(await tx.query("wbsDependency", { toElementId: elementId })),
  ];
  for (const d of list)
    if (!removed.has(d.id)) {
      removed.add(d.id);
      await tx.delete("wbsDependency", d.id, d.version);
      count++;
    }
  return count;
}

function emptyCascade(): WBSDeleteCascadeInfo {
  return { deletedElements: 0, removedTaskLinks: 0, removedFromNetworks: 0, removedLinks: 0 };
}
