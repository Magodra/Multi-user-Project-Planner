/**
 * WBS elements on both backends: work packages shared by every WBS, summary
 * elements in one, each WBS's own hierarchy and codes, deletes, dependencies,
 * optimistic locking and the conversion of stored data.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { WBSElement, WBSNode, WBSProject } from "@planning/shared";
import { ConflictError } from "../domain/errors.js";
import { MemoryMailer } from "../mail/Mailer.js";
import type { StorageAdapter } from "../storage/StorageAdapter.js";
import { serviceBackends } from "../testing/backends.js";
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
    services.wbs.createWBSProject(
      projectId,
      { name, description: "", projectNumber },
      admin.user.id,
    );
  const add = (
    wbs: WBSProject,
    title: string,
    code: string,
    parentId: string | null = null,
    isWorkPackage = true,
  ) =>
    services.wbs.createElement(
      wbs.id,
      { wbsProjectId: wbs.id, isWorkPackage, parentId, title, code },
      admin.user.id,
    );
  const summary = (wbs: WBSProject, title: string, code: string, parentId: string | null = null) =>
    add(wbs, title, code, parentId, false);
  const tree = (wbs: WBSProject) => services.wbs.getElementTree(wbs.id);
  const node = async (wbs: WBSProject, id: string) =>
    (await tree(wbs)).find((n) => n.id === id) as WBSNode;
  const placed = (n: WBSNode | undefined) => n && [n.parentId, n.calculatedWBSCode];

  it("adds a work package to every WBS: where it was added, standalone elsewhere", async () => {
    const dept = await summary(org, "Department", "1");
    const wp = await add(org, "Welding", "1", dept.id);
    expect(placed(await node(org, wp.id))).toEqual([dept.id, "1.1"]);
    expect(placed(await node(product, wp.id))).toEqual([null, "1"]);
    // One added in the product WBS gets the next free top-level code in the others.
    const paint = await add(product, "Painting", "5");
    expect(placed(await node(org, paint.id))).toEqual([null, "2"]);
    // A new WBS has every work package, standalone.
    const third = await newWBS("Phases", 3);
    expect((await tree(third)).map((n) => [n.title, n.parentId, n.code])).toEqual([
      ["Welding", null, "1"],
      ["Painting", null, "2"],
    ]);
  });

  it("keeps summary elements in their own WBS; only they have sub-elements", async () => {
    const dept = await summary(org, "Department", "1");
    const wp = await add(org, "Welding", "2");
    expect((await tree(product)).map((n) => n.id)).toEqual([wp.id]);
    await expect(add(org, "Sub", "1", wp.id)).rejects.toThrow(/only summary elements/);
    await expect(add(product, "Sub", "1", dept.id)).rejects.toThrow(/not in this WBS/);
    await expect(
      services.wbs.updateElement(
        dept.id,
        { version: dept.version, wbsProjectId: product.id, title: "X" },
        admin.user.id,
      ),
    ).rejects.toThrow(/own WBS/);
  });

  it("arranges the work packages in each WBS on its own", async () => {
    const dept = await summary(org, "Department", "1");
    const frame = await summary(product, "Frame", "1");
    const wp = await add(org, "Welding", "1", dept.id);
    const inProduct = await node(product, wp.id);
    await services.wbs.updateElement(
      wp.id,
      {
        version: wp.version,
        wbsProjectId: product.id,
        placementVersion: inProduct.placementVersion,
        parentId: frame.id,
        code: "3",
      },
      admin.user.id,
    );
    expect(placed(await node(product, wp.id))).toEqual([frame.id, "1.3"]);
    expect(placed(await node(org, wp.id))).toEqual([dept.id, "1.1"]);
    // Title and description are the element's, the same in every WBS.
    await services.wbs.updateElement(
      wp.id,
      { version: wp.version, wbsProjectId: org.id, title: "Welding work" },
      admin.user.id,
    );
    expect((await node(product, wp.id)).title).toBe("Welding work");
  });

  it("recomputes the full codes below an element whose code changes", async () => {
    const top = await summary(org, "Top", "1");
    const mid = await summary(org, "Mid", "1", top.id);
    const wp = await add(org, "Work", "2", mid.id);
    await services.wbs.updateElement(
      top.id,
      { version: top.version, placementVersion: top.placementVersion, code: "7" },
      admin.user.id,
    );
    expect((await node(org, mid.id)).calculatedWBSCode).toBe("7.1");
    expect((await node(org, wp.id)).calculatedWBSCode).toBe("7.1.2");
    expect((await node(product, wp.id)).calculatedWBSCode).toBe("1");
  });

  it("deletes a work package from every WBS, with its dependencies", async () => {
    const a = await add(org, "A", "1");
    const b = await add(org, "B", "2");
    await services.wbs.linkElements(org.id, [a.id, b.id], admin.user.id);
    await services.wbs.deleteElement(a.id, admin.user.id);
    expect((await tree(org)).map((n) => n.id)).toEqual([b.id]);
    expect((await tree(product)).map((n) => n.id)).toEqual([b.id]);
    expect(await services.wbs.listDependencies(product.id)).toEqual([]);
    expect(await services.wbs.getPlacements(a.id)).toEqual([]);
  });

  it("deletes a summary element with the summaries below; its work packages become standalone", async () => {
    const dept = await summary(org, "Department", "1");
    const team = await summary(org, "Team", "1", dept.id);
    const a = await add(org, "A", "2", dept.id);
    const b = await add(org, "B", "1", team.id);
    const cascade = await services.wbs.deleteElement(dept.id, admin.user.id);
    expect(cascade).toMatchObject({ deletedElements: 2, liftedWorkPackages: 2 });
    expect(await services.wbs.getElement(team.id)).toBeNull();
    const after = await tree(org);
    expect(after.map((n) => [n.title, n.parentId, n.code]).sort()).toEqual([
      ["A", null, expect.any(String)],
      ["B", null, expect.any(String)],
    ]);
    expect(new Set(after.map((n) => n.code)).size).toBe(2);
    expect(placed(await node(product, a.id))).toEqual([null, "1"]);
    expect(placed(await node(product, b.id))).toEqual([null, "2"]);
  });

  it("deletes a WBS with its summary elements but keeps the work packages", async () => {
    const dept = await summary(org, "Department", "1");
    const wp = await add(org, "Welding", "1", dept.id);
    await services.wbs.deleteWBSProject(org.id, admin.user.id);
    expect(await services.wbs.getElement(dept.id)).toBeNull();
    expect((await tree(product)).map((n) => n.id)).toEqual([wp.id]);
    expect((await services.wbs.listWorkPackages(projectId)).map((e) => e.id)).toEqual([wp.id]);
  });

  it("refuses changes based on an old version", async () => {
    const el = await add(org, "A", "1");
    await services.wbs.updateElement(el.id, { version: el.version, title: "New" }, admin.user.id);
    await expect(
      services.wbs.updateElement(el.id, { version: el.version, title: "Old" }, admin.user.id),
    ).rejects.toBeInstanceOf(ConflictError);
    const current = await node(org, el.id);
    await services.wbs.updateElement(
      el.id,
      { version: current.version, placementVersion: current.placementVersion, code: "2" },
      admin.user.id,
    );
    await expect(
      services.wbs.updateElement(
        el.id,
        { version: current.version, placementVersion: current.placementVersion, code: "3" },
        admin.user.id,
      ),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("emits live-update events for WBS changes, so open panels reload", async () => {
    const seen: string[] = [];
    services.events.subscribe((e) => seen.push(`${e.entityType}:${e.action}:${e.projectId}`));
    const el = await add(org, "A", "1");
    await services.wbs.updateElement(el.id, { version: el.version, title: "New" }, admin.user.id);
    await services.wbs.deleteElement(el.id, admin.user.id);
    expect(seen).toEqual([
      `wbsElement:create:${projectId}`,
      `wbsElement:update:${projectId}`,
      `wbsElement:delete:${projectId}`,
    ]);
  });

  describe("dependencies", () => {
    const pairs = async (wbs: WBSProject) =>
      (await services.wbs.listDependencies(wbs.id))
        .map((d) => `${d.fromElementId}>${d.toElementId}:${d.linkType}`)
        .sort();

    it("are project-wide between work packages, and in one WBS with a summary element", async () => {
      const dept = await summary(org, "Department", "1");
      const [a, b] = [await add(org, "A", "2"), await add(org, "B", "3")];
      const [shared] = await services.wbs.linkElements(org.id, [a.id, b.id], admin.user.id);
      const [own] = await services.wbs.linkElements(org.id, [dept.id, b.id], admin.user.id);
      expect(shared!.wbsProjectId).toBeNull();
      expect(own!.wbsProjectId).toBe(org.id);
      expect(await pairs(product)).toEqual([`${a.id}>${b.id}:FS`]);
      expect(await pairs(org)).toEqual([`${a.id}>${b.id}:FS`, `${dept.id}>${b.id}:FS`].sort());
      // A summary element of another WBS cannot be linked from this one.
      await expect(
        services.wbs.addDependency(
          product.id,
          { fromElementId: dept.id, toElementId: a.id },
          admin.user.id,
        ),
      ).rejects.toThrow(/in this WBS/);
    });

    it("links selected elements in order with Finish-to-Start, skipping existing pairs", async () => {
      const [a, b, c] = [
        await add(org, "A", "1"),
        await add(org, "B", "2"),
        await add(org, "C", "3"),
      ];
      await services.wbs.addDependency(
        org.id,
        { fromElementId: a.id, toElementId: b.id, linkType: "SS", lagValue: 2, lagUnit: "d" },
        admin.user.id,
      );
      const created = await services.wbs.linkElements(org.id, [a.id, b.id, c.id], admin.user.id);
      expect(created.map((d) => d.toElementId)).toEqual([c.id]);
      expect(await pairs(org)).toEqual([`${a.id}>${b.id}:SS`, `${b.id}>${c.id}:FS`].sort());
    });

    it("refuses loops and links within one branch, and saves nothing of a refused chain", async () => {
      const dept = await summary(org, "Department", "1");
      const inside = await add(org, "Inside", "1", dept.id);
      const other = await add(org, "Other", "2");
      await expect(
        services.wbs.addDependency(
          org.id,
          { fromElementId: dept.id, toElementId: inside.id },
          admin.user.id,
        ),
      ).rejects.toThrow(/same branch/);
      await services.wbs.linkElements(org.id, [inside.id, other.id], admin.user.id);
      await expect(
        services.wbs.linkElements(org.id, [other.id, dept.id, inside.id], admin.user.id),
      ).rejects.toThrow();
      expect(await pairs(org)).toEqual([`${inside.id}>${other.id}:FS`]);
      // A loop through another WBS's view is refused too.
      await expect(
        services.wbs.linkElements(product.id, [other.id, inside.id], admin.user.id),
      ).rejects.toThrow(/loop/);
    });

    it("refuses to move an element into the branch of an element it is linked to", async () => {
      const dept = await summary(org, "Department", "1");
      const wp = await add(org, "Welding", "2");
      await services.wbs.linkElements(org.id, [dept.id, wp.id], admin.user.id);
      const current = await node(org, wp.id);
      await expect(
        services.wbs.updateElement(
          wp.id,
          { version: wp.version, placementVersion: current.placementVersion, parentId: dept.id },
          admin.user.id,
        ),
      ).rejects.toThrow(/same branch/);
    });

    it("changes type and lag, and goes with its elements", async () => {
      const dept = await summary(org, "Department", "1");
      const [a, b] = [await add(org, "A", "1", dept.id), await add(org, "B", "2")];
      const [d] = await services.wbs.linkElements(org.id, [a.id, b.id], admin.user.id);
      const changed = await services.wbs.updateDependency(
        d!.id,
        { version: d!.version, linkType: "FF", lagValue: -1, lagUnit: "w" },
        admin.user.id,
      );
      expect(changed).toMatchObject({ linkType: "FF", lagValue: -1, lagUnit: "w" });
      await expect(
        services.wbs.updateDependency(d!.id, { version: d!.version }, admin.user.id),
      ).rejects.toBeInstanceOf(ConflictError);
      // Deleting the summary keeps its work packages and so their dependency.
      await services.wbs.deleteElement(dept.id, admin.user.id);
      expect(await pairs(org)).toHaveLength(1);
      await services.wbs.deleteElement(a.id, admin.user.id);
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
    const network = await services.activityNetwork.createNetwork(
      projectId,
      { name: "Net", description: "", wbsProjectId: org.id },
      admin.user.id,
    );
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
    expect((await tree(product)).map((n) => [n.title, n.parentId, n.code])).toEqual([
      ["Leaf", null, "1"],
      ["Other", null, "2"],
    ]);
    expect(await services.activityNetwork.getNetworkDependencies(network.id)).toMatchObject([
      { fromElementId: leaf, toElementId: other, linkType: "SS", wbsProjectId: null },
    ]);
    expect(await storage.query("activityNetworkLink", {})).toEqual([]);
    expect((await services.wbs.getElement(leaf))?.code).toBeUndefined();
  });
});
