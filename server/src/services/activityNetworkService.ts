/**
 * Activity Network Service: named views of a WBS's work packages (or of every
 * WBS in the project) and their dependencies. The dependencies themselves
 * belong to the WBS (`WBSService`, entity `wbsDependency`).
 */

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

/** Activity network CRUD. Access control is enforced by callers (requires project.edit). */
export class ActivityNetworkService {
  constructor(
    private storage: StorageAdapter,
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
    projectId: UUID,
    input: CreateActivityNetworkInput,
    userId: UUID,
  ): Promise<ActivityNetwork> {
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

    const saved = await this.storage.save("activityNetwork", network);
    this.emit(saved.projectId, "activityNetwork", saved.id, "create");
    return saved;
  }

  async getNetwork(id: UUID): Promise<ActivityNetwork | null> {
    return this.storage.get("activityNetwork", id);
  }

  async updateNetwork(
    id: UUID,
    input: UpdateActivityNetworkInput,
    userId: UUID,
  ): Promise<ActivityNetwork> {
    const existing = await this.getNetwork(id);
    if (!existing) {
      throw new ValidationError("Activity network not found", "not_found");
    }

    const updated: ActivityNetwork = {
      ...existing,
      name: input.name ?? existing.name,
      description: input.description ?? existing.description,
      viewState: input.viewState ?? existing.viewState,
      version: existing.version,
      updatedAt: new Date().toISOString(),
      updatedBy: userId,
    };

    const saved = await this.storage.save("activityNetwork", updated);
    this.emit(saved.projectId, "activityNetwork", saved.id, "update");
    return saved;
  }

  async deleteNetwork(id: UUID, userId: UUID): Promise<void> {
    const network = await this.getNetwork(id);
    if (!network) {
      throw new ValidationError("Activity network not found", "not_found");
    }

    // Its dependencies belong to the WBS and stay.
    await this.storage.transaction(async (tx) => {
      await removeFromReports(tx, userId, network.projectId, { activityNetworkId: id });
      await tx.delete("activityNetwork", id, network.version);
    });
    this.emit(network.projectId, "activityNetwork", id, "delete");
  }

  async listNetworks(projectId: UUID): Promise<ActivityNetwork[]> {
    return this.storage.query("activityNetwork", { projectId });
  }

  async getNetworksByWBSProject(wbsProjectId: UUID): Promise<ActivityNetwork[]> {
    return this.storage.query("activityNetwork", { wbsProjectId });
  }

  /**
   * The dependencies a network shows: those between work packages (the
   * project's) plus those of its WBS, or of every WBS for a project-wide network.
   */
  async getNetworkDependencies(networkId: UUID): Promise<WBSDependency[]> {
    const network = await this.getNetwork(networkId);
    if (!network) return [];
    const all = await this.storage.query("wbsDependency", { projectId: network.projectId });
    return network.wbsProjectId
      ? all.filter((d) => !d.wbsProjectId || d.wbsProjectId === network.wbsProjectId)
      : all;
  }
}
