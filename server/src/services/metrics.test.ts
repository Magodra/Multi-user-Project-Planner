/** Project metrics on both backends: counts, their history and who may read them. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ForbiddenError } from "../domain/errors.js";
import type { StorageAdapter } from "../storage/StorageAdapter.js";
import { serviceBackends } from "../testing/backends.js";
import { type Fixture, createFixture } from "../testing/fixture.js";

describe.each(serviceBackends)("Metrics on $name", (backend) => {
  let storage: StorageAdapter;
  let cleanup: () => Promise<void>;
  let f: Fixture;

  const onDay = (day: string) => vi.setSystemTime(`${day}T09:00:00.000Z`);

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    onDay("2026-03-01");
    ({ storage, cleanup } = await backend.create());
    f = await createFixture(storage);
  });
  afterEach(async () => {
    vi.useRealTimers();
    await cleanup();
  });

  const metrics = (ctx = f.carol) => f.services.metrics.projectMetrics(ctx, f.project.id);

  it("counts tasks over time, also those deleted alone or with their plan", async () => {
    await f.task("Design");
    const review = await f.task("Review", { duration: 0 });
    await f.task("Build", { planId: f.planB.id });
    onDay("2026-03-04");
    await f.services.items.delete(f.alice, review.id, review.version);
    onDay("2026-03-09");
    await f.services.plans.delete(f.admin, f.planB.id, f.planB.version);

    const m = await metrics();
    expect(m).toMatchObject({ tasks: 1, workPackages: 0, products: 0, workPackageHistory: [] });
    expect(m.taskHistory).toEqual([
      { date: "2026-03-01", count: 3 },
      { date: "2026-03-04", count: 2 },
      { date: "2026-03-09", count: 1 },
    ]);
  });

  it("counts work packages once, whatever the number of WBSes, and not summaries", async () => {
    const { wbs, products } = f.services;
    const user = f.admin.user.id;
    const first = await wbs.createWBSProject(
      f.project.id,
      { name: "A", description: "", projectNumber: 1 },
      user,
    );
    await wbs.createWBSProject(
      f.project.id,
      { name: "B", description: "", projectNumber: 2 },
      user,
    );
    const add = (title: string, code: string, isWorkPackage: boolean) =>
      wbs.createElement(first.id, { wbsProjectId: first.id, title, code, isWorkPackage }, user);
    const summary = await add("Phase", "1", false);
    const a = await add("Dig", "2", true);
    await add("Pour", "3", true);
    await products.create(f.alice, f.project.id, { title: "Report", productType: "DOCUMENT" });
    onDay("2026-03-06");
    await wbs.deleteElement(a.id, user);
    await wbs.deleteElement(summary.id, user);

    const m = await metrics();
    expect(m).toMatchObject({ tasks: 0, workPackages: 1, products: 1 });
    expect(m.workPackageHistory).toEqual([
      { date: "2026-03-01", count: 2 },
      { date: "2026-03-06", count: 1 },
    ]);
    const log = await f.services.audit.list(f.admin, f.project.id, a.id);
    expect(log.map((e) => [e.action, e.origin, e.details.title])).toEqual([
      ["create_wbs_element", "UI", "Dig"],
      ["delete_wbs_element", "UI", "Dig"],
    ]);
  });

  it("counts products over time, also deleted ones", async () => {
    const { products } = f.services;
    const add = (title: string) =>
      products.create(f.alice, f.project.id, { title, productType: "DOCUMENT" });
    const report = await add("Report");
    await add("Manual");
    onDay("2026-03-05");
    await products.delete(f.alice, report.id);
    expect(await metrics()).toMatchObject({
      products: 1,
      productHistory: [
        { date: "2026-03-01", count: 2 },
        { date: "2026-03-05", count: 1 },
      ],
    });
  });

  it("is for members of the project only", async () => {
    await expect(metrics(f.outsider)).rejects.toThrow(ForbiddenError);
  });

  it("keeps the widgets with the workspace", async () => {
    const { workspaces } = f.services;
    const viewState = {
      expandedProjectIds: [],
      metricWidgets: [{ kind: "taskSize" as const, wide: true, range: "year" as const }],
    };
    const saved = await workspaces.save(f.carol, f.project.id, null, {
      name: "Default",
      layout: {},
      viewState,
    });
    expect(saved.viewState).toEqual(viewState);
    expect((await workspaces.list(f.carol, f.project.id))[0]!.viewState).toEqual(viewState);
  });
});
