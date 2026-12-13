/**
 * Activity Network Service: named views of a WBS's work packages (or of every
 * WBS in the project) and their dependencies. The dependencies themselves
 * belong to the WBS (`WBSService`, entity `wbsDependency`).
 */

import type { AccessService } from "./AccessService.js";
import type { AuditService } from "./AuditService.js";
import type { EventBus } from "./events.js";
import type {
  ActivityNetwork,
  UUID,
  CreateActivityNetworkInput,
  UpdateActivityNetworkInput,
  WBSDependency,
} from "@planning/shared";
import { ValidationError } from "../domain/errors.js";
import type { StorageAdapter } from "../storage/StorageAdapter.js";
import { removeFromReports } from "./reports/ReportService.js";
import type { ServiceContext } from "./support.js";

/** Activity network CRUD. Access rights as for the WBS (see WBSService). */
export class ActivityNetworkService {
  constructor(
    private storage: StorageAdapter,
    private access: AccessService,
    private auditService: AuditService,
    private events?: EventBus,
  ) {}

  /** Live update for the project's workspaces (network panels, top bar). */
  private emit(
    projectId: UUID,
    entityType: "activityNetwork",
    entityId: UUID,
    action: string,
  ): void {
    this.events?.emit({ projectId, entityType, entityId, action, planIds: [] });
  }

  // ============================================================================
  // Activity Network Operations
  // ============================================================================

  async createNetwork(
    ctx: ServiceContext,
    projectId: UUID,
    input: CreateActivityNetworkInput,
  ): Promise<ActivityNetwork> {
    await this.access.requireProjectEditor(ctx, projectId);
    const userId = ctx.user.id;
    // If wbsProjectId is provided, verify it exists
    if (input.wbsProjectId) {
      const wbsProject = await this.storage.get("wbsProject", input.wbsProjectId);
      if (!wbsProject || wbsProject.projectId !== projectId) {
        throw new ValidationError("WBS project not found or in different project", "not_found");
      }
    }

    const network: ActivityNetwork = {
      id: crypto.randomUUID(),
      version: 0,
      createdAt: new Date().toISOString(),
      createdBy: userId,
      updatedAt: new Date().toISOString(),
      updatedBy: userId,
      projectId,
      wbsProjectId: input.wbsProjectId || null,
      name: input.name,
      description: input.description || "",
      viewState: undefined,
    };

    const saved = await this.storage.transaction(async (tx) => {
      const saved = await tx.save("activityNetwork", network);
      await this.auditService.record(tx, ctx, {
        projectId,
        entityType: "activityNetwork",
        entityId: saved.id,
        action: "create_activity_network",
        details: { name: saved.name, wbsProjectId: saved.wbsProjectId },
      });
      return saved;
    });
    this.emit(saved.projectId, "activityNetwork", saved.id, "create");
    return saved;
  }

  async getNetwork(ctx: ServiceContext, id: UUID): Promise<ActivityNetwork | null> {
    const network = await this.storage.get("activityNetwork", id);
    if (network) await this.access.require(ctx, network.projectId, null, "project.read");
    return network;
  }

  async updateNetwork(
    ctx: ServiceContext,
    id: UUID,
    input: UpdateActivityNetworkInput,
  ): Promise<ActivityNetwork> {
    const existing = await this.getNetwork(ctx, id);
    if (!existing) {
      throw new ValidationError("Activity network not found", "not_found");
    }

    await this.access.requireProjectEditor(ctx, existing.projectId);

    const updated: ActivityNetwork = {
      ...existing,
      name: input.name ?? existing.name,
      description: input.description ?? existing.description,
      viewState: input.viewState ?? existing.viewState,
      // The client's version, so a concurrent change fails with ConflictError.
      version: input.version,
      updatedAt: new Date().toISOString(),
      updatedBy: ctx.user.id,
    };

    const { version: _, viewState: _v, ...changes } = input;
    const saved = await this.storage.transaction(async (tx) => {
      const saved = await tx.save("activityNetwork", updated);
      // Zooming and panning is display state, not a change to log.
      if (Object.keys(changes).length > 0)
        await this.auditService.record(tx, ctx, {
          projectId: saved.projectId,
          entityType: "activityNetwork",
          entityId: id,
          action: "update_activity_network",
          details: { name: saved.name, changes },
        });
      return saved;
    });
    this.emit(saved.projectId, "activityNetwork", saved.id, "update");
    return saved;
  }

  async deleteNetwork(ctx: ServiceContext, id: UUID): Promise<void> {
    const network = await this.getNetwork(ctx, id);
    if (!network) {
      throw new ValidationError("Activity network not found", "not_found");
    }

    await this.access.requireProjectEditor(ctx, network.projectId);

    // Its dependencies belong to the WBS and stay.
    await this.storage.transaction(async (tx) => {
      await removeFromReports(tx, ctx.user.id, network.projectId, { activityNetworkId: id });
      await tx.delete("activityNetwork", id, network.version);
      await this.auditService.record(tx, ctx, {
        projectId: network.projectId,
        entityType: "activityNetwork",
        entityId: id,
        action: "delete_activity_network",
        details: { name: network.name },
      });
    });
    this.emit(network.projectId, "activityNetwork", id, "delete");
  }

  async listNetworks(ctx: ServiceContext, projectId: UUID): Promise<ActivityNetwork[]> {
    await this.access.require(ctx, projectId, null, "project.read");
    return this.storage.query("activityNetwork", { projectId });
  }

  /**
   * The dependencies a network shows: those between work packages (the
   * project's) plus those of its WBS, or of every WBS for a project-wide network.
   */
  async getNetworkDependencies(ctx: ServiceContext, networkId: UUID): Promise<WBSDependency[]> {
    const network = await this.getNetwork(ctx, networkId);
    if (!network) return [];
    const all = await this.storage.query("wbsDependency", { projectId: network.projectId });
    return network.wbsProjectId
      ? all.filter((d) => !d.wbsProjectId || d.wbsProjectId === network.wbsProjectId)
      : all;
  }
}
