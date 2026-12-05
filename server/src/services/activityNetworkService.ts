/**
 * Activity Network Service: Business logic for WBS activity networks.
 *
 * Handles network CRUD, link management, and validation of dependency
 * relationships between WBS work packages.
 */

import type {
  ActivityNetwork,
  ActivityNetworkLink,
  UUID,
  CreateActivityNetworkInput,
  UpdateActivityNetworkInput,
  CreateActivityNetworkLinkInput,
  UpdateActivityNetworkLinkInput,
} from "@planning/shared";
import { ValidationError } from "../domain/errors.js";
import type { StorageAdapter } from "../storage/StorageAdapter.js";

/**
 * Activity Network Service: handles network and link operations.
 *
 * Access control is enforced by callers (requires project.edit).
 * This service focuses on data integrity and cycle detection.
 */
export class ActivityNetworkService {
  constructor(private storage: StorageAdapter) {}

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

    return this.storage.save("activityNetwork", network);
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

    return this.storage.save("activityNetwork", updated);
  }

  async deleteNetwork(id: UUID, _userId: UUID): Promise<void> {
    const network = await this.getNetwork(id);
    if (!network) {
      throw new ValidationError("Activity network not found", "not_found");
    }

    await this.storage.transaction(async (tx) => {
      // Delete all links in this network
      const links = await tx.query("activityNetworkLink", { activityNetworkId: id });
      for (const link of links) {
        await tx.delete("activityNetworkLink", link.id, link.version);
      }

      // Delete the network
      await tx.delete("activityNetwork", id, network.version);
    });
  }

  async listNetworks(projectId: UUID): Promise<ActivityNetwork[]> {
    return this.storage.query("activityNetwork", { projectId });
  }

  async getNetworksByWBSProject(wbsProjectId: UUID): Promise<ActivityNetwork[]> {
    return this.storage.query("activityNetwork", { wbsProjectId });
  }

  // ============================================================================
  // Activity Network Link Operations
  // ============================================================================

  async addLink(
    networkId: UUID,
    input: CreateActivityNetworkLinkInput,
    userId: UUID,
  ): Promise<ActivityNetworkLink> {
    // Verify network exists
    const network = await this.getNetwork(networkId);
    if (!network) {
      throw new ValidationError("Activity network not found", "not_found");
    }

    // Verify both work packages exist and are leaves
    const fromElement = await this.storage.get("wbsElement", input.fromWorkPackageId);
    if (!fromElement || !fromElement.isWorkPackage) {
      throw new ValidationError("From work package must be a leaf element", "not_work_package");
    }

    const toElement = await this.storage.get("wbsElement", input.toWorkPackageId);
    if (!toElement || !toElement.isWorkPackage) {
      throw new ValidationError("To work package must be a leaf element", "not_work_package");
    }

    // Verify not same node
    if (input.fromWorkPackageId === input.toWorkPackageId) {
      throw new ValidationError("From and to work packages cannot be the same", "same_node");
    }

    // Check for cycles (would create a cycle in the network)
    await this.checkNoCycle(networkId, input.fromWorkPackageId, input.toWorkPackageId);

    const link: ActivityNetworkLink = {
      id: crypto.randomUUID(),
      version: 0,
      createdAt: new Date().toISOString(),
      createdBy: userId,
      updatedAt: new Date().toISOString(),
      updatedBy: userId,
      projectId: network.projectId, // Added for FileAdapter path resolution
      activityNetworkId: networkId,
      fromWorkPackageId: input.fromWorkPackageId,
      toWorkPackageId: input.toWorkPackageId,
      linkType: input.linkType,
      lagValue: input.lagValue,
      lagUnit: input.lagUnit,
    };

    return this.storage.save("activityNetworkLink", link);
  }

  async getLink(id: UUID): Promise<ActivityNetworkLink | null> {
    return this.storage.get("activityNetworkLink", id);
  }

  async updateLink(
    id: UUID,
    input: UpdateActivityNetworkLinkInput,
    userId: UUID,
  ): Promise<ActivityNetworkLink> {
    const existing = await this.getLink(id);
    if (!existing) {
      throw new ValidationError("Activity network link not found", "not_found");
    }

    const updated: ActivityNetworkLink = {
      ...existing,
      linkType: input.linkType ?? existing.linkType,
      lagValue: input.lagValue !== undefined ? input.lagValue : existing.lagValue,
      lagUnit: input.lagUnit ?? existing.lagUnit,
      version: existing.version,
      updatedAt: new Date().toISOString(),
      updatedBy: userId,
    };

    return this.storage.save("activityNetworkLink", updated);
  }

  async deleteLink(id: UUID, _userId: UUID): Promise<void> {
    const link = await this.getLink(id);
    if (!link) {
      throw new ValidationError("Activity network link not found", "not_found");
    }

    await this.storage.delete("activityNetworkLink", id, link.version);
  }

  async getNetworkLinks(networkId: UUID): Promise<ActivityNetworkLink[]> {
    return this.storage.query("activityNetworkLink", { activityNetworkId: networkId });
  }

  // ============================================================================
  // Cycle Detection
  // ============================================================================

  /**
   * Check that adding a link from `fromId` to `toId` in the network
   * would not create a cycle.
   *
   * Uses DFS to traverse from `toId` and ensure it doesn't reach `fromId`.
   * This prevents: A→B→C→A (cycle).
   */
  private async checkNoCycle(
    networkId: UUID,
    fromId: UUID,
    toId: UUID,
  ): Promise<void> {
    // Build adjacency list from existing links
    const links = await this.getNetworkLinks(networkId);
    const graph = new Map<UUID, UUID[]>();

    for (const link of links) {
      const neighbors = graph.get(link.fromWorkPackageId) || [];
      neighbors.push(link.toWorkPackageId);
      graph.set(link.fromWorkPackageId, neighbors);
    }

    // Also add the new edge temporarily
    const newNeighbors = graph.get(toId) || [];
    newNeighbors.push(fromId);
    graph.set(toId, newNeighbors);

    // DFS from fromId to see if we can reach fromId (cycle)
    const visited = new Set<UUID>();
    const hasPath = this.dfs(fromId, fromId, graph, visited);

    if (hasPath) {
      throw new ValidationError("Adding this link would create a cycle in the network", "cycle_detected");
    }
  }

  /**
   * DFS helper: check if there's a path from current to target.
   * Marks nodes as visited to avoid infinite loops.
   */
  private dfs(
    current: UUID,
    target: UUID,
    graph: Map<UUID, UUID[]>,
    visited: Set<UUID>,
  ): boolean {
    if (current === target && visited.size > 0) {
      // Found target after starting from somewhere else
      return true;
    }

    if (visited.has(current)) {
      return false;
    }

    visited.add(current);
    const neighbors = graph.get(current) || [];

    for (const neighbor of neighbors) {
      if (this.dfs(neighbor, target, graph, visited)) {
        return true;
      }
    }

    return false;
  }
}
