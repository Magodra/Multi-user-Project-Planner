/** Project metrics: how many tasks, work packages, products and positions, now and over time. */
import type { ProjectMetrics } from "@planning/shared";
import {
  completedTaskIntervals,
  completedWorkPackageIntervals,
  dailyCounts,
  heldPositionIntervals,
  positionLifetimeMap,
  completedProductIntervals,
  productLifetimeMap,
  taskLifetimeMap,
  workPackageLifetimeMap,
} from "../domain/metrics.js";
import type { StorageAdapter } from "../storage/StorageAdapter.js";
import type { AccessService } from "./AccessService.js";
import type { AuditService } from "./AuditService.js";
import type { ServiceContext } from "./support.js";

export class MetricsService {
  constructor(
    private readonly storage: StorageAdapter,
    private readonly access: AccessService,
    private readonly audit: AuditService,
  ) {}

  /** Of the project itself: subprojects have their own. */
  async projectMetrics(ctx: ServiceContext, projectId: string): Promise<ProjectMetrics> {
    await this.access.require(ctx, projectId, null, "project.read");
    const [tasks, elements, products, positions, log] = await Promise.all([
      this.storage.query("task", { projectId }),
      this.storage.query("wbsElement", { projectId }),
      this.storage.query("product", { projectId }),
      this.storage.query("orgPosition", { projectId }),
      this.audit.list(ctx, projectId),
    ]);
    const packages = elements.filter((e) => e.isWorkPackage);
    const taskLives = taskLifetimeMap(tasks, log);
    const packageLives = workPackageLifetimeMap(packages, log);
    const productLives = productLifetimeMap(products, log);
    const positionLives = positionLifetimeMap(positions, log);
    return {
      tasks: tasks.length,
      workPackages: packages.length,
      products: products.length,
      positions: positions.length,
      taskHistory: dailyCounts([...taskLives.values()]),
      completedTaskHistory: dailyCounts(completedTaskIntervals(tasks, taskLives, log)),
      workPackageHistory: dailyCounts([...packageLives.values()]),
      completedWorkPackageHistory: dailyCounts(
        completedWorkPackageIntervals(packages, packageLives, log),
      ),
      productHistory: dailyCounts([...productLives.values()]),
      completedProductHistory: dailyCounts(completedProductIntervals(products, productLives, log)),
      positionHistory: dailyCounts([...positionLives.values()]),
      heldPositionHistory: dailyCounts(heldPositionIntervals(positions, positionLives, log)),
    };
  }
}
