/** REST endpoints — a thin layer: parse input, call a service, return JSON. */
import { Router, type Request } from "express";
import { z } from "zod";
import {
  addReferenceInput,
  assignRoleInput,
  compareBaselinesInput,
  createBaselineInput,
  createChangeRequestInput,
  createDependencyInput,
  createPartyInput,
  createPlanInput,
  updatePlanInput,
  createProjectInput,
  createTaskInput,
  createTimelineInput,
  createUserInput,
  inviteUserInput,
  updateUserInput,
  decideApprovalInput,
  moveReferenceInput,
  moveTaskInput,
  proposeTaskChangeInput,
  reorderTaskInput,
  changeTaskLevelInput,
  createReportInput,
  updateReportInput,
  runReportInput,
  saveWorkspaceInput,
  userPreferencesSchema,
  setPredecessorsInput,
  setReferenceTypeInput,
  updateBaselineItemInput,
  updateProjectInput,
  updateTaskInput,
  updateTimelineInput,
  createWBSProjectInput,
  updateWBSProjectInput,
  createWBSElementInput,
  updateWBSElementInput,
  createActivityNetworkInput,
  updateActivityNetworkInput,
  createWBSDependencyInput,
  updateWBSDependencyInput,
  createWorkPackageTasksInput,
  linkWBSElementsInput,
  setTaskWBSLinkInput,
  createProductInput,
  updateProductInput,
  createProductLinkInput,
  updateProductLinkInput,
  createProductViewInput,
  updateProductViewInput,
  createOrganizationInput,
  updateOrganizationInput,
  createPositionInput,
  updatePositionInput,
  levelLayoutInput,
  createDepartmentInput,
  updateDepartmentInput,
} from "@planning/shared";
import type { Services } from "../services/Services.js";
import { appUrlOf, ctxOf } from "./middleware.js";

const version = z.object({ version: z.number().int() });

const p = (req: Request, name: string): string => {
  const value = req.params[name];
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
};

const q = (req: Request, name: string): string | undefined => {
  const value = req.query[name];
  return typeof value === "string" && value ? value : undefined;
};

