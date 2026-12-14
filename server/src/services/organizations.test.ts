/**
 * Organizations on both backends: positions and their hierarchy, assistants,
 * 2nd and 3rd reporting lines, holders (project members), departments,
 * deleting, access rules; and project members as resources of tasks, work
 * packages and products.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  type CreatePositionInput,
  type OrgPosition,
  type Organization,
  connectorOf,
  lineLabelOf,
} from "@planning/shared";
import { ForbiddenError, RuleViolationError, ValidationError } from "../domain/errors.js";
import type { StorageAdapter } from "../storage/StorageAdapter.js";
import { serviceBackends } from "../testing/backends.js";
import { type Fixture, createFixture } from "../testing/fixture.js";

describe.each(serviceBackends)("Organizations on $name", (backend) => {
  let storage: StorageAdapter;
  let cleanup: () => Promise<void>;
  let f: Fixture;
  let org: Organization;

  beforeEach(async () => {
    ({ storage, cleanup } = await backend.create());
    f = await createFixture(storage);
    org = await f.services.organizations.create(f.alice, f.project.id, { name: "Project team" });
  });
  afterEach(async () => cleanup());

  const add = (title: string, input: Omit<CreatePositionInput, "title"> = {}) =>
    f.services.organizations.createPosition(f.alice, org.id, { title, ...input });
  const positions = () => f.services.organizations.positions(f.carol, org.id);
  const fresh = async (p: OrgPosition) => (await positions()).find((x) => x.id === p.id)!;
  const titles = async () => (await positions()).map((p) => `${p.title}:${p.sortOrder}`);

  it("builds the hierarchy in order, held by project members", async () => {
    const pm = await add("Project manager", { userId: f.alice.user.id });
    const lead = await add("Technical lead", { parentId: pm.id, userId: f.bob.user.id });
    await add("Quality", { parentId: pm.id });
    await add("Planner", { parentId: pm.id, sortOrder: 1 });
    await add("Developer", { parentId: lead.id });
    expect(await titles()).toEqual([
      "Project manager:1",
      "Planner:1",
      "Technical lead:2",
      "Developer:1",
      "Quality:3",
    ]);
    expect(pm).toMatchObject({ userId: f.alice.user.id, assistant: false, reportsTo: [] });
    const audit = await f.services.audit.list(f.admin, f.project.id, pm.id);
    expect(audit.map((e) => e.action)).toEqual(["create"]);
  });

  it("lists every position of the project's organizations", async () => {
    await add("Project manager", { userId: f.alice.user.id });
    const board = await f.services.organizations.create(f.alice, f.project.id, { name: "Board" });
    await f.services.organizations.createPosition(f.alice, board.id, { title: "Chair" });
    const all = await f.services.organizations.projectPositions(f.carol, f.project.id);
    expect(all.map((p) => p.title)).toEqual(["Chair", "Project manager"]);
    await expect(
      f.services.organizations.projectPositions(f.outsider, f.project.id),
    ).rejects.toThrow(ForbiddenError);
  });

  it("keeps where reporting lines end on the boxes and how they are routed", async () => {
    const pm = await add("Project manager");
    const qa = await add("Quality", { parentId: pm.id });
    const lead = await add("Lead", { parentId: pm.id });
    const line = { managerId: lead.id, level: 2 as const };
    const saved = await f.services.organizations.updatePosition(f.alice, qa.id, {
      version: qa.version,
      reportsTo: [{ ...line, fromAnchor: { x: 1, y: 0.25 }, toAnchor: { x: -1, y: 0 } }],
    });
    expect((await fresh(saved)).reportsTo).toEqual([
      { ...line, fromAnchor: { x: 1, y: 0.25 }, toAnchor: { x: -1, y: 0 } },
    ]);
    await expect(
      f.services.organizations.updatePosition(f.alice, qa.id, {
        version: saved.version,
        reportsTo: [{ ...line, fromAnchor: { x: 2, y: 0 } }],
      }),
    ).rejects.toThrow();
    // The route through bends (corners of a right-angled line).
    const bends = [
      { x: -40, y: 20 },
      { x: 60.5, y: 20 },
    ];
    const routed = await f.services.organizations.updatePosition(f.alice, qa.id, {
      version: saved.version,
      reportsTo: [{ ...line, bends, span: { x: 420, y: -200 } }],
    });
    expect((await fresh(routed)).reportsTo).toEqual([
      { ...line, bends, span: { x: 420, y: -200 } },
    ]);
    await expect(
      f.services.organizations.updatePosition(f.alice, qa.id, {
        version: routed.version,
        reportsTo: [{ ...line, bends: Array.from({ length: 51 }, () => ({ x: 0, y: 0 })) }],
      }),
    ).rejects.toThrow();
  });

  it("keeps the names of the reporting lines, default when empty", async () => {
    const { organizations } = f.services;
    expect(lineLabelOf(org, 2)).toBe("2nd reporting");
    const saved = await organizations.update(f.alice, org.id, {
      version: org.version,
      lineLabels: { "2": "  Functional ", "3": "" },
    });
    expect(saved.lineLabels).toEqual({ "2": "Functional" });
    expect([lineLabelOf(saved, 2), lineLabelOf(saved, 3)]).toEqual(["Functional", "3rd reporting"]);
    const board = await organizations.create(f.alice, f.project.id, {
      name: "Board",
      lineLabels: { "3": "Advisory" },
    });
    expect(lineLabelOf(await organizations.get(f.carol, board.id), 3)).toBe("Advisory");
    await expect(
      organizations.update(f.alice, org.id, {
        version: saved.version,
        lineLabels: { "2": "x".repeat(61) },
      }),
    ).rejects.toThrow();
  });

  it("keeps how the reporting lines are drawn, per level", async () => {
    const { organizations } = f.services;
    expect(connectorOf(org, 2)).toBe("curved");
    const saved = await organizations.update(f.alice, org.id, {
      version: org.version,
      connectors: { "2": "orthogonal", "3": "straight" },
    });
    expect([connectorOf(saved, 2), connectorOf(saved, 3)]).toEqual(["orthogonal", "straight"]);
    expect((await organizations.get(f.carol, org.id)).connectors).toEqual({
      "2": "orthogonal",
      "3": "straight",
    });
    const board = await organizations.create(f.alice, f.project.id, {
      name: "Board",
      connectors: { "3": "orthogonal" },
    });
    expect([connectorOf(board, 2), connectorOf(board, 3)]).toEqual(["curved", "orthogonal"]);
    await expect(
      organizations.update(f.alice, org.id, {
        version: saved.version,
        connectors: { "2": "zigzag" as never },
      }),
    ).rejects.toThrow();
  });

  it("lets editors change organizations, viewers read them, and outsiders neither", async () => {
    await expect(add("Nobody")).resolves.toBeTruthy();
    await expect(
      f.services.organizations.createPosition(f.carol, org.id, { title: "X" }),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      f.services.organizations.create(f.carol, f.project.id, { name: "X" }),
    ).rejects.toThrow(ForbiddenError);
    await expect(f.services.organizations.positions(f.outsider, org.id)).rejects.toThrow(
      ForbiddenError,
    );
    expect(await f.services.organizations.list(f.carol, f.project.id)).toHaveLength(1);
  });

  it("only gives positions to members of the project", async () => {
    await expect(add("Sponsor", { userId: f.outsider.user.id })).rejects.toThrow(
      "outsider is not a member of the project",
    );
    const pm = await add("Project manager");
    await expect(
      f.services.organizations.updatePosition(f.alice, pm.id, {
        version: pm.version,
        userId: f.outsider.user.id,
      }),
    ).rejects.toThrow(ValidationError);
  });

  it("places assistants beside a manager, never on top or with subordinates", async () => {
    const pm = await add("Project manager");
    await expect(add("Assistant", { assistant: true })).rejects.toThrow(RuleViolationError);
    const assistant = await add("Assistant", { parentId: pm.id, assistant: true });
    await expect(add("Trainee", { parentId: assistant.id })).rejects.toThrow(
      "'Assistant' is an assistant and has no subordinates",
    );
    const lead = await add("Lead", { parentId: pm.id });
    await add("Developer", { parentId: lead.id });
    await expect(
      f.services.organizations.updatePosition(f.alice, lead.id, {
        version: lead.version,
        assistant: true,
      }),
    ).rejects.toThrow("'Lead' has subordinates, so it cannot be an assistant");
  });

  it("refuses a position under itself or its subordinates", async () => {
    const pm = await add("Project manager");
    const lead = await add("Lead", { parentId: pm.id });
    const dev = await add("Developer", { parentId: lead.id });
    await expect(
      f.services.organizations.updatePosition(f.alice, pm.id, {
        version: pm.version,
        parentId: dev.id,
      }),
    ).rejects.toThrow(RuleViolationError);
  });

  it("keeps 2nd and 3rd reporting lines to other managers", async () => {
    const pm = await add("Project manager");
    const qa = await add("Quality manager", { parentId: pm.id });
    const lead = await add("Lead", { parentId: pm.id });
    const dev = await add("Developer", {
      parentId: lead.id,
      reportsTo: [
        { managerId: qa.id, level: 2 },
        { managerId: pm.id, level: 3 },
      ],
    });
    expect(dev.reportsTo).toEqual([
      { managerId: qa.id, level: 2 },
      { managerId: pm.id, level: 3 },
    ]);
    const update = (p: OrgPosition, reportsTo: OrgPosition["reportsTo"]) =>
      f.services.organizations.updatePosition(f.alice, p.id, { version: p.version, reportsTo });
    // Not to its primary manager, not to itself, not to a subordinate, each once.
    await expect(update(dev, [{ managerId: lead.id, level: 2 }])).rejects.toThrow(
      "already reports to 'Lead'",
    );
    await expect(update(dev, [{ managerId: dev.id, level: 2 }])).rejects.toThrow(
      RuleViolationError,
    );
    await expect(update(lead, [{ managerId: dev.id, level: 2 }])).rejects.toThrow(
      "which reports to it",
    );
    await expect(
      update(dev, [
        { managerId: qa.id, level: 2 },
        { managerId: qa.id, level: 3 },
      ]),
    ).rejects.toThrow(RuleViolationError);
    // Moved under its 2nd-line manager, that line becomes the primary one.
    const moved = await f.services.organizations.updatePosition(f.alice, dev.id, {
      version: dev.version,
      parentId: qa.id,
    });
    expect(moved.reportsTo).toEqual([{ managerId: pm.id, level: 3 }]);
  });

  it("moves positions and renumbers the siblings on both sides", async () => {
    const pm = await add("Project manager");
    const a = await add("A", { parentId: pm.id });
    const b = await add("B", { parentId: pm.id });
    await add("C", { parentId: pm.id });
    await f.services.organizations.updatePosition(f.alice, a.id, {
      version: a.version,
      parentId: b.id,
    });
    expect(await titles()).toEqual(["Project manager:1", "B:1", "A:1", "C:2"]);
    const c = (await positions()).find((p) => p.title === "C")!;
    await f.services.organizations.updatePosition(f.alice, c.id, {
      version: c.version,
      sortOrder: 1,
    });
    expect(await titles()).toEqual(["Project manager:1", "C:1", "B:2", "A:1"]);
  });

  it("deletes a position: its subordinates take its place, lines to it go", async () => {
    const pm = await add("Project manager");
    const first = await add("First", { parentId: pm.id });
    const lead = await add("Lead", { parentId: pm.id });
    await add("Last", { parentId: pm.id });
    const x = await add("X", { parentId: lead.id });
    await add("Y", { parentId: lead.id });
    const other = await add("Other", {
      parentId: first.id,
      reportsTo: [{ managerId: lead.id, level: 2 }],
    });
    await f.services.organizations.deletePosition(f.alice, lead.id);
    expect(await titles()).toEqual([
      "Project manager:1",
      "First:1",
      "Other:1",
      "X:2",
      "Y:3",
      "Last:4",
    ]);
    expect((await fresh(other)).reportsTo).toEqual([]);
    expect((await fresh(x)).parentId).toBe(pm.id);
  });

  it("colours positions by department, and clears them when it is deleted", async () => {
    const eng = await f.services.organizations.createDepartment(f.alice, f.project.id, {
      name: "Engineering",
      color: "#15803d",
      style: "filled",
    });
    expect(eng).toMatchObject({ color: "#15803d", style: "filled" });
    await expect(
      f.services.organizations.createDepartment(f.alice, f.project.id, { name: "engineering" }),
    ).rejects.toThrow("already a department");
    await expect(
      f.services.organizations.createDepartment(f.alice, f.project.id, {
        name: "Bad",
        color: "green",
      }),
    ).rejects.toThrow();
    const lead = await add("Lead", { departmentId: eng.id });
    const updated = await f.services.organizations.updateDepartment(f.alice, eng.id, {
      version: eng.version,
      style: "outline",
    });
    expect(updated.style).toBe("outline");
    await f.services.organizations.deleteDepartment(f.alice, eng.id);
    expect((await fresh(lead)).departmentId).toBeNull();
    expect(await f.services.organizations.departments(f.carol, f.project.id)).toEqual([]);
  });

  it("deletes an organization with its positions and its report elements", async () => {
    await add("Project manager");
    const report = await f.services.reports.create(f.alice, f.project.id, {
      name: "Team",
      elements: [
        { id: "a", title: "", kind: "orgChart", organizationId: org.id, caption: "" },
        { id: "b", title: "", kind: "text", text: "Hello" },
      ],
    });
    await f.services.organizations.delete(f.alice, org.id);
    expect(await storage.query("orgPosition", { organizationId: org.id })).toEqual([]);
    const after = await f.services.reports.get(f.alice, report.id);
    expect(after.elements.map((e) => e.kind)).toEqual(["text"]);
  });

  it("assigns project members as resources of tasks, work packages and products", async () => {
    const [alice, bob, outsider] = [f.alice.user.id, f.bob.user.id, f.outsider.user.id];
    const task = await f.task("Design");
    const withResources = await f.services.items.update(f.alice, task.id, {
      version: task.version,
      resourceIds: [bob, alice],
    });
    expect(withResources.resourceIds).toEqual([bob, alice]);
    await expect(
      f.services.items.update(f.alice, task.id, {
        version: withResources.version,
        resourceIds: [outsider],
      }),
    ).rejects.toThrow("not a member");
    const audit = await f.services.audit.list(f.admin, f.project.id, task.id);
    expect(audit.at(-1)?.details).toEqual({ resourceIds: [bob, alice] });

    const wbs = await f.services.wbs.createWBSProject(f.alice, f.project.id, {
      name: "WBS",
      description: "",
      projectNumber: 1,
    });
    const wp = await f.services.wbs.createElement(f.alice, wbs.id, {
      wbsProjectId: wbs.id,
      title: "Build",
    });
    const node = await f.services.wbs.updateElement(f.alice, wp.id, {
      version: wp.version,
      resourceIds: [alice],
    });
    expect(node.resourceIds).toEqual([alice]);
    const summary = await f.services.wbs.createElement(f.alice, wbs.id, {
      wbsProjectId: wbs.id,
      title: "Phase",
      isWorkPackage: false,
    });
    await expect(
      f.services.wbs.updateElement(f.alice, summary.id, {
        version: summary.version,
        resourceIds: [alice],
      }),
    ).rejects.toThrow("work packages");

    const product = await f.services.products.create(f.alice, f.project.id, {
      title: "Manual",
      productType: "DOCUMENT",
      resourceIds: [bob],
    });
    expect(product.resourceIds).toEqual([bob]);
    await expect(
      f.services.products.create(f.alice, f.project.id, {
        title: "X",
        productType: "PART",
        resourceIds: [outsider],
      }),
    ).rejects.toThrow("not a member");

    // A resource who left the project may stay on the list.
    for (const a of await storage.query("roleAssignment", { projectId: f.project.id, userId: bob }))
      await f.services.projects.removeRole(f.admin, f.project.id, a.id);
    const renamed = await f.services.products.update(f.alice, product.id, {
      version: product.version,
      title: "User manual",
      resourceIds: [bob, alice],
    });
    expect(renamed.resourceIds).toEqual([bob, alice]);
  });

  it("draws the subordinates of a position, or of a whole level, as a tree or a list", async () => {
    const pm = await add("PM", { layout: "list" });
    const a = await add("A", { parentId: pm.id });
    const b = await add("B", { parentId: pm.id, layout: "tree" });
    await add("Assistant", { parentId: pm.id, assistant: true });
    await add("A1", { parentId: a.id });
    expect((await fresh(pm)).layout).toBe("list");
    // Level 2: A and B (not the assistant).
    expect(
      await f.services.organizations.setLevelLayout(f.alice, org.id, { level: 2, layout: "list" }),
    ).toBe(2);
    expect((await positions()).map((p) => `${p.title}:${p.layout ?? "auto"}`)).toEqual([
      "PM:list",
      "A:list",
      "A1:auto",
      "B:list",
      "Assistant:auto",
    ]);
    // Nothing left to change.
    expect(
      await f.services.organizations.setLevelLayout(f.alice, org.id, { level: 2, layout: "list" }),
    ).toBe(0);
    const updated = await f.services.organizations.updatePosition(f.alice, b.id, {
      version: (await fresh(b)).version,
      layout: "auto",
    });
    expect(updated.layout).toBe("auto");
    await expect(
      f.services.organizations.setLevelLayout(f.carol, org.id, { level: 1, layout: "tree" }),
    ).rejects.toThrow(ForbiddenError);
  });

  it("keeps a product's progress", async () => {
    const product = await f.services.products.create(f.alice, f.project.id, {
      title: "Manual",
      productType: "DOCUMENT",
      progress: 25,
    });
    expect(product.progress).toBe(25);
    const updated = await f.services.products.update(f.alice, product.id, {
      version: product.version,
      progress: 100,
    });
    expect(updated.progress).toBe(100);
    await expect(
      f.services.products.update(f.alice, product.id, { version: updated.version, progress: 120 }),
    ).rejects.toThrow();
  });
});
