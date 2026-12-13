/**
 * MCP server (CLAUDE.md §2 "MCP interface"): a thin layer over /services.
 * Every call runs as the authenticated user with origin "MCP".
 * There are deliberately no tools for approving, rejecting or accepting
 * ChangeRequests — approvals are UI only (also enforced in the service).
 */
import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult, ReadResourceResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import {
  compareBaselinesInput,
  createBaselineInput,
  createChangeRequestInput,
  createTaskInput,
  moveTaskInput,
  proposeTaskChangeInput,
  reorderTaskInput,
  changeTaskLevelInput,
  runReportInput,
  setPredecessorsInput,
  updateTaskInput,
  createWBSProjectInput,
  createWBSElementInput,
  updateWBSElementInput,
  createActivityNetworkInput,
  createWBSDependencyInput,
  updateWBSDependencyInput,
  linkWBSElementsInput,
  createProductInput,
  updateProductInput,
  createProductLinkInput,
  updateProductLinkInput,
  PRODUCT_TYPES,
  productMatches,
} from "@planning/shared";
import { AppError } from "../domain/errors.js";
import { withoutPictures } from "../domain/reports.js";
import type { Services } from "../services/Services.js";
import type { ServiceContext } from "../services/support.js";

export const MCP_TOOL_NAMES = [
  "list_projects",
  "list_plans",
  "get_plan_items",
  "create_task",
  "update_task",
  "move_task",
  "reorder_task",
  "change_task_level",
  "set_predecessors",
  "propose_task_change",
  "create_baseline",
  "compare_baselines",
  "create_change_request",
  "list_pending_approvals",
  "run_report",
  "list_wbs_projects",
  "get_wbs_project",
  "create_wbs_project",
  "list_wbs_elements",
  "list_work_packages",
  "get_wbs_element",
  "create_wbs_element",
  "update_wbs_element",
  "list_activity_networks",
  "get_activity_network",
  "create_activity_network",
  "list_wbs_dependencies",
  "add_wbs_dependency",
  "link_wbs_elements",
  "update_wbs_dependency",
  "delete_wbs_dependency",
  "list_products",
  "get_product",
  "create_product",
  "update_product",
  "delete_product",
  "link_product",
  "update_product_link",
  "unlink_product",
] as const;

function ok(value: unknown): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify(value, null, 2) }] };
}

function fail(err: unknown): CallToolResult {
  const message =
    err instanceof AppError
      ? `${err.code}: ${err.message}`
      : err instanceof z.ZodError
        ? `VALIDATION: ${z.prettifyError(err)}`
        : `ERROR: ${err instanceof Error ? err.message : String(err)}`;
  return { isError: true, content: [{ type: "text", text: message }] };
}

async function run(fn: () => Promise<unknown>): Promise<CallToolResult> {
  try {
    return ok(await fn());
  } catch (err) {
    return fail(err);
  }
}

function json(uri: URL, value: unknown): ReadResourceResult {
  return {
    contents: [
      { uri: uri.href, mimeType: "application/json", text: JSON.stringify(value, null, 2) },
    ],
  };
}

