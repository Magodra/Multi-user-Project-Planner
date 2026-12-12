/**
 * WBS Service: Work Breakdown Structures, their elements and dependencies.
 *
 * A project can have several WBSes, each a different hierarchy over the same
 * work. Work packages belong to the project and are in every WBS; summary
 * elements belong to one WBS. Where an element sits in a WBS (parent, order,
 * code) is its placement there (`wbsPlacement`). A new work package is placed
 * where it was added and standalone at the top level of every other WBS.
 *
 * Access control is enforced by callers (requires project.edit).
 */

import type {
  CreateWBSDependencyInput,
  CreateWBSElementInput,
  CreateWBSProjectInput,
  RequestOrigin,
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
} from "@planning/shared";
import { ValidationError } from "../domain/errors.js";
import { assertMoveKeepsDependencies, assertWBSDependency } from "../domain/wbsDependencies.js";
import {
  assertCodeFree,
  assertParent,
  buildNodes,
  byCreation,
  descendants,
  fullCode,
  nextCode,
  nextSortOrder,
  toNode,
} from "../domain/wbsTree.js";
import type { StorageAdapter } from "../storage/StorageAdapter.js";
import type { AuditService } from "./AuditService.js";
import type { EventBus } from "./events.js";
import { removeProductLinks } from "./ProductService.js";
import { timeOrderedId } from "./support.js";