export function apiRoutes(s: Services, publicUrl?: string): Router {
  const r = Router();

  // Users and parties
  r.get("/users", async (req, res) => void res.json(await s.users.list(ctxOf(req))));
  r.post("/users", async (req, res) => {
    const { passwordHash: _h, ...user } = await s.users.createUser(
      ctxOf(req),
      createUserInput.parse(req.body),
    );
    res.status(201).json(user);
  });
  r.get(
    "/users/memberships",
    async (req, res) => void res.json(await s.users.memberships(ctxOf(req))),
  );
  /** Create a local user (optionally straight into a project) and email a set-password link. */
  r.post("/users/invite", async (req, res) => {
    res
      .status(201)
      .json(
        await s.users.invite(ctxOf(req), inviteUserInput.parse(req.body), appUrlOf(req, publicUrl)),
      );
  });
  r.patch(
    "/users/:id",
    async (req, res) =>
      void res.json(
        await s.users.update(ctxOf(req), p(req, "id"), updateUserInput.parse(req.body)),
      ),
  );
  r.post("/users/:id/password-link", async (req, res) => {
    res.json(await s.users.sendPasswordLink(ctxOf(req), p(req, "id"), appUrlOf(req, publicUrl)));
  });
  r.put("/users/me/preferences", async (req, res) => {
    res.json(await s.users.setPreferences(ctxOf(req), userPreferencesSchema.parse(req.body)));
  });
  r.put("/users/:id/parties", async (req, res) => {
    const { partyIds } = z.object({ partyIds: z.array(z.string()) }).parse(req.body);
    res.json(await s.users.setUserParties(ctxOf(req), p(req, "id"), partyIds));
  });
  r.get("/parties", async (_req, res) => void res.json(await s.users.listParties()));
  r.post(
    "/parties",
    async (req, res) =>
      void res
        .status(201)
        .json(await s.users.createParty(ctxOf(req), createPartyInput.parse(req.body))),
  );

  // Projects
  r.get("/projects", async (req, res) => void res.json(await s.projects.list(ctxOf(req))));
  r.post(
    "/projects",
    async (req, res) =>
      void res
        .status(201)
        .json(await s.projects.create(ctxOf(req), createProjectInput.parse(req.body))),
  );
  r.get(
    "/projects/:id",
    async (req, res) => void res.json(await s.projects.get(ctxOf(req), p(req, "id"))),
  );
  r.patch(
    "/projects/:id",
    async (req, res) =>
      void res.json(
        await s.projects.update(ctxOf(req), p(req, "id"), updateProjectInput.parse(req.body)),
      ),
  );
  r.get(
    "/projects/:id/members",
    async (req, res) => void res.json(await s.projects.listMembers(ctxOf(req), p(req, "id"))),
  );
  r.post(
    "/projects/:id/members",
    async (req, res) =>
      void res
        .status(201)
        .json(
          await s.projects.assignRole(ctxOf(req), p(req, "id"), assignRoleInput.parse(req.body)),
        ),
  );
  r.delete("/projects/:id/members/:assignmentId", async (req, res) => {
    await s.projects.removeRole(ctxOf(req), p(req, "id"), p(req, "assignmentId"));
    res.status(204).end();
  });
  r.get(
    "/projects/:id/definitions",
    async (req, res) => void res.json(await s.projects.listDefinitions(ctxOf(req), p(req, "id"))),
  );
  r.patch("/definitions/:id", async (req, res) => {
    const changes = z
      .object({
        version: z.number().int(),
        name: z.string().min(1).optional(),
        acceptFrom: z.enum(["ESTIMATED", "CURRENT", "AGREED"]).optional(),
        requiresApproval: z.boolean().optional(),
        approvers: z
          .array(z.enum(["ADMIN", "PLAN_OWNER", "EDITOR", "APPROVER", "VIEWER"]))
          .optional(),
        externalItemRule: z.enum(["OWNER_ONLY", "OWNER_AND_RECIPIENTS"]).optional(),
        granularityOfAcceptance: z.enum(["ITEM", "BATCH", "WHOLE_PLAN"]).optional(),
        lockOnAccept: z.boolean().optional(),
        allowBranching: z.boolean().optional(),
      })
      .parse(req.body);
    res.json(await s.projects.updateDefinition(ctxOf(req), p(req, "id"), changes));
  });
  r.get(
    "/projects/:id/audit",
    async (req, res) =>
      void res.json(await s.audit.list(ctxOf(req), p(req, "id"), q(req, "entityId"))),
  );

  r.get(
    "/projects/:id/metrics",
    async (req, res) => void res.json(await s.metrics.projectMetrics(ctxOf(req), p(req, "id"))),
  );

  // Plans
  r.get(
    "/projects/:id/dependency-issues",
    async (req, res) => void res.json(await s.plans.dependencyIssues(ctxOf(req), p(req, "id"))),
  );
  r.get(
    "/projects/:id/plans",
    async (req, res) => void res.json(await s.plans.list(ctxOf(req), p(req, "id"))),
  );
  r.post(
    "/projects/:id/plans",
    async (req, res) =>
      void res
        .status(201)
        .json(await s.plans.create(ctxOf(req), p(req, "id"), createPlanInput.parse(req.body))),
  );
  r.get(
    "/plans/:id",
    async (req, res) => void res.json(await s.plans.get(ctxOf(req), p(req, "id"))),
  );
  r.delete("/plans/:id", async (req, res) => {
    await s.plans.delete(
      ctxOf(req),
      p(req, "id"),
      version.parse({ version: Number(q(req, "version")) }).version,
    );
    res.status(204).end();
  });
  r.patch(
    "/plans/:id",
    async (req, res) =>
      void res.json(
        await s.plans.update(ctxOf(req), p(req, "id"), updatePlanInput.parse(req.body)),
      ),
  );
  r.get(
    "/plans/:id/view",
    async (req, res) => void res.json(await s.plans.getView(ctxOf(req), p(req, "id"))),
  );

  // Items, references, dependencies
  r.post(
    "/items",
    async (req, res) =>
      void res.status(201).json(await s.items.create(ctxOf(req), createTaskInput.parse(req.body))),
  );
  r.get(
    "/items/:id",
    async (req, res) => void res.json(await s.items.get(ctxOf(req), p(req, "id"))),
  );
  r.patch(
    "/items/:id",
    async (req, res) =>
      void res.json(
        await s.items.update(ctxOf(req), p(req, "id"), updateTaskInput.parse(req.body)),
      ),
  );
  r.post(
    "/items/:id/move",
    async (req, res) =>
      void res.json(await s.items.move(ctxOf(req), p(req, "id"), moveTaskInput.parse(req.body))),
  );
  r.post(
    "/items/:id/reorder",
    async (req, res) =>
      void res.json(
        await s.items.reorder(ctxOf(req), p(req, "id"), reorderTaskInput.parse(req.body)),
      ),
  );
  r.post(
    "/items/:id/level",
    async (req, res) =>
      void res.json(
        await s.items.changeLevel(ctxOf(req), p(req, "id"), changeTaskLevelInput.parse(req.body)),
      ),
  );
  r.put(
    "/items/:id/predecessors",
    async (req, res) =>
      void res.json(
        await s.items.setPredecessors(
          ctxOf(req),
          p(req, "id"),
          setPredecessorsInput.parse(req.body),
        ),
      ),
  );
  r.delete("/items/:id", async (req, res) => {
    await s.items.delete(
      ctxOf(req),
      p(req, "id"),
      version.parse({ version: Number(q(req, "version")) }).version,
    );
    res.status(204).end();
  });
  r.post(
    "/references",
    async (req, res) =>
      void res
        .status(201)
        .json(await s.items.addReference(ctxOf(req), addReferenceInput.parse(req.body))),
  );
  r.get(
    "/items/:id/approvals",
    async (req, res) =>
      void res.json(await s.changeRequests.pendingForItem(ctxOf(req), p(req, "id"))),
  );
  r.get(
    "/items/:id/history",
    async (req, res) => void res.json(await s.audit.taskHistory(ctxOf(req), p(req, "id"))),
  );
  r.get(
    "/items/:id/reference-targets",
    async (req, res) => void res.json(await s.items.referenceTargets(ctxOf(req), p(req, "id"))),
  );
  r.post(
    "/references/:id/type",
    async (req, res) =>
      void res.json(
        await s.links.setReferenceType(
          ctxOf(req),
          p(req, "id"),
          setReferenceTypeInput.parse(req.body),
        ),
      ),
  );
  r.post(
    "/references/:id/move",
    async (req, res) =>
      void res.json(
        await s.items.moveReference(ctxOf(req), p(req, "id"), moveReferenceInput.parse(req.body)),
      ),
  );
  r.post(
    "/references/:id/reorder",
    async (req, res) =>
      void res.json(
        await s.items.reorderReference(ctxOf(req), p(req, "id"), reorderTaskInput.parse(req.body)),
      ),
  );
  r.post(
    "/references/:id/level",
    async (req, res) =>
      void res.json(
        await s.items.changeReferenceLevel(
          ctxOf(req),
          p(req, "id"),
          changeTaskLevelInput.parse(req.body),
        ),
      ),
  );
  r.post(
    "/references/:id/propose",
    async (req, res) =>
      void res
        .status(201)
        .json(
          await s.changeRequests.proposeTaskChange(
            ctxOf(req),
            p(req, "id"),
            proposeTaskChangeInput.parse(req.body),
          ),
        ),
  );
  r.delete("/references/:id", async (req, res) => {
    await s.items.removeReference(ctxOf(req), p(req, "id"));
    res.status(204).end();
  });
  r.post(
    "/dependencies",
    async (req, res) =>
      void res
        .status(201)
        .json(await s.items.createDependency(ctxOf(req), createDependencyInput.parse(req.body))),
  );
  r.delete("/dependencies/:id", async (req, res) => {
    await s.items.deleteDependency(ctxOf(req), p(req, "id"));
    res.status(204).end();
  });

  // Links

  // Baselines
  r.get(
    "/plans/:id/baselines",
    async (req, res) => void res.json(await s.baselines.list(ctxOf(req), p(req, "id"))),
  );
  r.get(
    "/plans/:id/baselines/tree",
    async (req, res) => void res.json(await s.baselines.tree(ctxOf(req), p(req, "id"))),
  );
  r.post(
    "/baselines",
    async (req, res) =>
      void res
        .status(201)
        .json(await s.baselines.create(ctxOf(req), createBaselineInput.parse(req.body))),
  );
  r.post(
    "/baselines/compare",
    async (req, res) =>
      void res.json(await s.baselines.compare(ctxOf(req), compareBaselinesInput.parse(req.body))),
  );
  r.get(
    "/baselines/:id",
    async (req, res) => void res.json(await s.baselines.get(ctxOf(req), p(req, "id"))),
  );
  r.post(
    "/baselines/:id/lock",
    async (req, res) =>
      void res.json(
        await s.baselines.lock(ctxOf(req), p(req, "id"), version.parse(req.body).version),
      ),
  );
  r.put(
    "/baselines/:id/items/:itemId",
    async (req, res) =>
      void res.json(
        await s.baselines.updateBranchItem(
          ctxOf(req),
          p(req, "id"),
          p(req, "itemId"),
          updateBaselineItemInput.parse(req.body),
        ),
      ),
  );
  r.delete("/baselines/:id", async (req, res) => {
    await s.baselines.delete(ctxOf(req), p(req, "id"));
    res.status(204).end();
  });

  // Change requests and approvals
  r.get(
    "/plans/:id/change-requests",
    async (req, res) => void res.json(await s.changeRequests.list(ctxOf(req), p(req, "id"))),
  );
  r.post(
    "/change-requests",
    async (req, res) =>
      void res
        .status(201)
        .json(await s.changeRequests.create(ctxOf(req), createChangeRequestInput.parse(req.body))),
  );
  r.get(
    "/change-requests/:id",
    async (req, res) => void res.json(await s.changeRequests.get(ctxOf(req), p(req, "id"))),
  );
  r.post(
    "/change-requests/:id/withdraw",
    async (req, res) => void res.json(await s.changeRequests.withdraw(ctxOf(req), p(req, "id"))),
  );
  r.get(
    "/approvals/pending",
    async (req, res) =>
      void res.json(
        await s.changeRequests.listPending(
          ctxOf(req),
          q(req, "projectId"),
          q(req, "subprojects") === "true",
        ),
      ),
  );
  r.post(
    "/approvals/:id/decision",
    async (req, res) =>
      void res.json(
        await s.changeRequests.decide(
          ctxOf(req),
          p(req, "id"),
          decideApprovalInput.parse(req.body),
        ),
      ),
  );

  // Timelines and workspaces
  r.get(
    "/projects/:id/timelines",
    async (req, res) => void res.json(await s.timelines.list(ctxOf(req), p(req, "id"))),
  );
  r.post(
    "/projects/:id/timelines",
    async (req, res) =>
      void res
        .status(201)
        .json(
          await s.timelines.create(ctxOf(req), p(req, "id"), createTimelineInput.parse(req.body)),
        ),
  );
  r.get(
    "/timelines/:id",
    async (req, res) => void res.json(await s.timelines.get(ctxOf(req), p(req, "id"))),
  );
  r.patch(
    "/timelines/:id",
    async (req, res) =>
      void res.json(
        await s.timelines.update(ctxOf(req), p(req, "id"), updateTimelineInput.parse(req.body)),
      ),
  );
  r.delete("/timelines/:id", async (req, res) => {
    await s.timelines.delete(ctxOf(req), p(req, "id"));
    res.status(204).end();
  });
  r.get(
    "/projects/:id/workspaces",
    async (req, res) => void res.json(await s.workspaces.list(ctxOf(req), p(req, "id"))),
  );
  r.post(
    "/projects/:id/workspaces",
    async (req, res) =>
      void res
        .status(201)
        .json(
          await s.workspaces.save(
            ctxOf(req),
            p(req, "id"),
            null,
            saveWorkspaceInput.parse(req.body),
          ),
        ),
  );
  r.put(
    "/projects/:id/workspaces/:workspaceId",
    async (req, res) =>
      void res.json(
        await s.workspaces.save(
          ctxOf(req),
          p(req, "id"),
          p(req, "workspaceId"),
          saveWorkspaceInput.parse(req.body),
        ),
      ),
  );
  r.delete("/workspaces/:id", async (req, res) => {
    await s.workspaces.delete(ctxOf(req), p(req, "id"));
    res.status(204).end();
  });

  // Reports
  r.get(
    "/projects/:id/reports",
    async (req, res) => void res.json(await s.reports.list(ctxOf(req), p(req, "id"))),
  );
  r.post(
    "/projects/:id/reports",
    async (req, res) =>
      void res
        .status(201)
        .json(await s.reports.create(ctxOf(req), p(req, "id"), createReportInput.parse(req.body))),
  );
  r.get(
    "/reports/:id",
    async (req, res) => void res.json(await s.reports.get(ctxOf(req), p(req, "id"))),
  );
  r.put(
    "/reports/:id",
    async (req, res) =>
      void res.json(
        await s.reports.update(ctxOf(req), p(req, "id"), updateReportInput.parse(req.body)),
      ),
  );
  r.delete("/reports/:id", async (req, res) => {
    await s.reports.delete(ctxOf(req), p(req, "id"));
    res.status(204).end();
  });
  r.post("/reports/:id/run", async (req, res) => {
    const result = await s.reports.run(
      ctxOf(req),
      p(req, "id"),
      runReportInput.parse(req.body ?? {}),
    );
    res.setHeader("Content-Type", result.contentType);
    res.setHeader("Content-Disposition", `attachment; filename="${result.fileName}"`);
    res.send(result.encoding === "base64" ? Buffer.from(result.body, "base64") : result.body);
  });

  // WBS Projects
  r.get("/projects/:projectId/wbs-projects", async (req, res) => {
    res.json(await s.wbs.listWBSProjects(ctxOf(req), p(req, "projectId")));
  });
  r.post("/projects/:projectId/wbs-projects", async (req, res) => {
    const project = await s.wbs.createWBSProject(
      ctxOf(req),
      p(req, "projectId"),
      createWBSProjectInput.parse(req.body),
    );
    res.status(201).json(project);
  });
  r.get("/wbs-projects/:id", async (req, res) => {
    res.json(await s.wbs.getWBSProject(ctxOf(req), p(req, "id")));
  });
  r.put("/wbs-projects/:id", async (req, res) => {
    res.json(
      await s.wbs.updateWBSProject(ctxOf(req), p(req, "id"), updateWBSProjectInput.parse(req.body)),
    );
  });
  r.delete("/wbs-projects/:id", async (req, res) => {
    await s.wbs.deleteWBSProject(ctxOf(req), p(req, "id"));
    res.status(204).end();
  });

  // WBS Elements
  r.get("/wbs-elements", async (req, res) => {
    const wbsProjectId = q(req, "wbsProjectId");
    if (!wbsProjectId) {
      return res.status(400).json({ error: "wbsProjectId query parameter required" });
    }
    res.json(await s.wbs.getElementTree(ctxOf(req), wbsProjectId));
  });
  r.post("/wbs-elements", async (req, res) => {
    const input = createWBSElementInput.parse(req.body);
    const element = await s.wbs.createElement(ctxOf(req), input.wbsProjectId, input);
    res.status(201).json(element);
  });
  r.get("/wbs-elements/:id", async (req, res) => {
    res.json(await s.wbs.getElement(ctxOf(req), p(req, "id")));
  });
  r.get("/wbs-elements/:id/placements", async (req, res) => {
    res.json(await s.wbs.getPlacements(ctxOf(req), p(req, "id")));
  });
  /** The tasks linked to a work package, from any plan. */
  r.get("/wbs-elements/:id/tasks", async (req, res) => {
    res.json(await s.wbs.tasksOfWorkPackage(ctxOf(req), p(req, "id")));
  });
  // The project's work packages, shared by all its WBSes.
  r.get("/projects/:projectId/work-packages", async (req, res) => {
    res.json(await s.wbs.listWorkPackages(ctxOf(req), p(req, "projectId")));
  });
  // What each work package is used by (products, tasks), for the WBS graph's icons.
  r.get("/projects/:projectId/work-package-usage", async (req, res) => {
    res.json(await s.wbs.workPackageUsage(ctxOf(req), p(req, "projectId")));
  });
  r.put("/wbs-elements/:id", async (req, res) => {
    res.json(
      await s.wbs.updateElement(ctxOf(req), p(req, "id"), updateWBSElementInput.parse(req.body)),
    );
  });
  r.delete("/wbs-elements/:id", async (req, res) => {
    const result = await s.wbs.deleteElement(ctxOf(req), p(req, "id"));
    res.json(result);
  });

  // Activity Networks
  r.get("/projects/:projectId/activity-networks", async (req, res) => {
    res.json(await s.activityNetwork.listNetworks(ctxOf(req), p(req, "projectId")));
  });
  r.post("/projects/:projectId/activity-networks", async (req, res) => {
    const network = await s.activityNetwork.createNetwork(
      ctxOf(req),
      p(req, "projectId"),
      createActivityNetworkInput.parse(req.body),
    );
    res.status(201).json(network);
  });
  r.get("/activity-networks/:id", async (req, res) => {
    res.json(await s.activityNetwork.getNetwork(ctxOf(req), p(req, "id")));
  });
  r.put("/activity-networks/:id", async (req, res) => {
    res.json(
      await s.activityNetwork.updateNetwork(
        ctxOf(req),
        p(req, "id"),
        updateActivityNetworkInput.parse(req.body),
      ),
    );
  });
  r.delete("/activity-networks/:id", async (req, res) => {
    await s.activityNetwork.deleteNetwork(ctxOf(req), p(req, "id"));
    res.status(204).end();
  });

  // Dependencies between the elements of a WBS (activity networks show them)
  r.get("/wbs-projects/:id/dependencies", async (req, res) => {
    res.json(await s.wbs.listDependencies(ctxOf(req), p(req, "id")));
  });
  r.post("/wbs-projects/:id/dependencies", async (req, res) => {
    const input = createWBSDependencyInput.parse(req.body);
    res.status(201).json(await s.wbs.addDependency(ctxOf(req), p(req, "id"), input));
  });
  r.post("/wbs-projects/:id/dependencies/chain", async (req, res) => {
    const { elementIds } = linkWBSElementsInput.parse(req.body);
    res.status(201).json(await s.wbs.linkElements(ctxOf(req), p(req, "id"), elementIds));
  });
  r.post("/wbs-projects/:id/tasks", async (req, res) => {
    const input = createWorkPackageTasksInput.parse(req.body);
    res.status(201).json(await s.items.createForWorkPackages(ctxOf(req), p(req, "id"), input));
  });
  r.put("/wbs-dependencies/:id", async (req, res) => {
    const input = updateWBSDependencyInput.parse(req.body);
    res.json(await s.wbs.updateDependency(ctxOf(req), p(req, "id"), input));
  });
  r.delete("/wbs-dependencies/:id", async (req, res) => {
    await s.wbs.deleteDependency(ctxOf(req), p(req, "id"));
    res.status(204).end();
  });

  // Task WBS Links
  r.put("/items/:itemId/wbs-link", async (req, res) => {
    const ctx = ctxOf(req);
    const input = setTaskWBSLinkInput.parse(req.body);
    if (input.wbsWorkPackageId) {
      res.json(await s.items.linkTaskToWorkPackage(ctx, p(req, "itemId"), input.wbsWorkPackageId));
    } else {
      res.json(await s.items.unlinkTaskFromWorkPackage(ctx, p(req, "itemId")));
    }
  });

  // Products, their uses by WBS elements and tasks, and product views
  r.get("/projects/:id/products", async (req, res) => {
    res.json(await s.products.list(ctxOf(req), p(req, "id")));
  });
  /** Each product with a line per configuration identifier: producing/using tasks and elements, dates. */
  r.get("/projects/:id/product-overview", async (req, res) => {
    res.json(await s.products.overview(ctxOf(req), p(req, "id")));
  });
  r.post("/projects/:id/products", async (req, res) => {
    res
      .status(201)
      .json(await s.products.create(ctxOf(req), p(req, "id"), createProductInput.parse(req.body)));
  });
  r.get("/products/:id", async (req, res) => {
    res.json(await s.products.get(ctxOf(req), p(req, "id")));
  });
  r.put("/products/:id", async (req, res) => {
    res.json(await s.products.update(ctxOf(req), p(req, "id"), updateProductInput.parse(req.body)));
  });
  r.delete("/products/:id", async (req, res) => {
    await s.products.delete(ctxOf(req), p(req, "id"));
    res.status(204).end();
  });
  r.post("/products/:id/links", async (req, res) => {
    res
      .status(201)
      .json(
        await s.products.addLink(ctxOf(req), p(req, "id"), createProductLinkInput.parse(req.body)),
      );
  });
  r.put("/product-links/:id", async (req, res) => {
    res.json(
      await s.products.updateLink(ctxOf(req), p(req, "id"), updateProductLinkInput.parse(req.body)),
    );
  });
  r.delete("/product-links/:id", async (req, res) => {
    await s.products.removeLink(ctxOf(req), p(req, "id"));
    res.status(204).end();
  });
  r.get("/items/:id/products", async (req, res) => {
    res.json(await s.products.linksOfTask(ctxOf(req), p(req, "id")));
  });
  r.get("/wbs-elements/:id/products", async (req, res) => {
    res.json(await s.products.linksOfElement(ctxOf(req), p(req, "id")));
  });
  r.get("/projects/:id/product-views", async (req, res) => {
    res.json(await s.products.listViews(ctxOf(req), p(req, "id")));
  });
  r.post("/projects/:id/product-views", async (req, res) => {
    res
      .status(201)
      .json(
        await s.products.createView(
          ctxOf(req),
          p(req, "id"),
          createProductViewInput.parse(req.body),
        ),
      );
  });
  r.put("/product-views/:id", async (req, res) => {
    res.json(
      await s.products.updateView(ctxOf(req), p(req, "id"), updateProductViewInput.parse(req.body)),
    );
  });
  r.delete("/product-views/:id", async (req, res) => {
    await s.products.deleteView(ctxOf(req), p(req, "id"));
    res.status(204).end();
  });

  // Organizations (org charts), their positions, and the project's departments
  const o = s.organizations;
  r.get("/projects/:id/organizations", async (req, res) => {
    res.json(await o.list(ctxOf(req), p(req, "id")));
  });
  r.post("/projects/:id/organizations", async (req, res) => {
    const input = createOrganizationInput.parse(req.body);
    res.status(201).json(await o.create(ctxOf(req), p(req, "id"), input));
  });
  r.get("/projects/:id/positions", async (req, res) => {
    res.json(await o.projectPositions(ctxOf(req), p(req, "id")));
  });
  r.get("/organizations/:id", async (req, res) => {
    res.json(await o.get(ctxOf(req), p(req, "id")));
  });
  r.put("/organizations/:id", async (req, res) => {
    res.json(await o.update(ctxOf(req), p(req, "id"), updateOrganizationInput.parse(req.body)));
  });
  r.delete("/organizations/:id", async (req, res) => {
    await o.delete(ctxOf(req), p(req, "id"));
    res.status(204).end();
  });
  r.get("/organizations/:id/positions", async (req, res) => {
    res.json(await o.positions(ctxOf(req), p(req, "id")));
  });
  r.post("/organizations/:id/positions", async (req, res) => {
    const input = createPositionInput.parse(req.body);
    res.status(201).json(await o.createPosition(ctxOf(req), p(req, "id"), input));
  });
  r.put("/organizations/:id/level-layout", async (req, res) => {
    const changed = await o.setLevelLayout(
      ctxOf(req),
      p(req, "id"),
      levelLayoutInput.parse(req.body),
    );
    res.json({ changed });
  });
  r.put("/org-positions/:id", async (req, res) => {
    res.json(await o.updatePosition(ctxOf(req), p(req, "id"), updatePositionInput.parse(req.body)));
  });
  r.delete("/org-positions/:id", async (req, res) => {
    await o.deletePosition(ctxOf(req), p(req, "id"));
    res.status(204).end();
  });
  r.get("/projects/:id/departments", async (req, res) => {
    res.json(await o.departments(ctxOf(req), p(req, "id")));
  });
  r.post("/projects/:id/departments", async (req, res) => {
    const input = createDepartmentInput.parse(req.body);
    res.status(201).json(await o.createDepartment(ctxOf(req), p(req, "id"), input));
  });
  r.put("/departments/:id", async (req, res) => {
    res.json(
      await o.updateDepartment(ctxOf(req), p(req, "id"), updateDepartmentInput.parse(req.body)),
    );
  });
  r.delete("/departments/:id", async (req, res) => {
    await o.deleteDepartment(ctxOf(req), p(req, "id"));
    res.status(204).end();
  });

  return r;
}