function param(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

export function createMcpServer(services: Services, ctx: ServiceContext): McpServer {
  const server = new McpServer({ name: "multi-user-project-planner", version: "0.1.0" });
  const id = z.string().min(1);

  server.registerTool(
    "list_projects",
    { title: "List projects", description: "Projects the current user can access." },
    () => run(() => services.projects.list(ctx)),
  );

  server.registerTool(
    "list_plans",
    { title: "List plans", description: "Plans in a project.", inputSchema: { projectId: id } },
    ({ projectId }) => run(() => services.plans.list(ctx, projectId)),
  );

  server.registerTool(
    "get_plan_items",
    {
      title: "Get plan tasks",
      description:
        "Tasks of a plan (Estimated track = live values) with derived kinds, external references, dependencies and links.",
      inputSchema: { planId: id },
    },
    ({ planId }) => run(() => services.plans.getView(ctx, planId)),
  );

  server.registerTool(
    "create_task",
    {
      title: "Create task",
      description:
        "Create a task. Duration 0 makes a milestone; adding subtasks makes the parent an activity.",
      inputSchema: createTaskInput.shape,
    },
    (args) => run(() => services.items.create(ctx, createTaskInput.parse(args))),
  );

  server.registerTool(
    "update_task",
    {
      title: "Update task",
      description:
        "Update a task's name, notes, schedule or ownership. Requires the current version (optimistic locking). A schedule change to a task used under AGREEMENT in other plans is not applied: it creates a change request those plans must approve.",
      inputSchema: { itemId: id, ...updateTaskInput.shape },
    },
    ({ itemId, ...rest }) =>
      run(() => services.items.update(ctx, itemId, updateTaskInput.parse(rest))),
  );

  server.registerTool(
    "move_task",
    {
      title: "Move task",
      description:
        "Move a task in time (keeping its duration) and/or in the hierarchy. A move in time of a task used under AGREEMENT in other plans is not applied: it creates a change request those plans must approve.",
      inputSchema: { itemId: id, ...moveTaskInput.shape },
    },
    ({ itemId, ...rest }) => run(() => services.items.move(ctx, itemId, moveTaskInput.parse(rest))),
  );

  server.registerTool(
    "reorder_task",
    {
      title: "Reorder task",
      description: "Move a task one place up or down among its siblings in the plan.",
      inputSchema: { itemId: id, ...reorderTaskInput.shape },
    },
    ({ itemId, ...rest }) =>
      run(() => services.items.reorder(ctx, itemId, reorderTaskInput.parse(rest))),
  );

  server.registerTool(
    "change_task_level",
    {
      title: "Indent or outdent task",
      description:
        "Indent a task (make it a subtask of the task above it) or outdent it (move it up one level, right after its parent).",
      inputSchema: { itemId: id, ...changeTaskLevelInput.shape },
    },
    ({ itemId, ...rest }) =>
      run(() => services.items.changeLevel(ctx, itemId, changeTaskLevelInput.parse(rest))),
  );

  server.registerTool(
    "set_predecessors",
    {
      title: "Set predecessors",
      description:
        "Replace a task's predecessors in a plan using that plan's local task IDs (own tasks and external tasks used in it), e.g. '4FS+3d; 2SS-1d; 7'. Pass planId to set predecessors of an external task in the plan using it. Types FS, SS, FF, SF (default FS); lag units h, d, w (working time on the project calendar), mo, y (default: the task's granularity); a negative lag is a lead. An empty string removes them.",
      inputSchema: { itemId: id, ...setPredecessorsInput.shape },
    },
    ({ itemId, ...rest }) =>
      run(() => services.items.setPredecessors(ctx, itemId, setPredecessorsInput.parse(rest))),
  );

  server.registerTool(
    "propose_task_change",
    {
      title: "Propose task change",
      description:
        "Propose new values (name, start, end, duration, granularity) for an external task used in this plan through an AGREEMENT reference. The task's owner plan must approve in the UI; monitored (MONITOR) references cannot be changed.",
      inputSchema: { referenceId: id, ...proposeTaskChangeInput.shape },
    },
    ({ referenceId, ...rest }) =>
      run(() =>
        services.changeRequests.proposeTaskChange(
          ctx,
          referenceId,
          proposeTaskChangeInput.parse(rest),
        ),
      ),
  );

  server.registerTool(
    "create_baseline",
    {
      title: "Create baseline",
      description: "Create a snapshot (locked by default) or a what-if branch of a plan.",
      inputSchema: createBaselineInput.shape,
    },
    (args) => run(() => services.baselines.create(ctx, createBaselineInput.parse(args))),
  );

  server.registerTool(
    "compare_baselines",
    {
      title: "Compare baselines",
      description:
        "Compare the live plan with tracks (CURRENT, AGREED) or baseline ids; returns end-date variance.",
      inputSchema: compareBaselinesInput.shape,
    },
    (args) => run(() => services.baselines.compare(ctx, compareBaselinesInput.parse(args))),
  );

  server.registerTool(
    "create_change_request",
    {
      title: "Create change request",
      description:
        "Propose accepting tasks into the Current or Agreed track (or promoting a branch). Approval must be given by people in the UI.",
      inputSchema: createChangeRequestInput.shape,
    },
    (args) => run(() => services.changeRequests.create(ctx, createChangeRequestInput.parse(args))),
  );

  server.registerTool(
    "list_pending_approvals",
    {
      title: "List pending approvals",
      description:
        "Approvals waiting for the current user. Read-only: decisions are made in the UI.",
      inputSchema: { projectId: id.optional() },
    },
    ({ projectId }) => run(() => services.changeRequests.listPending(ctx, projectId)),
  );

  server.registerTool(
    "run_report",
    {
      title: "Run report",
      description:
        "Run a saved ReportDefinition, or one of its elements, against live data or a baseline. " +
        "CSV is for lists only. PDF output is base64. Uploaded pictures are left out of HTML.",
      inputSchema: { reportId: id, ...runReportInput.shape },
    },
    ({ reportId, ...rest }) =>
      run(async () => {
        const result = await services.reports.run(ctx, reportId, runReportInput.parse(rest));
        // A picture's data would only fill the client's context.
        return result.encoding === "utf8"
          ? { ...result, body: result.body.replace(/src="data:image[^"]*"/g, 'src=""') }
          : result;
      }),
  );

  // --- WBS tools -----

  server.registerTool(
    "list_wbs_projects",
    {
      title: "List WBS projects",
      description: "WBS projects in a project.",
      inputSchema: { projectId: id },
    },
    ({ projectId }) => run(() => services.wbs.listWBSProjects(projectId)),
  );

  server.registerTool(
    "get_wbs_project",
    {
      title: "Get WBS project",
      description: "Get a WBS project and its element tree.",
      inputSchema: { wbsProjectId: id },
    },
    ({ wbsProjectId }) =>
      run(async () => ({
        project: await services.wbs.getWBSProject(wbsProjectId),
        elements: await services.wbs.getElementTree(wbsProjectId),
      })),
  );

  server.registerTool(
    "create_wbs_project",
    {
      title: "Create WBS project",
      description: "Create a WBS project (root of a Work Breakdown Structure).",
      inputSchema: { projectId: id, ...createWBSProjectInput.shape },
    },
    ({ projectId, ...rest }) =>
      run(() =>
        services.wbs.createWBSProject(projectId, createWBSProjectInput.parse(rest), ctx.user.id),
      ),
  );

  server.registerTool(
    "list_wbs_elements",
    {
      title: "List WBS elements",
      description:
        "The nodes of one WBS: its summary elements and every work package of the project, each with its place in this WBS (parentId, sortOrder) and its code there (calculatedWBSCode), which follows from the place. Outside a WBS, refer to a work package by its code in the project's master WBS: masterWBSCode, or calculatedWBSCode when that is null. Work packages are shared by all WBSes of a project; each WBS arranges them in its own hierarchy.",
      inputSchema: { wbsProjectId: id },
    },
    ({ wbsProjectId }) => run(() => services.wbs.getElementTree(wbsProjectId)),
  );

  server.registerTool(
    "list_work_packages",
    {
      title: "List work packages",
      description:
        "The project's work packages, shared by all its WBSes, with their code in the master WBS (wbsCode). Tasks link to these.",
      inputSchema: { projectId: id },
    },
    ({ projectId }) => run(() => services.wbs.listWorkPackages(projectId)),
  );

  server.registerTool(
    "get_wbs_element",
    {
      title: "Get WBS element",
      description:
        "Get a WBS element and its place and code in its WBS (a work package: in every WBS, the master first).",
      inputSchema: { elementId: id },
    },
    ({ elementId }) =>
      run(async () => ({
        element: await services.wbs.getElement(elementId),
        placements: await services.wbs.getPlacements(elementId),
      })),
  );

  server.registerTool(
    "create_wbs_element",
    {
      title: "Create WBS element",
      description:
        "Create a WBS element in a WBS: a work package (default; also added to every other WBS of the project, standalone at the top level) or a summary element (isWorkPackage false; only in this WBS). parentId must be a summary element of this WBS. Codes are calculated from the place in the hierarchy.",
      inputSchema: createWBSElementInput.shape,
    },
    (args) =>
      run(() => {
        const input = createWBSElementInput.parse(args);
        return services.wbs.createElement(input.wbsProjectId, input, ctx.user.id, ctx.origin);
      }),
  );

  server.registerTool(
    "update_wbs_element",
    {
      title: "Update WBS element",
      description:
        "Change a WBS element's title or description, and/or its place (parentId; sortOrder: 1 = first among its siblings) in one WBS (wbsProjectId; by default a summary element's own WBS, or the master WBS). Codes follow from the place.",
      inputSchema: { elementId: id, ...updateWBSElementInput.shape },
    },
    ({ elementId, ...rest }) =>
      run(() =>
        services.wbs.updateElement(elementId, updateWBSElementInput.parse(rest), ctx.user.id),
      ),
  );

  server.registerTool(
    "list_activity_networks",
    {
      title: "List activity networks",
      description: "Activity networks in a project.",
      inputSchema: { projectId: id },
    },
    ({ projectId }) => run(() => services.activityNetwork.listNetworks(projectId)),
  );

  server.registerTool(
    "get_activity_network",
    {
      title: "Get activity network",
      description:
        "Get an activity network and the dependencies it shows: those of its WBS, or of every WBS in the project.",
      inputSchema: { networkId: id },
    },
    ({ networkId }) =>
      run(async () => ({
        network: await services.activityNetwork.getNetwork(networkId),
        dependencies: await services.activityNetwork.getNetworkDependencies(networkId),
      })),
  );

  server.registerTool(
    "create_activity_network",
    {
      title: "Create activity network",
      description: "Create an activity network (dependency graph of work packages).",
      inputSchema: { projectId: id, ...createActivityNetworkInput.shape },
    },
    ({ projectId, ...rest }) =>
      run(() =>
        services.activityNetwork.createNetwork(
          projectId,
          createActivityNetworkInput.parse(rest),
          ctx.user.id,
        ),
      ),
  );

  server.registerTool(
    "list_wbs_dependencies",
    {
      title: "List WBS dependencies",
      description:
        "Dependencies between the elements of a WBS (fromElementId = predecessor, toElementId = successor). Activity networks of the WBS show them.",
      inputSchema: { wbsProjectId: id },
    },
    ({ wbsProjectId }) => run(() => services.wbs.listDependencies(wbsProjectId)),
  );

  server.registerTool(
    "add_wbs_dependency",
    {
      title: "Add WBS dependency",
      description:
        "Make one WBS element depend on another of the same WBS (FS, SS, FF or SF, with an optional lag). Refused for an element's own summary or sub-elements, duplicates and loops.",
      inputSchema: { wbsProjectId: id, ...createWBSDependencyInput.shape },
    },
    ({ wbsProjectId, ...rest }) =>
      run(() =>
        services.wbs.addDependency(wbsProjectId, createWBSDependencyInput.parse(rest), ctx.user.id),
      ),
  );

  server.registerTool(
    "link_wbs_elements",
    {
      title: "Link WBS elements",
      description:
        "Link WBS elements in the given order with Finish-to-Start dependencies, each to the next. Pairs already linked are skipped.",
      inputSchema: { wbsProjectId: id, ...linkWBSElementsInput.shape },
    },
    ({ wbsProjectId, elementIds }) =>
      run(() => services.wbs.linkElements(wbsProjectId, elementIds, ctx.user.id)),
  );

  server.registerTool(
    "update_wbs_dependency",
    {
      title: "Update WBS dependency",
      description: "Change a WBS dependency's type or lag.",
      inputSchema: { dependencyId: id, ...updateWBSDependencyInput.shape },
    },
    ({ dependencyId, ...rest }) =>
      run(() =>
        services.wbs.updateDependency(
          dependencyId,
          updateWBSDependencyInput.parse(rest),
          ctx.user.id,
        ),
      ),
  );

  server.registerTool(
    "delete_wbs_dependency",
    {
      title: "Delete WBS dependency",
      description: "Remove a dependency between two WBS elements.",
      inputSchema: { dependencyId: id },
    },
    ({ dependencyId }) =>
      run(async () => {
        await services.wbs.deleteDependency(dependencyId);
        return { deleted: dependencyId };
      }),
  );

  // --- products ---------------------------------------------------------------

  server.registerTool(
    "list_products",
    {
      title: "List products",
      description:
        "Products of a project (documents, products, parts, software, drawings), each with its configuration identifiers. With details=true, each configuration identifier also lists the tasks and WBS elements producing (OUTPUT) and using (INPUT) it, and its creation date: the end of the producing task, a span (with multipleOutputTasks) when several tasks produce it. Optional filters: productType, source.",
      inputSchema: {
        projectId: id,
        productType: z.enum(PRODUCT_TYPES).optional(),
        source: z.string().optional(),
        details: z.boolean().optional(),
      },
    },
    ({ projectId, productType, source, details }) =>
      run(async () => {
        const filter = {
          productTypes: productType ? [productType] : [],
          sources: source ? [source] : [],
        };
        if (details)
          return (await services.products.overview(ctx, projectId)).filter((o) =>
            productMatches(o.product, filter),
          );
        return (await services.products.list(ctx, projectId)).filter((p) =>
          productMatches(p, filter),
        );
      }),
  );

  server.registerTool(
    "get_product",
    {
      title: "Get product",
      description: "One product with its configuration identifiers.",
      inputSchema: { productId: id },
    },
    ({ productId }) => run(() => services.products.get(ctx, productId)),
  );

  server.registerTool(
    "create_product",
    {
      title: "Create product",
      description:
        'Create a product in a project: title, type (DOCUMENT, PRODUCT, PART, SOFTWARE, DRAWING), description, source (default "Project", e.g. "GFI") and configuration identifiers (e.g. revisions "Rev A", versions "1.0").',
      inputSchema: { projectId: id, ...createProductInput.shape },
    },
    ({ projectId, ...rest }) =>
      run(() => services.products.create(ctx, projectId, createProductInput.parse(rest))),
  );

  server.registerTool(
    "update_product",
    {
      title: "Update product",
      description:
        "Change a product's title, type, description, source or configuration identifiers. Requires the current version. `configurations` is the full new list: keep an identifier's id to keep it; one left out is removed and its links then refer to the product in general.",
      inputSchema: { productId: id, ...updateProductInput.shape },
    },
    ({ productId, ...rest }) =>
      run(() => services.products.update(ctx, productId, updateProductInput.parse(rest))),
  );

  server.registerTool(
    "delete_product",
    {
      title: "Delete product",
      description: "Delete a product, with its links to WBS elements and tasks.",
      inputSchema: { productId: id },
    },
    ({ productId }) =>
      run(async () => {
        await services.products.delete(ctx, productId);
        return { deleted: productId };
      }),
  );

  server.registerTool(
    "link_product",
    {
      title: "Link product",
      description:
        "Make a product an INPUT or OUTPUT of a WBS element (wbsElementId) or a task (taskId; give one of the two), optionally of one configuration identifier (configurationId).",
      inputSchema: { productId: id, ...createProductLinkInput.shape },
    },
    ({ productId, ...rest }) =>
      run(() => services.products.addLink(ctx, productId, createProductLinkInput.parse(rest))),
  );

  server.registerTool(
    "update_product_link",
    {
      title: "Update product link",
      description: "Change a product link's direction or configuration identifier.",
      inputSchema: { linkId: id, ...updateProductLinkInput.shape },
    },
    ({ linkId, ...rest }) =>
      run(() => services.products.updateLink(ctx, linkId, updateProductLinkInput.parse(rest))),
  );

  server.registerTool(
    "unlink_product",
    {
      title: "Unlink product",
      description: "Remove a product link (a WBS element's or task's input or output).",
      inputSchema: { linkId: id },
    },
    ({ linkId }) =>
      run(async () => {
        await services.products.removeLink(ctx, linkId);
        return { deleted: linkId };
      }),
  );

  // --- resources -------------------------------------------------------------

  server.registerResource(
    "projects",
    "planning://projects",
    { title: "Projects", mimeType: "application/json" },
    async (uri) => json(uri, await services.projects.list(ctx)),
  );

  server.registerResource(
    "project",
    new ResourceTemplate("planning://project/{projectId}", { list: undefined }),
    { title: "Project", mimeType: "application/json" },
    async (uri, vars) => {
      const projectId = param(vars.projectId);
      return json(uri, {
        project: await services.projects.get(ctx, projectId),
        plans: await services.plans.list(ctx, projectId),
        reports: (await services.reports.list(ctx, projectId)).map(withoutPictures),
      });
    },
  );

  server.registerResource(
    "plan",
    new ResourceTemplate("planning://project/{projectId}/plan/{planId}", { list: undefined }),
    { title: "Plan", mimeType: "application/json" },
    async (uri, vars) => {
      const view = await services.plans.getView(ctx, param(vars.planId));
      return json(uri, { ...view, baselines: await services.baselines.tree(ctx, view.plan.id) });
    },
  );

  server.registerResource(
    "baseline",
    new ResourceTemplate("planning://project/{projectId}/plan/{planId}/baseline/{baselineId}", {
      list: undefined,
    }),
    { title: "Baseline", mimeType: "application/json" },
    async (uri, vars) => json(uri, await services.baselines.get(ctx, param(vars.baselineId))),
  );

  server.registerResource(
    "report",
    new ResourceTemplate("planning://project/{projectId}/report/{reportId}", { list: undefined }),
    { title: "Report definition", mimeType: "application/json" },
    async (uri, vars) =>
      json(uri, withoutPictures(await services.reports.get(ctx, param(vars.reportId)))),
  );

  server.registerResource(
    "wbs",
    new ResourceTemplate("planning://project/{projectId}/wbs/{wbsProjectId}", { list: undefined }),
    { title: "WBS project", mimeType: "application/json" },
    async (uri, vars) => {
      const wbsProjectId = param(vars.wbsProjectId);
      return json(uri, {
        project: await services.wbs.getWBSProject(wbsProjectId),
        elements: await services.wbs.getElementTree(wbsProjectId),
      });
    },
  );

  server.registerResource(
    "products",
    new ResourceTemplate("planning://project/{projectId}/products", { list: undefined }),
    { title: "Products", mimeType: "application/json" },
    async (uri, vars) => {
      const projectId = param(vars.projectId);
      return json(uri, {
        products: await services.products.overview(ctx, projectId),
        views: await services.products.listViews(ctx, projectId),
      });
    },
  );

  server.registerResource(
    "activity-network",
    new ResourceTemplate("planning://project/{projectId}/activity-network/{networkId}", {
      list: undefined,
    }),
    { title: "Activity network", mimeType: "application/json" },
    async (uri, vars) => {
      const networkId = param(vars.networkId);
      return json(uri, {
        network: await services.activityNetwork.getNetwork(networkId),
        dependencies: await services.activityNetwork.getNetworkDependencies(networkId),
      });
    },
  );

  return server;
}
