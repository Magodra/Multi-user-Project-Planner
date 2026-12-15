/**
 * WBS elements on both backends: work packages shared by every WBS, summary
 * elements in one, each WBS's own hierarchy and codes, deletes, dependencies,
 * optimistic locking and the conversion of stored data.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type WBSElement, type WBSNode, type WBSProject, wbsProgress } from "@planning/shared";
import { ConflictError, ForbiddenError } from "../domain/errors.js";
import { MemoryMailer } from "../mail/Mailer.js";
import type { StorageAdapter } from "../storage/StorageAdapter.js";
import { serviceBackends } from "../testing/backends.js";
import { createFixture } from "../testing/fixture.js";
import { Services } from "./Services.js";
import type { ServiceContext } from "./support.js";

describe.each(serviceBackends)("WBS on $name", (backend) => {
  let storage: StorageAdapter;
  let cleanup: () => Promise<void>;
  let services: Services;
  let admin: ServiceContext;
  let projectId: string;
  /** Two hierarchies over the same work packages. */
  let org: WBSProject;
  let product: WBSProject;

  beforeEach(async () => {
    ({ storage, cleanup } = await backend.create());
    services = new Services(storage, {
      passwordMinLength: 8,
      roleMapping: {},
      allowSignUp: false,
      mailer: new MemoryMailer(),
    });
    const user = await services.users.setupFirstAdmin({
      username: "admin",
      displayName: "Admin",
      email: "",
      password: "secret123",
    });
    admin = { user, origin: "UI" };
    const project = await services.projects.create(admin, {
      name: "Apollo",
      projectType: "",
      description: "",
      parentProjectId: null,
    });
    projectId = project.id;
    org = await newWBS("Organisation", 1);
    product = await newWBS("Product", 2);
  });
  afterEach(async () => cleanup());

  const newWBS = (name: string, projectNumber: number) =>
    services.wbs.createWBSProject(admin, projectId, { name, description: "", projectNumber });
  const add = (
    wbs: WBSProject,
    title: string,
    parentId: string | null = null,
    isWorkPackage = true,
  ) =>
    services.wbs.createElement(admin, wbs.id, {
      wbsProjectId: wbs.id,
      isWorkPackage,
      parentId,
      title,
    });
  const summary = (wbs: WBSProject, title: string, parentId: string | null = null) =>
    add(wbs, title, parentId, false);
  const tree = (wbs: WBSProject) => services.wbs.getElementTree(admin, wbs.id);
  const node = async (wbs: WBSProject, id: string) =>
    (await tree(wbs)).find((n) => n.id === id) as WBSNode;
  const placed = (n: WBSNode | undefined) => n && [n.parentId, n.calculatedWBSCode];

  it("adds a work package to every WBS: where it was added, standalone elsewhere", async () => {
    const dept = await summary(org, "Department");
    const wp = await add(org, "Welding", dept.id);
    expect(placed(await node(org, wp.id))).toEqual([dept.id, "1.1"]);
    expect(placed(await node(product, wp.id))).toEqual([null, "1"]);
    // One added in the product WBS comes last at the top level of the others.
    const paint = await add(product, "Painting");
    expect(placed(await node(org, paint.id))).toEqual([null, "2"]);
    // A new WBS has every work package, standalone.
    const third = await newWBS("Phases", 3);
    expect((await tree(third)).map((n) => [n.title, n.parentId, n.calculatedWBSCode])).toEqual([
      ["Welding", null, "1"],
      ["Painting", null, "2"],
    ]);
  });

  it("keeps summary elements in their own WBS; only they have sub-elements", async () => {
    const dept = await summary(org, "Department");
    const wp = await add(org, "Welding");
    expect((await tree(product)).map((n) => n.id)).toEqual([wp.id]);
    await expect(add(org, "Sub", wp.id)).rejects.toThrow(/only summary elements/);
    await expect(add(product, "Sub", dept.id)).rejects.toThrow(/not in this WBS/);
    await expect(
      services.wbs.updateElement(admin, dept.id, {
        version: dept.version,
        wbsProjectId: product.id,
        title: "X",
      }),
    ).rejects.toThrow(/own WBS/);
  });

  it("arranges the work packages in each WBS on its own", async () => {
    const dept = await summary(org, "Department");
    const frame = await summary(product, "Frame");
    const wp = await add(org, "Welding", dept.id);
    await add(product, "Painting", frame.id);
    const inProduct = await node(product, wp.id);
    await services.wbs.updateElement(admin, wp.id, {
      version: wp.version,
      wbsProjectId: product.id,
      placementVersion: inProduct.placementVersion,
      parentId: frame.id,
    });
    expect(placed(await node(product, wp.id))).toEqual([frame.id, "1.2"]);
    expect(placed(await node(org, wp.id))).toEqual([dept.id, "1.1"]);
    // Title and description are the element's, the same in every WBS.
    await services.wbs.updateElement(admin, wp.id, {
      version: wp.version,
      wbsProjectId: org.id,
      title: "Welding work",
    });
    expect((await node(product, wp.id)).title).toBe("Welding work");
  });

  it("recalculates codes whenever the hierarchy changes", async () => {
    const [first, top] = [await summary(org, "First"), await summary(org, "Top")];
    const wp = await add(org, "Work", top.id);
    const codes = async () =>
      Object.fromEntries((await tree(org)).map((n) => [n.title, n.calculatedWBSCode]));
    const place = async (id: string, to: { parentId?: string | null; sortOrder?: number }) => {
      const { version, placementVersion } = await node(org, id);
      return services.wbs.updateElement(admin, id, { version, placementVersion, ...to });
    };
    expect(await codes()).toEqual({ First: "1", Top: "2", Work: "2.1" });
    await place(top.id, { sortOrder: 1 });
    expect(await codes()).toEqual({ Top: "1", Work: "1.1", First: "2" });
    // A new element at a place moves the ones after it.
    await services.wbs.createElement(admin, org.id, {
      wbsProjectId: org.id,
      title: "New",
      parentId: top.id,
      sortOrder: 1,
    });
    expect(await codes()).toMatchObject({ New: "1.1", Work: "1.2" });
    expect(await place(wp.id, { parentId: null })).toMatchObject({ calculatedWBSCode: "3" });
    // A delete closes the gap. The other WBS has its own places.
    await services.wbs.deleteElement(admin, first.id);
    expect(await codes()).toEqual({ Top: "1", New: "1.1", Work: "2" });
    expect((await node(product, wp.id)).calculatedWBSCode).toBe("1");
  });

  it("has one master WBS: the first created, until another is chosen or it is deleted", async () => {
    const masters = async () =>
      (await services.wbs.listWBSProjects(admin, projectId))
        .filter((w) => w.isMaster)
        .map((w) => w.name);
    const choose = async (wbs: WBSProject, isMaster: boolean) => {
      const { version } = (await services.wbs.getWBSProject(admin, wbs.id))!;
      return services.wbs.updateWBSProject(admin, wbs.id, { version, isMaster });
    };
    expect(await masters()).toEqual(["Organisation"]);
    const seen: string[] = [];
    services.events.subscribe((e) => seen.push(e.entityId));
    expect((await choose(product, true)).isMaster).toBe(true);
    expect(await masters()).toEqual(["Product"]);
    expect(seen.sort()).toEqual([org.id, product.id].sort());
    await choose(org, false); // not the master: nothing to clear
    await expect(choose(product, false)).rejects.toThrow(/always has a master/);
    expect(await masters()).toEqual(["Product"]);
    await services.wbs.deleteWBSProject(admin, product.id);
    expect(await masters()).toEqual(["Organisation"]);
    // Stored before there was a master.
    const { isMaster: _, ...old } = (await services.wbs.getWBSProject(admin, org.id))!;
    await storage.save("wbsProject", old as WBSProject);
    expect(await services.wbs.chooseMasters()).toBe(1);
    expect(await services.wbs.chooseMasters()).toBe(0);
    expect(await masters()).toEqual(["Organisation"]);
  });

  it("gives work packages the code of the master WBS in the other WBSes and in lists", async () => {
    const dept = await summary(org, "Department");
    const wp = await add(org, "Welding", dept.id);
    const frame = await summary(product, "Frame");
    expect(await node(org, wp.id)).toMatchObject({
      calculatedWBSCode: "1.1",
      masterWBSCode: null,
    });
    expect(await node(product, wp.id)).toMatchObject({
      calculatedWBSCode: "1",
      masterWBSCode: "1.1",
    });
    expect((await node(product, frame.id)).masterWBSCode).toBeNull();
    const first = await add(product, "Painting");
    expect(first).toMatchObject({ calculatedWBSCode: "3", masterWBSCode: "2" });
    const list = async () =>
      (await services.wbs.listWorkPackages(admin, projectId)).map((w) => [w.wbsCode, w.title]);
    expect(await list()).toEqual([
      ["1.1", "Welding"],
      ["2", "Painting"],
    ]);
    expect(
      (await services.wbs.getPlacements(admin, wp.id)).map((n) => n.calculatedWBSCode),
    ).toEqual(["1.1", "1"]);
    await services.wbs.updateWBSProject(admin, product.id, {
      version: product.version,
      isMaster: true,
    });
    expect(await node(org, wp.id)).toMatchObject({ calculatedWBSCode: "1.1", masterWBSCode: "1" });
    expect(await list()).toEqual([
      ["1", "Welding"],
      ["3", "Painting"],
    ]);
  });

  it("deletes a work package from every WBS, with its dependencies", async () => {
    const a = await add(org, "A");
    const b = await add(org, "B");
    await services.wbs.linkElements(admin, org.id, [a.id, b.id]);
    await services.wbs.deleteElement(admin, a.id);
    expect((await tree(org)).map((n) => n.id)).toEqual([b.id]);
    expect((await tree(product)).map((n) => n.id)).toEqual([b.id]);
    expect(await services.wbs.listDependencies(admin, product.id)).toEqual([]);
    expect(await services.wbs.getPlacements(admin, a.id)).toEqual([]);
  });

  it("deletes a summary element with the summaries below; its work packages become standalone", async () => {
    const dept = await summary(org, "Department");
    const team = await summary(org, "Team", dept.id);
    const a = await add(org, "A", dept.id);
    const b = await add(org, "B", team.id);
    const cascade = await services.wbs.deleteElement(admin, dept.id);
    expect(cascade).toMatchObject({ deletedElements: 2, liftedWorkPackages: 2 });
    expect(await services.wbs.getElement(admin, team.id)).toBeNull();
    expect((await tree(org)).map((n) => [n.title, n.parentId, n.calculatedWBSCode])).toEqual([
      ["B", null, "1"],
      ["A", null, "2"],
    ]);
    expect(placed(await node(product, a.id))).toEqual([null, "1"]);
    expect(placed(await node(product, b.id))).toEqual([null, "2"]);
  });

  it("deletes a WBS with its summary elements but keeps the work packages", async () => {
    const dept = await summary(org, "Department");
    const wp = await add(org, "Welding", dept.id);
    await services.wbs.deleteWBSProject(admin, org.id);
    expect(await services.wbs.getElement(admin, dept.id)).toBeNull();
    expect((await tree(product)).map((n) => n.id)).toEqual([wp.id]);
    expect((await services.wbs.listWorkPackages(admin, projectId)).map((e) => e.id)).toEqual([
      wp.id,
    ]);
  });

  it("rolls up the progress of work packages to summary elements and the WBS", async () => {
    const dept = await summary(org, "Department");
    const team = await summary(org, "Team", dept.id);
    const weld = await add(org, "Welding", team.id);
    const paint = await add(org, "Painting", dept.id);
    await add(org, "Other");
    expect((await node(org, weld.id)).progress).toBe(0);
    expect((await node(org, team.id)).progress).toBe(0);
    const set = await services.wbs.setElementProgress(admin, weld.id, 100);
    expect(set.progress).toBe(100);
    await services.wbs.updateElement(admin, paint.id, {
      version: (await node(org, paint.id)).version,
      progress: 50,
    });
    expect((await node(org, team.id)).progress).toBe(100);
    expect((await node(org, dept.id)).progress).toBe(75);
    expect(wbsProgress(await tree(org))).toBe(50);
    // A work package's progress is the same in every WBS; an empty summary has none.
    expect((await node(product, weld.id)).progress).toBe(100);
    expect((await node(org, (await summary(org, "Empty")).id)).progress).toBeNull();
    await expect(services.wbs.setElementProgress(admin, dept.id, 10)).rejects.toThrow(
      /summary element/,
    );
  });

  it("refuses changes based on an old version", async () => {
    const el = await add(org, "A");
    await add(org, "B");
    await services.wbs.updateElement(admin, el.id, { version: el.version, title: "New" });
    await expect(
      services.wbs.updateElement(admin, el.id, { version: el.version, title: "Old" }),
    ).rejects.toBeInstanceOf(ConflictError);
    const current = await node(org, el.id);
    await services.wbs.updateElement(admin, el.id, {
      version: current.version,
      placementVersion: current.placementVersion,
      sortOrder: 2,
    });
    await expect(
      services.wbs.updateElement(admin, el.id, {
        version: current.version,
        placementVersion: current.placementVersion,
        sortOrder: 1,
      }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("emits live-update events for WBS changes, so open panels reload", async () => {
    const seen: string[] = [];
    services.events.subscribe((e) => seen.push(`${e.entityType}:${e.action}:${e.projectId}`));
    const el = await add(org, "A");
    await services.wbs.updateElement(admin, el.id, { version: el.version, title: "New" });
    await services.wbs.deleteElement(admin, el.id);
    expect(seen).toEqual([
      `wbsElement:create:${projectId}`,
      `wbsElement:update:${projectId}`,
      `wbsElement:delete:${projectId}`,
    ]);
  });

  describe("dependencies", () => {
    const pairs = async (wbs: WBSProject) =>
      (await services.wbs.listDependencies(admin, wbs.id))
        .map((d) => `${d.fromElementId}>${d.toElementId}:${d.linkType}`)
        .sort();

    it("are project-wide between work packages, and in one WBS with a summary element", async () => {
      const dept = await summary(org, "Department");
      const [a, b] = [await add(org, "A"), await add(org, "B")];
      const [shared] = await services.wbs.linkElements(admin, org.id, [a.id, b.id]);
      const [own] = await services.wbs.linkElements(admin, org.id, [dept.id, b.id]);
      expect(shared!.wbsProjectId).toBeNull();
      expect(own!.wbsProjectId).toBe(org.id);
      expect(await pairs(product)).toEqual([`${a.id}>${b.id}:FS`]);
      expect(await pairs(org)).toEqual([`${a.id}>${b.id}:FS`, `${dept.id}>${b.id}:FS`].sort());
      // A summary element of another WBS cannot be linked from this one.
      await expect(
        services.wbs.addDependency(admin, product.id, {
          fromElementId: dept.id,
          toElementId: a.id,
        }),
      ).rejects.toThrow(/in this WBS/);
    });

    it("links selected elements in order with Finish-to-Start, skipping existing pairs", async () => {
      const [a, b, c] = [await add(org, "A"), await add(org, "B"), await add(org, "C")];
      await services.wbs.addDependency(admin, org.id, {
        fromElementId: a.id,
        toElementId: b.id,
        linkType: "SS",
        lagValue: 2,
        lagUnit: "d",
      });
      const created = await services.wbs.linkElements(admin, org.id, [a.id, b.id, c.id]);
      expect(created.map((d) => d.toElementId)).toEqual([c.id]);
      expect(await pairs(org)).toEqual([`${a.id}>${b.id}:SS`, `${b.id}>${c.id}:FS`].sort());
    });

    it("refuses loops and links within one branch, and saves nothing of a refused chain", async () => {
      const dept = await summary(org, "Department");
      const inside = await add(org, "Inside", dept.id);
      const other = await add(org, "Other");
      await expect(
        services.wbs.addDependency(admin, org.id, {
          fromElementId: dept.id,
          toElementId: inside.id,
        }),
      ).rejects.toThrow(/same branch/);
      await services.wbs.linkElements(admin, org.id, [inside.id, other.id]);
      await expect(
        services.wbs.linkElements(admin, org.id, [other.id, dept.id, inside.id]),
      ).rejects.toThrow();
      expect(await pairs(org)).toEqual([`${inside.id}>${other.id}:FS`]);
      // A loop through another WBS's view is refused too.
      await expect(
        services.wbs.linkElements(admin, product.id, [other.id, inside.id]),
      ).rejects.toThrow(/loop/);
    });

    it("refuses to move an element into the branch of an element it is linked to", async () => {
      const dept = await summary(org, "Department");
      const wp = await add(org, "Welding");
      await services.wbs.linkElements(admin, org.id, [dept.id, wp.id]);
      const current = await node(org, wp.id);
      await expect(
        services.wbs.updateElement(admin, wp.id, {
          version: wp.version,
          placementVersion: current.placementVersion,
          parentId: dept.id,
        }),
      ).rejects.toThrow(/same branch/);
    });

    it("changes type and lag, and goes with its elements", async () => {
      const dept = await summary(org, "Department");
      const [a, b] = [await add(org, "A", dept.id), await add(org, "B")];
      const [d] = await services.wbs.linkElements(admin, org.id, [a.id, b.id]);
      const changed = await services.wbs.updateDependency(admin, d!.id, {
        version: d!.version,
        linkType: "FF",
        lagValue: -1,
        lagUnit: "w",
      });
      expect(changed).toMatchObject({ linkType: "FF", lagValue: -1, lagUnit: "w" });
      await expect(
        services.wbs.updateDependency(admin, d!.id, { version: d!.version }),
      ).rejects.toBeInstanceOf(ConflictError);
      // Deleting the summary keeps its work packages and so their dependency.
      await services.wbs.deleteElement(admin, dept.id);
      expect(await pairs(org)).toHaveLength(1);
      await services.wbs.deleteElement(admin, a.id);
      expect(await pairs(org)).toEqual([]);
    });
  });

  it("converts elements and network links stored before placements", async () => {
    const now = new Date().toISOString();
    const meta = {
      version: 0,
      createdAt: now,
      createdBy: admin.user.id,
      updatedAt: now,
      updatedBy: admin.user.id,
    };
    const legacy = (
      id: string,
      title: string,
      parentId: string | null,
      code: string,
      full: string,
    ) =>
      ({
        ...meta,
        id,
        projectId,
        wbsProjectId: org.id,
        parentId,
        title,
        code,
        calculatedWBSCode: full,
        sortOrder: Number(code),
        wbsIndex: 1,
        isWorkPackage: false,
      }) satisfies WBSElement;
    const [top, leaf, other] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
    await storage.save("wbsElement", legacy(top, "Top", null, "1", "1"));
    await storage.save("wbsElement", legacy(leaf, "Leaf", top, "1", "1.1"));
    await storage.save("wbsElement", legacy(other, "Other", null, "2", "2"));
    const network = await services.activityNetwork.createNetwork(admin, projectId, {
      name: "Net",
      description: "",
      wbsProjectId: org.id,
    });
    await storage.save("activityNetworkLink", {
      ...meta,
      id: crypto.randomUUID(),
      projectId,
      activityNetworkId: network.id,
      fromWorkPackageId: leaf,
      toWorkPackageId: other,
      linkType: "SS",
      lagValue: 3,
      lagUnit: "d",
    });

    expect(await services.wbs.convertNetworkLinks()).toBe(1);
    expect(await services.wbs.convertToPlacements()).toBe(3);
    expect(await services.wbs.convertToPlacements()).toBe(0);

    expect((await tree(org)).map((n) => [n.title, n.isWorkPackage, n.calculatedWBSCode])).toEqual(
      expect.arrayContaining([
        ["Top", false, "1"],
        ["Leaf", true, "1.1"],
        ["Other", true, "2"],
      ]),
    );
    expect((await tree(product)).map((n) => [n.title, n.parentId, n.calculatedWBSCode])).toEqual([
      ["Leaf", null, "1"],
      ["Other", null, "2"],
    ]);
    expect(await services.activityNetwork.getNetworkDependencies(admin, network.id)).toMatchObject([
      { fromElementId: leaf, toElementId: other, linkType: "SS", wbsProjectId: null },
    ]);
    expect(await storage.query("activityNetworkLink", {})).toEqual([]);
    expect((await services.wbs.getElement(admin, leaf))?.code).toBeUndefined();
  });
});

describe.each(serviceBackends)("WBS access on $name", (backend) => {
  let storage: StorageAdapter;
  let cleanup: () => Promise<void>;
  beforeEach(async () => ({ storage, cleanup } = await backend.create()));
  afterEach(async () => cleanup());

  it("lets members read, editors of any plan change, and nobody else in", async () => {
    const f = await createFixture(storage);
    const { wbs, activityNetwork } = f.services;
    const projectId = f.project.id;
    const newWBS = { name: "House", description: "", projectNumber: 1 };
    const house = await wbs.createWBSProject(f.alice, projectId, newWBS);
    const add = (ctx: ServiceContext, title: string) =>
      wbs.createElement(ctx, house.id, { wbsProjectId: house.id, title });
    const [dig, pour] = [await add(f.alice, "Dig"), await add(f.bob, "Pour")];
    const [link] = await wbs.linkElements(f.alice, house.id, [dig.id, pour.id]);
    const newNet = { name: "Order", description: "", wbsProjectId: house.id };
    const net = await activityNetwork.createNetwork(f.alice, projectId, newNet);

    const reads: ((ctx: ServiceContext) => Promise<unknown>)[] = [
      (c) => wbs.listWBSProjects(c, projectId),
      (c) => wbs.getWBSProject(c, house.id),
      (c) => wbs.getElementTree(c, house.id),
      (c) => wbs.getElement(c, dig.id),
      (c) => wbs.getPlacements(c, dig.id),
      (c) => wbs.listWorkPackages(c, projectId),
      (c) => wbs.listDependencies(c, house.id),
      (c) => activityNetwork.listNetworks(c, projectId),
      (c) => activityNetwork.getNetwork(c, net.id),
      (c) => activityNetwork.getNetworkDependencies(c, net.id),
    ];
    const changes: ((ctx: ServiceContext) => Promise<unknown>)[] = [
      (c) => wbs.createWBSProject(c, projectId, newWBS),
      (c) => wbs.updateWBSProject(c, house.id, { version: house.version, name: "X" }),
      (c) => add(c, "X"),
      (c) => wbs.updateElement(c, dig.id, { version: dig.version, title: "X" }),
      (c) => wbs.addDependency(c, house.id, { fromElementId: dig.id, toElementId: pour.id }),
      (c) => wbs.linkElements(c, house.id, [dig.id, pour.id]),
      (c) => wbs.updateDependency(c, link!.id, { version: link!.version, linkType: "SS" }),
      (c) => wbs.deleteDependency(c, link!.id),
      (c) => wbs.deleteElement(c, dig.id),
      (c) => activityNetwork.createNetwork(c, projectId, newNet),
      (c) => activityNetwork.updateNetwork(c, net.id, { version: net.version, name: "X" }),
      (c) => activityNetwork.deleteNetwork(c, net.id),
      (c) => wbs.deleteWBSProject(c, house.id),
    ];
    for (const read of reads) {
      await expect(read(f.carol), String(read)).resolves.toBeTruthy();
      await expect(read(f.outsider), String(read)).rejects.toThrow(ForbiddenError);
    }
    for (const change of changes)
      for (const ctx of [f.carol, f.outsider])
        await expect(change(ctx), String(change)).rejects.toThrow(ForbiddenError);
    // Nothing was changed.
    expect(await wbs.getElementTree(f.carol, house.id)).toMatchObject([
      { title: "Dig", version: dig.version },
      { title: "Pour" },
    ]);
    expect(await wbs.listDependencies(f.carol, house.id)).toEqual([link]);
    expect(await activityNetwork.listNetworks(f.carol, projectId)).toEqual([net]);
  });

  it("logs every change, in the transaction of the change", async () => {
    const f = await createFixture(storage);
    const { wbs, activityNetwork, audit } = f.services;
    const ctx = f.alice;
    const projectId = f.project.id;
    const log = async () =>
      (await audit.list(ctx, projectId))
        .filter((e) => /wbs|network/.test(e.action))
        .map((e) => [e.action, e.details] as const);
    const house = await wbs.createWBSProject(ctx, projectId, {
      name: "House",
      description: "",
      projectNumber: 1,
    });
    const add = (title: string, isWorkPackage: boolean) =>
      wbs.createElement(ctx, house.id, { wbsProjectId: house.id, title, isWorkPackage });
    const ground = await add("Ground", false);
    const dig = await add("Dig", true);
    const pour = await add("Pour", true);
    const before = (await log()).length;

    const renamed = await wbs.updateElement(ctx, dig.id, { version: dig.version, title: "Dig up" });
    await wbs.updateElement(ctx, dig.id, { version: renamed.version, parentId: ground.id });
    await wbs.updateElement(ctx, dig.id, { version: renamed.version }); // changes nothing
    const [link] = await wbs.linkElements(ctx, house.id, [dig.id, pour.id]);
    const lagged = await wbs.updateDependency(ctx, link!.id, {
      version: link!.version,
      lagValue: 2,
      lagUnit: "d",
    });
    // Refused changes are not logged.
    await expect(
      wbs.updateDependency(ctx, link!.id, { version: link!.version, lagValue: 9 }),
    ).rejects.toThrow(ConflictError);
    await expect(
      wbs.addDependency(ctx, house.id, { fromElementId: pour.id, toElementId: dig.id }),
    ).rejects.toThrow();
    await wbs.deleteDependency(ctx, lagged.id);
    await wbs.addDependency(ctx, house.id, { fromElementId: pour.id, toElementId: dig.id });
    await wbs.deleteElement(ctx, ground.id);
    await wbs.deleteElement(ctx, dig.id);
    await activityNetwork.createNetwork(ctx, projectId, {
      name: "Order",
      description: "",
      wbsProjectId: house.id,
    });

    const all = await log();
    expect(all[0]).toEqual([
      "create_wbs_project",
      { name: "House", projectNumber: 1, isMaster: true },
    ]);
    const between = { fromTitle: "Dig up", toTitle: "Pour", linkType: "FS" };
    expect(all.slice(before)).toMatchObject([
      ["update_wbs_element", { title: "Dig up", changes: { title: "Dig up" } }],
      ["update_wbs_element", { title: "Dig up", changes: { parentId: ground.id } }],
      ["create_wbs_dependency", between],
      ["update_wbs_dependency", { ...between, lagValue: 2, lagUnit: "d" }],
      ["delete_wbs_dependency", between],
      ["create_wbs_dependency", { fromTitle: "Pour", toTitle: "Dig up" }],
      ["delete_wbs_element", { title: "Ground", deletedElements: 1, liftedWorkPackages: 1 }],
      ["delete_wbs_element", { title: "Dig up", isWorkPackage: true, removedLinks: 1 }],
      ["create_activity_network", { name: "Order", wbsProjectId: house.id }],
    ]);
  });

  it("refuses an activity network change based on an old version", async () => {
    const f = await createFixture(storage);
    const { activityNetwork } = f.services;
    const net = await activityNetwork.createNetwork(f.alice, f.project.id, {
      name: "Order",
      description: "",
      wbsProjectId: null,
    });
    const rename = (name: string) =>
      activityNetwork.updateNetwork(f.alice, net.id, { version: net.version, name });
    await rename("First");
    await expect(rename("Second")).rejects.toBeInstanceOf(ConflictError);
  });

  it("links a task only to a work package the user can read", async () => {
    const f = await createFixture(storage);
    const { wbs, items, projects } = f.services;
    const wbsIn = async (projectId: string) => {
      const w = await wbs.createWBSProject(f.admin, projectId, {
        name: "W",
        description: "",
        projectNumber: 1,
      });
      const add = (title: string, isWorkPackage: boolean) =>
        wbs.createElement(f.admin, w.id, { wbsProjectId: w.id, title, isWorkPackage });
      return { summary: await add("Summary", false), work: await add("Work", true) };
    };
    const own = await wbsIn(f.project.id);
    const secret = await projects.create(f.admin, {
      name: "Secret",
      projectType: "",
      description: "",
      parentProjectId: null,
    });
    const other = await wbsIn(secret.id);
    const create = (wbsWorkPackageId: string) =>
      items.create(f.alice, {
        planId: f.planA.id,
        parentId: null,
        name: "Task",
        start: "2026-01-05T00:00:00.000Z",
        duration: 1,
        granularity: "days",
        notes: "",
        ownership: "INTERNAL",
        wbsWorkPackageId,
      });
    const task = await create(own.work.id);
    expect(task.wbsWorkPackageId).toBe(own.work.id);
    const update = (wbsWorkPackageId: string | null) =>
      items.update(f.alice, task.id, { version: task.version, wbsWorkPackageId });
    const link = (id: string) => items.linkTaskToWorkPackage(f.alice, task.id, id);
    for (const attempt of [create, update, link]) {
      await expect(attempt(own.summary.id)).rejects.toThrow(/not to a summary element/);
      await expect(attempt(other.work.id)).rejects.toThrow(ForbiddenError);
      await expect(attempt(crypto.randomUUID())).rejects.toThrow(/not found/i);
    }
    expect((await items.get(f.alice, task.id)).wbsWorkPackageId).toBe(own.work.id);
    await update(null);
    expect((await items.get(f.alice, task.id)).wbsWorkPackageId ?? null).toBeNull();
  });

  it("creates a task in a plan for each work package, in WBS order, linked and scheduled by dependencies", async () => {
    const f = await createFixture(storage);
    const { wbs, items } = f.services;
    const w = await wbs.createWBSProject(f.admin, f.project.id, {
      name: "W",
      description: "",
      projectNumber: 1,
    });
    const add = (title: string, isWorkPackage = true, parentId: string | null = null) =>
      wbs.createElement(f.admin, w.id, { wbsProjectId: w.id, title, isWorkPackage, parentId });
    const spec = await add("Spec");
    const build = await add("Build");
    const design = await add("Design");
    const phase = await add("Phase", false);
    const test = await add("Test", true, phase.id);
    const dep = (from: string, to: string, extra: object = {}) =>
      wbs.addDependency(f.admin, w.id, { fromElementId: from, toElementId: to, ...extra });
    await dep(spec.id, design.id);
    await dep(design.id, build.id, { lagValue: 2, lagUnit: "d" });
    await dep(phase.id, build.id); // with a summary element: not used for tasks
    // Spec already has a task in plan A: Monday 5 to Friday 9 January.
    const specTask = await items.create(f.admin, {
      planId: f.planA.id,
      parentId: null,
      name: "Spec task",
      start: "2026-01-05T00:00:00.000Z",
      duration: 5,
      granularity: "days",
      notes: "",
      ownership: "INTERNAL",
      wbsWorkPackageId: spec.id,
    });
    const input = {
      planId: f.planA.id,
      start: "2026-01-05T00:00:00.000Z",
      duration: 2,
      granularity: "days" as const,
    };

    await expect(items.createForWorkPackages(f.carol, w.id, input)).rejects.toThrow(ForbiddenError);
    await expect(
      items.createForWorkPackages(f.alice, w.id, { ...input, planId: f.planB.id }),
    ).rejects.toThrow(ForbiddenError);

    const result = await items.createForWorkPackages(f.alice, w.id, input);
    expect(result.skipped).toBe(1);
    expect(result.dependencies).toBe(2);
    // In WBS order, numbered after the plan's tasks, at the top level, linked to their work packages.
    expect(
      result.tasks.map((t) => [
        t.name,
        t.taskNumber - specTask.taskNumber,
        t.parentId,
        t.wbsWorkPackageId,
      ]),
    ).toEqual([
      ["Build", 1, null, build.id],
      ["Design", 2, null, design.id],
      ["Test", 3, null, test.id],
    ]);
    const byName = new Map(result.tasks.map((t) => [t.name, t]));
    // Design after Spec (Friday 9) on Monday 12; Build two working days after Design (ends Tuesday 13).
    expect(byName.get("Design")).toMatchObject({
      start: "2026-01-12T00:00:00.000Z",
      end: "2026-01-14T00:00:00.000Z",
    });
    expect(byName.get("Build")).toMatchObject({
      start: "2026-01-16T00:00:00.000Z",
      end: "2026-01-20T00:00:00.000Z",
    });
    expect(byName.get("Test")!.start).toBe("2026-01-05T00:00:00.000Z");
    const view = await f.services.plans.getView(f.alice, f.planA.id);
    const links = view.dependencies
      .map(
        (d) =>
          `${view.items.find((t) => t.id === d.fromItemId)!.name}>${view.items.find((t) => t.id === d.toItemId)!.name} ${d.type}${d.lag}${d.lagUnit}`,
      )
      .sort();
    expect(links).toEqual(["Design>Build FS2days", "Spec task>Design FS0days"]);
    expect(view.dependencyIssues).toEqual([]);

    // Again: every work package has a task now.
    expect(await items.createForWorkPackages(f.alice, w.id, input)).toEqual({
      tasks: [],
      skipped: 4,
      dependencies: 0,
    });
    // Without skipping and without dependencies: every work package, all at the start.
    const again = await items.createForWorkPackages(f.admin, w.id, {
      ...input,
      planId: f.planB.id,
      skipLinked: false,
      linkDependencies: false,
    });
    expect(again.tasks.map((t) => [t.name, t.start])).toEqual(
      ["Spec", "Build", "Design", "Test"].map((n) => [n, input.start]),
    );
    expect(again.dependencies).toBe(0);
    // Below a summary element: only its work packages; a work package is refused.
    const below = await items.createForWorkPackages(f.admin, w.id, {
      ...input,
      planId: f.planB.id,
      skipLinked: false,
      summaryElementId: phase.id,
    });
    expect(below.tasks.map((t) => t.name)).toEqual(["Test"]);
    await expect(
      items.createForWorkPackages(f.admin, w.id, { ...input, summaryElementId: spec.id }),
    ).rejects.toThrow(/summary element/);
  });

  it("lists a work package's tasks from every plan, and tells its project of changes", async () => {
    const f = await createFixture(storage);
    const { wbs, items, projects, plans } = f.services;
    const w = await wbs.createWBSProject(f.admin, f.project.id, {
      name: "W",
      description: "",
      projectNumber: 1,
    });
    const add = (title: string, isWorkPackage: boolean) =>
      wbs.createElement(f.admin, w.id, { wbsProjectId: w.id, title, isWorkPackage });
    const [work, summary] = [await add("Work", true), await add("Summary", false)];
    const other = await projects.create(f.admin, {
      name: "Other",
      projectType: "",
      description: "",
      parentProjectId: null,
    });
    const otherPlan = await plans.create(f.admin, other.id, {
      name: "Secret",
      planType: "x",
      description: "",
      ownerPartyId: null,
    });
    const create = (planId: string, name: string, start: string, duration = 2) =>
      items.create(f.admin, {
        planId,
        parentId: null,
        name,
        start,
        duration,
        granularity: "days",
        notes: "",
        ownership: "INTERNAL",
      });
    const late = await create(f.planA.id, "Late", "2026-02-02T00:00:00.000Z");
    const early = await create(f.planB.id, "Early", "2026-01-05T00:00:00.000Z", 0);
    const foreign = await create(otherPlan.id, "Foreign", "2026-01-12T00:00:00.000Z");
    for (const t of [late, early, foreign])
      await items.linkTaskToWorkPackage(f.admin, t.id, work.id);

    const names = async (ctx: ServiceContext) => {
      const { tasks, hidden } = await wbs.tasksOfWorkPackage(ctx, work.id);
      return [tasks.map((t) => `${t.planName}: ${t.name}`), hidden];
    };
    const [a, b] = [f.planA.name, f.planB.name];
    expect(await names(f.admin)).toEqual([[`${b}: Early`, "Secret: Foreign", `${a}: Late`], 0]);
    expect(await names(f.carol)).toEqual([[`${b}: Early`, `${a}: Late`], 1]);
    expect((await wbs.tasksOfWorkPackage(f.carol, work.id)).tasks[1]).toMatchObject({
      taskId: late.id,
      planId: f.planA.id,
      taskNumber: late.taskNumber,
      finish: "2026-02-03T23:59:59.999Z",
    });
    expect(await wbs.tasksOfWorkPackage(f.carol, summary.id)).toEqual({ tasks: [], hidden: 0 });
    await expect(wbs.tasksOfWorkPackage(f.outsider, work.id)).rejects.toThrow(ForbiddenError);

    // Usage per work package: product links and tasks (also those the user cannot read).
    const product = (title: string) =>
      f.services.products.create(f.admin, f.project.id, { title, productType: "DOCUMENT" });
    const [spec, report] = [await product("Spec"), await product("Report")];
    for (const [p, direction] of [
      [spec, "INPUT"],
      [spec, "OUTPUT"],
      [report, "OUTPUT"],
    ] as const)
      await f.services.products.addLink(f.admin, p.id, {
        direction,
        configurationId: null,
        wbsElementId: work.id,
      });
    const lone = await add("Lone", true);
    expect(await wbs.workPackageUsage(f.carol, f.project.id)).toEqual({
      [work.id]: { inputProducts: 1, outputProducts: 2, tasks: 3 },
      [lone.id]: { inputProducts: 0, outputProducts: 0, tasks: 0 },
    });
    await expect(wbs.workPackageUsage(f.outsider, f.project.id)).rejects.toThrow(ForbiddenError);

    // All links of a project, or of one plan, task or work package.
    const links = async (ctx: ServiceContext, projectId: string, filter = {}) => {
      const { links, hidden } = await wbs.listTaskLinks(ctx, projectId, filter);
      return [links.map((l) => `${l.name} > ${l.workPackageCode} ${l.workPackageTitle}`), hidden];
    };
    await create(f.planA.id, "Not linked", "2026-01-05T00:00:00.000Z");
    const all = ["Early > 1 Work", "Foreign > 1 Work", "Late > 1 Work"];
    expect(await links(f.admin, f.project.id)).toEqual([all, 0]);
    expect(await links(f.admin, f.project.id, { workPackageId: work.id })).toEqual([all, 0]);
    expect(await links(f.admin, other.id)).toEqual([[all[1]], 0]);
    expect(await links(f.carol, f.project.id)).toEqual([[all[0], all[2]], 1]);
    expect(await links(f.carol, f.project.id, { planId: f.planA.id })).toEqual([[all[2]], 0]);
    expect(await links(f.carol, f.project.id, { taskId: early.id })).toEqual([[all[0]], 0]);
    expect(await links(f.carol, f.project.id, { planId: f.planA.id, taskId: early.id })).toEqual([
      [],
      0,
    ]);
    await expect(links(f.carol, f.project.id, { taskId: crypto.randomUUID() })).rejects.toThrow(
      /not found/i,
    );
    await expect(links(f.carol, other.id)).rejects.toThrow(ForbiddenError);
    // A work package in a project the user cannot read: its id only.
    const hiddenWBS = await wbs.createWBSProject(f.admin, other.id, {
      name: "H",
      description: "",
      projectNumber: 1,
    });
    const secret = await wbs.createElement(f.admin, hiddenWBS.id, {
      wbsProjectId: hiddenWBS.id,
      title: "Secret work",
    });
    await items.linkTaskToWorkPackage(f.admin, late.id, secret.id);
    expect(
      (await wbs.listTaskLinks(f.carol, f.project.id, { taskId: late.id })).links,
    ).toMatchObject([{ workPackageId: secret.id, workPackageTitle: null, workPackageCode: null }]);
    await items.linkTaskToWorkPackage(f.admin, late.id, work.id);

    // The WBS's project hears of the unlinking of a task in another project.
    const heard: (string | null)[] = [];
    f.services.events.subscribe((e) => heard.push(e.projectId));
    await items.unlinkTaskFromWorkPackage(f.admin, foreign.id);
    expect(heard.sort()).toEqual([f.project.id, other.id].sort());
    expect(await names(f.carol)).toEqual([[`${b}: Early`, `${a}: Late`], 0]);
  });
});
