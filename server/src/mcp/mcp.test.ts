/** MCP contract tests: tool schemas, origin marking and the "approvals are UI only" rule. */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { StorageAdapter } from "../storage/StorageAdapter.js";
import { serviceBackends } from "../testing/backends.js";
import { type Fixture, MONDAY, createFixture } from "../testing/fixture.js";
import { MCP_TOOL_NAMES, createMcpServer } from "./createMcpServer.js";

describe.each(serviceBackends)("MCP server on $name", (backend) => {
  let storage: StorageAdapter;
  let cleanup: () => Promise<void>;
  let f: Fixture;
  let client: Client;

  beforeEach(async () => {
    ({ storage, cleanup } = await backend.create());
    f = await createFixture(storage);
    const server = createMcpServer(f.services, { user: f.alice.user, origin: "MCP" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    client = new Client({ name: "test", version: "1.0.0" });
    await client.connect(clientTransport);
  });
  afterEach(async () => {
    await client.close();
    await cleanup();
  });

  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name, arguments: args });
    const text = (result.content as { type: string; text: string }[])[0]?.text ?? "";
    return { isError: result.isError === true, text, json: () => JSON.parse(text) as unknown };
  };

  it("exposes exactly the documented tools and no approval tools", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([...MCP_TOOL_NAMES].sort());
    for (const t of tools) {
      expect(t.name).not.toMatch(/^(approve|reject|accept|decide)/);
      expect(t.description).toBeTruthy();
    }
  });

  it("publishes input schemas with required fields", async () => {
    const { tools } = await client.listTools();
    const byName = new Map(tools.map((t) => [t.name, t]));
    expect(byName.get("create_task")?.inputSchema.required).toEqual(
      expect.arrayContaining(["planId", "name", "start", "duration", "granularity"]),
    );
    expect(byName.get("update_task")?.inputSchema.required).toEqual(
      expect.arrayContaining(["itemId", "version"]),
    );
    expect(byName.get("create_change_request")?.inputSchema.required).toEqual(
      expect.arrayContaining(["planId", "targetTrack", "title"]),
    );
    expect(byName.get("get_plan_items")?.inputSchema.required).toEqual(["planId"]);
  });

  it("creates tasks and change requests as the user, marked as MCP in the audit log", async () => {
    const created = await call("create_task", {
      planId: f.planA.id,
      name: "From agent",
      start: MONDAY,
      duration: 2,
      granularity: "days",
    });
    expect(created.isError).toBe(false);
    const task = created.json() as { id: string };
    const view = (await call("get_plan_items", { planId: f.planA.id })).json() as {
      items: { id: string }[];
    };
    expect(view.items.map((i) => i.id)).toContain(task.id);

    const cr = await call("create_change_request", {
      planId: f.planA.id,
      targetTrack: "CURRENT",
      itemIds: [task.id],
      title: "Agent proposal",
    });
    expect(cr.isError).toBe(false);
    const audit = await f.services.audit.list(f.alice, f.project.id, task.id);
    expect(audit[0]?.origin).toBe("MCP");
    expect(audit[0]?.createdBy).toBe(f.alice.user.id);

    const pending = (await call("list_pending_approvals", {})).json() as unknown[];
    expect(pending).toHaveLength(1);
  });

  it("returns tool errors for validation and permission failures", async () => {
    const invalid = await call("create_task", {
      planId: f.planA.id,
      name: "",
      start: "nope",
      duration: -1,
      granularity: "days",
    });
    expect(invalid.isError).toBe(true);
    const forbidden = await call("create_task", {
      planId: f.planB.id,
      name: "x",
      start: MONDAY,
      duration: 1,
      granularity: "days",
    });
    expect(forbidden.isError).toBe(true);
    expect(forbidden.text).toContain("FORBIDDEN");
  });

  it("creates, lists, changes, links and deletes products", async () => {
    const created = await call("create_product", {
      projectId: f.project.id,
      title: "Interface spec",
      productType: "DOCUMENT",
      source: "GFI",
      configurations: [{ identifier: "Issue 1" }],
    });
    expect(created.isError).toBe(false);
    const product = created.json() as {
      id: string;
      version: number;
      configurations: { id: string }[];
    };
    const task = await f.task("Write spec");
    const linked = await call("link_product", {
      productId: product.id,
      direction: "OUTPUT",
      configurationId: product.configurations[0]!.id,
      taskId: task.id,
    });
    expect(linked.isError).toBe(false);

    const gfi = (
      await call("list_products", {
        projectId: f.project.id,
        source: "gfi",
        details: true,
      })
    ).json() as { product: { id: string }; configurations: { createdFrom: string }[] }[];
    expect(gfi.map((o) => o.product.id)).toEqual([product.id]);
    expect(gfi[0]!.configurations[0]!.createdFrom).toBe("2026-01-09T23:59:59.999Z");
    expect(
      (await call("list_products", { projectId: f.project.id, productType: "PART" })).json(),
    ).toEqual([]);

    const updated = await call("update_product", {
      productId: product.id,
      version: product.version,
      title: "Interface specification",
    });
    expect((updated.json() as { title: string }).title).toBe("Interface specification");
    const audit = await f.services.audit.list(f.alice, f.project.id, product.id);
    expect(audit.every((e) => e.origin === "MCP")).toBe(true);

    expect((await call("delete_product", { productId: product.id })).isError).toBe(false);
    expect((await call("get_product", { productId: product.id })).text).toContain("NOT_FOUND");
  });

  it("lists product links and creates, uses, changes and deletes product views", async () => {
    const projectId = f.project.id;
    const ok = async <T>(name: string, args: Record<string, unknown>) => {
      const result = await call(name, args);
      expect(result.isError, `${name}: ${result.text}`).toBe(false);
      return result.json() as T;
    };
    type Entity = { id: string; version: number };
    const spec = await ok<Entity>("create_product", {
      projectId,
      title: "Spec",
      productType: "DOCUMENT",
      source: "GFI",
    });
    const pump = await ok<Entity>("create_product", {
      projectId,
      title: "Pump",
      productType: "PART",
      source: "GFI",
    });
    const task = await f.task("Install pump");
    const wbs = await ok<Entity>("create_wbs_project", { projectId, name: "A", projectNumber: 1 });
    const work = await ok<Entity>("create_wbs_element", { wbsProjectId: wbs.id, title: "Pumps" });
    const used = await ok<Entity>("link_product", {
      productId: pump.id,
      direction: "INPUT",
      taskId: task.id,
    });
    const made = await ok<Entity>("link_product", {
      productId: pump.id,
      direction: "OUTPUT",
      wbsElementId: work.id,
    });
    expect(await ok("list_product_links", { taskId: task.id })).toMatchObject([
      { id: used.id, version: used.version, productId: pump.id, direction: "INPUT" },
    ]);
    expect(await ok("list_product_links", { wbsElementId: work.id })).toMatchObject([
      { id: made.id, direction: "OUTPUT" },
    ]);
    for (const args of [{}, { taskId: task.id, wbsElementId: work.id }])
      expect((await call("list_product_links", args)).isError).toBe(true);
    expect(await ok("get_product", { productId: pump.id, details: true })).toMatchObject({
      product: { id: pump.id },
      configurations: [
        { inputs: [{ link: { id: used.id } }], outputs: [{ link: { id: made.id } }] },
      ],
    });

    const view = await ok<Entity>("create_product_view", {
      projectId,
      name: "GFI documents",
      filter: { productTypes: ["DOCUMENT"], sources: ["gfi"] },
    });
    expect(await ok("list_product_views", { projectId })).toMatchObject([{ id: view.id }]);
    const inView = { projectId, viewId: view.id };
    expect(await ok("list_products", inView)).toMatchObject([{ id: spec.id }]);
    expect(await ok("list_products", { ...inView, details: true })).toMatchObject([
      { product: { id: spec.id } },
    ]);
    expect(await ok("list_products", { ...inView, productType: "PART" })).toEqual([]);

    await ok("update_product_view", {
      viewId: view.id,
      version: view.version,
      name: "GFI parts",
      filter: { productTypes: ["PART"] },
    });
    expect(await ok("get_product_view", { viewId: view.id })).toMatchObject({
      name: "GFI parts",
      filter: { productTypes: ["PART"], sources: [] },
    });
    expect(await ok("list_products", inView)).toMatchObject([{ id: pump.id }]);
    const other = await f.services.projects.create(f.admin, {
      name: "Other",
      projectType: "",
      description: "",
      parentProjectId: null,
    });
    const foreign = await f.services.products.createView(f.admin, other.id, { name: "Secret" });
    expect((await call("get_product_view", { viewId: foreign.id })).text).toContain("FORBIDDEN");

    await ok("delete_product_view", { viewId: view.id });
    expect(await ok("list_product_views", { projectId })).toEqual([]);
    expect((await f.services.audit.list(f.alice, projectId, view.id)).map((e) => e.origin)).toEqual(
      ["MCP", "MCP", "MCP"],
    );
  });

  it("changes and deletes WBSes, elements and activity networks, and links tasks", async () => {
    type Entity = { id: string; version: number };
    const ok = async <T>(name: string, args: Record<string, unknown>) => {
      const result = await call(name, args);
      expect(result.isError, `${name}: ${result.text}`).toBe(false);
      return result.json() as T;
    };
    const projectId = f.project.id;
    const first = await ok<Entity>("create_wbs_project", {
      projectId,
      name: "A",
      projectNumber: 1,
    });
    const second = await ok<Entity>("create_wbs_project", {
      projectId,
      name: "B",
      projectNumber: 2,
    });
    const wp = await ok<Entity>("create_wbs_element", { wbsProjectId: first.id, title: "Dig" });
    const network = await ok<Entity>("create_activity_network", { projectId, name: "Order" });

    const master = await ok<{ isMaster: boolean }>("update_wbs_project", {
      wbsProjectId: second.id,
      version: second.version,
      isMaster: true,
    });
    expect(master.isMaster).toBe(true);
    const task = await ok<Entity & { wbsWorkPackageId: string }>("create_task", {
      planId: f.planA.id,
      name: "Dig a hole",
      start: MONDAY,
      duration: 2,
      granularity: "days",
      wbsWorkPackageId: wp.id,
    });
    expect(task.wbsWorkPackageId).toBe(wp.id);
    const connected = async () =>
      (
        await ok<{ links: { taskId: string }[] }>("list_task_work_package_links", {
          projectId,
          workPackageId: wp.id,
        })
      ).links.map((l) => l.taskId);
    expect(await connected()).toEqual([task.id]);
    await ok("unlink_task_from_work_package", { taskId: task.id });
    expect(await connected()).toEqual([]);
    expect((await call("unlink_task_from_work_package", { taskId: task.id })).isError).toBe(true);
    await ok("link_task_to_work_package", { taskId: task.id, workPackageId: wp.id });
    expect(await connected()).toEqual([task.id]);
    expect(
      await ok("list_task_work_package_links", { projectId, planId: f.planA.id, taskId: task.id }),
    ).toMatchObject({
      links: [{ taskId: task.id, workPackageId: wp.id, workPackageTitle: "Dig" }],
      hidden: 0,
    });
    const made = await ok<{ tasks: { name: string; wbsWorkPackageId: string }[]; skipped: number }>(
      "create_work_package_tasks",
      { wbsProjectId: first.id, planId: f.planA.id, start: MONDAY, skipLinked: false },
    );
    expect(made.tasks.map((t) => [t.name, t.wbsWorkPackageId])).toEqual([["Dig", wp.id]]);
    expect(
      await ok("create_work_package_tasks", {
        wbsProjectId: first.id,
        planId: f.planA.id,
        start: MONDAY,
      }),
    ).toEqual({ tasks: [], skipped: 1, dependencies: 0 });
    const summary = await ok<Entity>("create_wbs_element", {
      wbsProjectId: first.id,
      title: "Ground",
      isWorkPackage: false,
    });
    const refused = { taskId: task.id, workPackageId: summary.id };
    expect((await call("link_task_to_work_package", refused)).text).toContain("summary element");
    await ok("update_activity_network", {
      networkId: network.id,
      version: network.version,
      name: "Sequence",
    });

    expect(await ok("delete_wbs_element", { elementId: wp.id })).toMatchObject({
      deletedElements: 1,
      removedTaskLinks: 2,
    });
    await ok("delete_activity_network", { networkId: network.id });
    await ok("delete_wbs_project", { wbsProjectId: second.id });
    expect(await ok("list_wbs_projects", { projectId })).toMatchObject([
      { id: first.id, isMaster: true },
    ]);
    const logged = (await f.services.audit.list(f.alice, projectId)).filter((e) =>
      /wbs|network|task_/.test(e.action),
    );
    expect(logged.map((e) => [e.action, e.origin])).toEqual([
      ["create_wbs_project", "MCP"],
      ["create_wbs_project", "MCP"],
      ["create_wbs_element", "MCP"],
      ["create_activity_network", "MCP"],
      ["update_wbs_project", "MCP"],
      ["unlink_task_from_work_package", "MCP"],
      ["link_task_to_work_package", "MCP"],
      ["create_wbs_element", "MCP"],
      ["update_activity_network", "MCP"],
      ["delete_wbs_element", "MCP"],
      ["delete_activity_network", "MCP"],
      ["delete_wbs_project", "MCP"],
    ]);
  });

  it("sets the progress of tasks and work packages", async () => {
    const task = await f.task("Build");
    const set = await call("set_task_progress", { itemId: task.id, progress: 75 });
    expect(set.isError).toBe(false);
    expect(set.json()).toMatchObject({ id: task.id, progress: 75 });
    expect((await call("set_task_progress", { itemId: task.id, progress: 120 })).isError).toBe(
      true,
    );
    const wbs = await f.services.wbs.createWBSProject(f.admin, f.project.id, {
      name: "Work",
      description: "",
      projectNumber: 1,
    });
    const wp = await f.services.wbs.createElement(f.admin, wbs.id, {
      wbsProjectId: wbs.id,
      title: "Welding",
    });
    const element = await call("set_wbs_element_progress", { elementId: wp.id, progress: 40 });
    expect(element.json()).toMatchObject({ id: wp.id, progress: 40 });
    expect((await call("get_wbs_project", { wbsProjectId: wbs.id })).json()).toMatchObject({
      progress: 40,
    });
  });

  it("refuses WBS access without a role in the project", async () => {
    const wbs = await f.services.wbs.createWBSProject(f.alice, f.project.id, {
      name: "A",
      description: "",
      projectNumber: 1,
    });
    const server = createMcpServer(f.services, { user: f.outsider.user, origin: "MCP" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    const outsider = new Client({ name: "outsider", version: "1.0.0" });
    await outsider.connect(clientTransport);
    for (const name of ["get_wbs_project", "list_wbs_elements", "delete_wbs_project"]) {
      const result = await outsider.callTool({ name, arguments: { wbsProjectId: wbs.id } });
      expect(result.isError).toBe(true);
      expect(JSON.stringify(result.content)).toContain("FORBIDDEN");
    }
    await expect(
      outsider.readResource({ uri: `planning://project/${f.project.id}/wbs/${wbs.id}` }),
    ).rejects.toThrow();
    await outsider.close();
  });

  it("reads resources by URI", async () => {
    const result = await client.readResource({
      uri: `planning://project/${f.project.id}/plan/${f.planA.id}`,
    });
    const body = JSON.parse((result.contents[0] as { text: string }).text) as {
      plan: { id: string };
    };
    expect(body.plan.id).toBe(f.planA.id);
  });
});
