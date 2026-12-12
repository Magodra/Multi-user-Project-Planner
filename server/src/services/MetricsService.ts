/** Project metrics: how many tasks, work packages and products, now and over time. */
import type { ProjectMetrics } from "@planning/shared";
import {
  dailyCounts,
  productLifetimes,
  taskLifetimes,
  workPackageLifetimes,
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
    const [tasks, elements, products, log] = await Promise.all([
      this.storage.query("task", { projectId }),
      this.storage.query("wbsElement", { projectId }),
      this.storage.query("product", { projectId }),
      this.audit.list(ctx, projectId),
    ]);
    const packages = elements.filter((e) => e.isWorkPackage);
    return {
      tasks: tasks.length,
      workPackages: packages.length,
      products: products.length,
      taskHistory: dailyCounts(taskLifetimes(tasks, log)),
      workPackageHistory: dailyCounts(workPackageLifetimes(packages, log)),
      productHistory: dailyCounts(productLifetimes(products, log)),
    };
  }
}