export class WBSService {
  constructor(
    private storage: StorageAdapter,
    // Only creating and deleting elements is written to the AuditLog yet (see CLAUDE.md §14).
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

  // ============================================================================
  // WBS projects
  // ============================================================================

  async createWBSProject(
    projectId: UUID,
    input: CreateWBSProjectInput,
    userId: UUID,
  ): Promise<WBSProject> {
    const saved = await this.storage.transaction(async (tx) => {
      const now = new Date().toISOString();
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
      });
      // Every work package of the project is in the new WBS, standalone at the top level.
      const packages = byCreation(
        (await tx.query("wbsElement", { projectId })).filter((e) => e.isWorkPackage),
      );
      for (const [i, wp] of packages.entries())
        await tx.save("wbsPlacement", newPlacement(wbs, wp.id, null, String(i + 1), i + 1, userId));
      return wbs;
    });
    this.emit(saved.projectId, "wbsProject", saved.id, "create");
    return saved;
  }

  async getWBSProject(id: UUID): Promise<WBSProject | null> {
    return this.storage.get("wbsProject", id);
  }

  async updateWBSProject(
    id: UUID,
    input: UpdateWBSProjectInput,
    userId: UUID,
  ): Promise<WBSProject> {
    const existing = await mustWBS(this.storage, id);
    const saved = await this.storage.save("wbsProject", {
      ...existing,
      name: input.name ?? existing.name,
      description: input.description ?? existing.description,
      projectNumber: input.projectNumber ?? existing.projectNumber,
      sortOrder: input.sortOrder ?? existing.sortOrder,
      // The client's version, so a concurrent change fails with ConflictError.
      version: input.version,
      updatedAt: new Date().toISOString(),
      updatedBy: userId,
    });
    this.emit(saved.projectId, "wbsProject", saved.id, "update");
    return saved;
  }

  /**
   * Delete a WBS: its summary elements, its placements, its own dependencies
   * and activity networks. Work packages stay: they are in the other WBSes.
   */
  async deleteWBSProject(id: UUID, _userId: UUID): Promise<WBSDeleteCascadeInfo> {
    const wbs = await mustWBS(this.storage, id);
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
      for (const n of await tx.query("activityNetwork", { wbsProjectId: id }))
        await tx.delete("activityNetwork", n.id, n.version);
      await tx.delete("wbsProject", wbs.id, wbs.version);
    });
    this.emit(wbs.projectId, "wbsProject", wbs.id, "delete");
    return cascade;
  }

  async listWBSProjects(projectId: UUID): Promise<WBSProject[]> {
    return this.storage.query("wbsProject", { projectId });
  }

  // ============================================================================
  // Elements
  // ============================================================================

  /**
   * The nodes of one WBS: its summary elements and every work package of the
   * project, at their placements there. The tree follows from `parentId`.
   */
  async getElementTree(wbsProjectId: UUID): Promise<WBSNode[]> {
    return nodesOf(this.storage, await mustWBS(this.storage, wbsProjectId));
  }

  async getElement(id: UUID): Promise<WBSElement | null> {
    return this.storage.get("wbsElement", id);
  }

  /** An element's placements: one for a summary element, one per WBS for a work package. */
  async getPlacements(elementId: UUID): Promise<WBSPlacement[]> {
    return this.storage.query("wbsPlacement", { elementId });
  }

  /** The project's work packages (shared by all its WBSes), in creation order. */
  async listWorkPackages(projectId: UUID): Promise<WBSElement[]> {
    return byCreation(
      (await this.storage.query("wbsElement", { projectId })).filter((e) => e.isWorkPackage),
    );
  }

  /**
   * A new element in WBS `wbsProjectId`, under `parentId` (a summary element of
   * that WBS) or at the top level. A work package is also added to every other
   * WBS of the project, standalone at the top level with the next free code.
   */
  async createElement(
    wbsProjectId: UUID,
    input: CreateWBSElementInput,
    userId: UUID,
    origin: RequestOrigin = "UI",
  ): Promise<WBSNode> {
    const node = await this.storage.transaction(async (tx) => {
      const wbs = await mustWBS(tx, wbsProjectId);
      const nodes = await nodesOf(tx, wbs);
      const parentId = input.parentId ?? null;
      assertParent(nodes, parentId, null);
      assertCodeFree(nodes, parentId, input.code, null);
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
      const placement = await tx.save(
        "wbsPlacement",
        newPlacement(
          wbs,
          element.id,
          parentId,
          input.code,
          input.sortOrder ?? nextSortOrder(nodes, parentId),
          userId,
          fullCode(nodes, parentId, input.code),
        ),
      );
      if (isWorkPackage)
        for (const other of await tx.query("wbsProject", { projectId: wbs.projectId })) {
          if (other.id === wbs.id) continue;
          const others = (await nodesOf(tx, other)).filter((n) => n.id !== element.id);
          const code = nextCode(others, null);
          await tx.save(
            "wbsPlacement",
            newPlacement(other, element.id, null, code, nextSortOrder(others, null), userId),
          );
        }
      await this.auditService.record(
        tx,
        { user: { id: userId }, origin },
        {
          projectId: wbs.projectId,
          entityType: "wbsElement",
          entityId: element.id,
          action: "create_wbs_element",
          details: { title: element.title, isWorkPackage },
        },
      );
      return toNode(element, placement);
    });
    this.emit(node.projectId, "wbsElement", node.id, "create");
    return node;
  }

  /**
   * Change an element's content (title, description) and/or its placement in
   * one WBS (parent, order, code). The WBS is `input.wbsProjectId`, by default
   * a summary element's own WBS or, for a work package, the project's first.
   * A new code or parent updates the full codes below it in that WBS.
   */
  async updateElement(id: UUID, input: UpdateWBSElementInput, userId: UUID): Promise<WBSNode> {
    const node = await this.storage.transaction(async (tx) => {
      const element = await tx.get("wbsElement", id);
      if (!element) throw new ValidationError("Element not found", "not_found");
      if (
        !element.isWorkPackage &&
        input.wbsProjectId &&
        input.wbsProjectId !== element.wbsProjectId
      )
        throw new ValidationError("A summary element is only in its own WBS");
      const wbs = await mustWBS(
        tx,
        input.wbsProjectId ?? element.wbsProjectId ?? (await firstWBS(tx, element.projectId)),
      );
      const nodes = await nodesOf(tx, wbs);
      const current = nodes.find((n) => n.id === id);
      if (!current) throw new ValidationError("The element is not in this WBS");

      let saved = element;
      if (input.title !== undefined || input.description !== undefined)
        saved = await tx.save("wbsElement", {
          ...element,
          title: input.title ?? element.title,
          description: input.description ?? element.description,
          version: input.version,
          updatedAt: new Date().toISOString(),
          updatedBy: userId,
        });

      const stored = (await tx.query("wbsPlacement", { elementId: id })).find(
        (p) => p.wbsProjectId === wbs.id,
      );
      let placement = stored;
      if (
        input.parentId !== undefined ||
        input.code !== undefined ||
        input.sortOrder !== undefined
      ) {
        const parentId = input.parentId !== undefined ? input.parentId : current.parentId;
        const code = input.code ?? current.code;
        if (parentId !== current.parentId) {
          assertParent(nodes, parentId, id);
          const moved = nodes.map((n) => (n.id === id ? { ...n, parentId } : n));
          assertMoveKeepsDependencies(moved, await visibleDependencies(tx, wbs));
        }
        if (parentId !== current.parentId || code !== current.code)
          assertCodeFree(nodes, parentId, code, id);
        const fields = {
          parentId,
          code,
          calculatedWBSCode: fullCode(nodes, parentId, code),
          sortOrder: input.sortOrder ?? current.sortOrder,
        };
        placement = stored
          ? await tx.save("wbsPlacement", {
              ...stored,
              ...fields,
              version: input.placementVersion ?? stored.version,
              updatedAt: new Date().toISOString(),
              updatedBy: userId,
            })
          : await tx.save("wbsPlacement", {
              ...newPlacement(wbs, id, parentId, code, fields.sortOrder, userId),
              calculatedWBSCode: fields.calculatedWBSCode,
            });
        if (placement.calculatedWBSCode !== current.calculatedWBSCode) {
          const after = nodes.map((n) => (n.id === id ? { ...n, ...fields } : n));
          await recode(tx, after, id, userId);
        }
      }
      return placement
        ? toNode(saved, placement)
        : {
            ...current,
            title: saved.title,
            description: saved.description ?? "",
            version: saved.version,
          };
    });
    this.emit(node.projectId, "wbsElement", node.id, "update");
    return node;
  }

  /**
   * Delete an element. A work package goes from every WBS: its placements, task
   * links and dependencies are removed. A summary element is deleted with the
   * summary elements below it; the work packages below it stay and become
   * standalone at the top level of its WBS.
   */
  async deleteElement(
    id: UUID,
    userId: UUID,
    origin: RequestOrigin = "UI",
  ): Promise<WBSDeleteCascadeInfo> {
    const element = await this.storage.get("wbsElement", id);
    if (!element) throw new ValidationError("Element not found", "not_found");
    const cascade = emptyCascade();
    await this.storage.transaction(async (tx) => {
      const removed = new Set<UUID>();
      await this.auditService.record(
        tx,
        { user: { id: userId }, origin },
        {
          projectId: element.projectId,
          entityType: "wbsElement",
          entityId: id,
          action: "delete_wbs_element",
          // The creation time lets metrics count the element over time (domain/metrics.ts).
          details: {
            title: element.title,
            isWorkPackage: element.isWorkPackage,
            createdAt: element.createdAt,
          },
        },
      );
      if (element.isWorkPackage) {
        for (const p of await tx.query("wbsPlacement", { elementId: id }))
          await tx.delete("wbsPlacement", p.id, p.version);
        for (const task of await tx.query("task", {}))
          if (task.wbsWorkPackageId === id) {
            await tx.save("task", { ...task, wbsWorkPackageId: null });
            cascade.removedTaskLinks += 1;
          }
        cascade.removedLinks += await deleteDependenciesOf(tx, id, removed);
        cascade.removedProductLinks = await removeProductLinks(tx, { elementIds: [id] });
        await tx.delete("wbsElement", id, element.version);
        cascade.deletedElements = 1;
        return;
      }
      const wbs = await mustWBS(tx, element.wbsProjectId!);
      const nodes = await nodesOf(tx, wbs);
      const below = descendants(nodes, id);
      const doomed = [nodes.find((n) => n.id === id)!, ...below.filter((n) => !n.isWorkPackage)];
      const lifted = below.filter((n) => n.isWorkPackage);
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
      // The work packages below become standalone at the top level.
      const gone = new Set([...doomed, ...lifted].map((n) => n.id));
      const remaining = nodes.filter((n) => !gone.has(n.id));
      for (const wp of lifted) {
        const code = nextCode(remaining, null);
        const sortOrder = nextSortOrder(remaining, null);
        const p = placements.find((x) => x.elementId === wp.id);
        if (p)
          await tx.save("wbsPlacement", {
            ...p,
            parentId: null,
            code,
            calculatedWBSCode: code,
            sortOrder,
            updatedAt: new Date().toISOString(),
            updatedBy: userId,
          });
        remaining.push({ ...wp, parentId: null, code, calculatedWBSCode: code, sortOrder });
      }
      cascade.liftedWorkPackages = lifted.length;
    });
    this.emit(element.projectId, "wbsElement", id, "delete");
    return cascade;
  }

  // ============================================================================
  // Dependencies (shown by the WBSes and their activity networks)
  // ============================================================================

  /** The dependencies shown in a WBS: the project's (between work packages) and the WBS's own. */
  async listDependencies(wbsProjectId: UUID): Promise<WBSDependency[]> {
    return visibleDependencies(this.storage, await mustWBS(this.storage, wbsProjectId));
  }

  /** Add a dependency between two elements shown in WBS `wbsProjectId`. */
  async addDependency(
    wbsProjectId: UUID,
    input: CreateWBSDependencyInput,
    userId: UUID,
  ): Promise<WBSDependency> {
    const saved = await this.storage.transaction(async (tx) => {
      const { wbs, nodes, all } = await dependencyContext(tx, wbsProjectId);
      return saveDependency(tx, wbs, nodes, all, input, userId);
    });
    this.emit(saved.projectId, "wbsDependency", saved.id, "create");
    return saved;
  }

  /**
   * Link elements in the given order with Finish-to-Start dependencies, each to
   * the next, in one transaction. Pairs that are already linked are skipped.
   */
  async linkElements(
    wbsProjectId: UUID,
    elementIds: UUID[],
    userId: UUID,
  ): Promise<WBSDependency[]> {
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
        all.push(saved);
        result.push(saved);
      }
      return result;
    });
    for (const d of created) this.emit(d.projectId, "wbsDependency", d.id, "create");
    return created;
  }

  async updateDependency(
    id: UUID,
    input: UpdateWBSDependencyInput,
    userId: UUID,
  ): Promise<WBSDependency> {
    const existing = await this.storage.get("wbsDependency", id);
    if (!existing) throw new ValidationError("Dependency not found", "not_found");
    const saved = await this.storage.save("wbsDependency", {
      ...existing,
      linkType: input.linkType ?? existing.linkType,
      lagValue: input.lagValue ?? existing.lagValue,
      lagUnit: input.lagUnit ?? existing.lagUnit,
      version: input.version,
      updatedAt: new Date().toISOString(),
      updatedBy: userId,
    });
    this.emit(saved.projectId, "wbsDependency", saved.id, "update");
    return saved;
  }

  async deleteDependency(id: UUID): Promise<void> {
    const existing = await this.storage.get("wbsDependency", id);
    if (!existing) throw new ValidationError("Dependency not found", "not_found");
    await this.storage.delete("wbsDependency", id, existing.version);
    this.emit(existing.projectId, "wbsDependency", id, "delete");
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
        const { parentId, code, calculatedWBSCode, sortOrder, wbsIndex: _, ...rest } = e;
        const element = await tx.save("wbsElement", {
          ...rest,
          projectId: wbs?.projectId ?? e.projectId,
          wbsProjectId: isWorkPackage ? null : e.wbsProjectId,
          isWorkPackage,
        });
        if (isWorkPackage) packages.push(element);
        if (!wbs) continue;
        const placement = await tx.save("wbsPlacement", {
          ...newPlacement(wbs, e.id, parentId ?? null, code!, sortOrder ?? 0, e.updatedBy),
          calculatedWBSCode: calculatedWBSCode ?? code!,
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
          const asNodes = list.map((p) => ({ ...p, id: p.elementId }));
          const code = nextCode(asNodes, null);
          list.push(
            await tx.save(
              "wbsPlacement",
              newPlacement(wbs, wp.id, null, code, nextSortOrder(asNodes, null), wp.updatedBy),
            ),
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
}

// ============================================================================
// Helpers (inside a transaction, only `tx` is used)
// ============================================================================

async function mustWBS(tx: StorageAdapter, id: UUID): Promise<WBSProject> {
  const wbs = await tx.get("wbsProject", id);
  if (!wbs) throw new ValidationError("WBS project not found", "not_found");
  return wbs;
}

/** The project's first WBS (lowest number), for a work package changed without one. */
async function firstWBS(tx: StorageAdapter, projectId: UUID): Promise<UUID> {
  const [first] = (await tx.query("wbsProject", { projectId })).sort(
    (a, b) => a.projectNumber - b.projectNumber,
  );
  if (!first) throw new ValidationError("The project has no WBS");
  return first.id;
}

/** The nodes of one WBS: its summary elements and the project's work packages, as placed there. */
async function nodesOf(tx: StorageAdapter, wbs: WBSProject): Promise<WBSNode[]> {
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
  code: string,
  sortOrder: number,
  userId: UUID,
  calculatedWBSCode = code,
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
    code,
    calculatedWBSCode,
    sortOrder,
  };
}

/** After a node's full code changed: update the full codes of every node below it. */
async function recode(tx: StorageAdapter, nodes: WBSNode[], id: UUID, userId: UUID): Promise<void> {
  const byId = new Map(nodes.map((n) => [n.id, { ...n }]));
  const placements = await tx.query("wbsPlacement", { wbsProjectId: nodes[0]!.wbsProjectId });
  for (const n of descendants(nodes, id)) {
    const node = byId.get(n.id)!;
    const parent = byId.get(node.parentId!)!;
    node.calculatedWBSCode = `${parent.calculatedWBSCode}.${node.code}`;
    const p = placements.find((x) => x.elementId === n.id);
    if (p)
      await tx.save("wbsPlacement", {
        ...p,
        calculatedWBSCode: node.calculatedWBSCode,
        updatedAt: new Date().toISOString(),
        updatedBy: userId,
      });
  }
}

/** The dependencies shown in a WBS: between work packages (project-wide) and its own. */
async function visibleDependencies(tx: StorageAdapter, wbs: WBSProject): Promise<WBSDependency[]> {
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
