/**
 * Typed REST client. The bearer token lives only in memory (never in
 * localStorage, which is shared by all files on file://). The client never
 * knows which storage backend the server uses.
 */
import type {
  CreateDepartmentInput,
  CreateOrganizationInput,
  CreatePositionInput,
  Department,
  OrgPosition,
  Organization,
  UpdateDepartmentInput,
  UpdateOrganizationInput,
  UpdatePositionInput,
  LevelLayoutInput,
} from "@planning/shared";
import type {
  AddReferenceInput,
  ApiErrorBody,
  AssignRoleInput,
  AuthInfo,
  Baseline,
  BaselineComparison,
  BaselineDefinition,
  BaselineTreeNode,
  ChangeRequest,
  ChangeRequestWithApprovals,
  CompareBaselinesInput,
  CreateBaselineInput,
  CreateChangeRequestInput,
  CreateDependencyInput,
  CreatePlanInput,
  UpdatePlanInput,
  CreateProjectInput,
  CreateTaskInput,
  CreateTimelineInput,
  DecideApprovalInput,
  Dependency,
  InviteResult,
  InviteUserInput,
  LoginResult,
  PasswordLinkResult,
  SignUpInput,
  UpdateUserInput,
  UserMembership,
  MoveReferenceInput,
  MoveTaskInput,
  PendingApproval,
  Plan,
  PlanDependencyIssues,
  PlanItemReference,
  PlanLink,
  PlanView,
  Project,
  ProjectMetrics,
  ProjectSummary,
  ProposeTaskChangeInput,
  ReferenceTarget,
  PublicUser,
  ReorderTaskInput,
  ChangeTaskLevelInput,
  ReportDefinition,
  UpdateReportInput,
  RoleAssignment,
  RunReportInput,
  SaveWorkspaceInput,
  SetPredecessorsInput,
  SetReferenceTypeInput,
  SetupInput,
  TaskApprovalRequest,
  TaskHistory,
  Task,
  Timeline,
  UpdateBaselineItemInput,
  UpdateProjectInput,
  UpdateTaskInput,
  UpdateTimelineInput,
  UserPreferences,
  Workspace,
  WBSProject,
  WorkPackage,
  WorkPackageTasks,
  WorkPackageUsage,
  WBSElement,
  WBSNode,
  ActivityNetwork,
  WBSDependency,
  CreateWBSProjectInput,
  UpdateWBSProjectInput,
  CreateWBSElementInput,
  UpdateWBSElementInput,
  CreateActivityNetworkInput,
  UpdateActivityNetworkInput,
  CreateWBSDependencyInput,
  UpdateWBSDependencyInput,
  Product,
  ProductLink,
  ProductOverview,
  ProductView,
  CreateProductInput,
  UpdateProductInput,
  CreateProductLinkInput,
  UpdateProductLinkInput,
  CreateProductViewInput,
  UpdateProductViewInput,
  UUID,
  CreateWorkPackageTasksInput,
  WorkPackageTasksCreated,
} from "@planning/shared";
import { apiUrl, configError } from "../config";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

let token: string | null = null;
let onUnauthorized: (() => void) | null = null;

export function setToken(value: string | null): void {
  token = value;
}

export function getToken(): string | null {
  return token;
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  onUnauthorized = handler;
}

type Input = Partial<CreateTaskInput> | object;

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  // Never send credentials to a server URL that is missing or unencrypted.
  if (configError) throw new Error(configError);
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  let res: Response;
  try {
    res = await fetch(`${apiUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "NETWORK", "Cannot reach the planning server");
  }
  if (res.status === 204) return undefined as T;
  if (!res.ok) {
    const err = (await res.json().catch(() => null)) as ApiErrorBody | null;
    if (res.status === 401 && token) onUnauthorized?.();
    throw new ApiError(res.status, err?.error.code ?? "HTTP", err?.error.message ?? res.statusText);
  }
  return (await res.json()) as T;
}

const get = <T>(path: string) => request<T>("GET", path);
const post = <T>(path: string, body: Input = {}) => request<T>("POST", path, body);
const patch = <T>(path: string, body: Input) => request<T>("PATCH", path, body);
const put = <T>(path: string, body: Input) => request<T>("PUT", path, body);
const del = (path: string) => request<void>("DELETE", path);
const enc = encodeURIComponent;

export const api = {
  auth: {
    info: () => get<AuthInfo>("/api/auth/info"),
    setup: (input: SetupInput) => post<LoginResult>("/api/auth/setup", input),
    login: (username: string, password: string) =>
      post<LoginResult>("/api/auth/login", { username, password }),
    exchange: (code: string) => post<LoginResult>("/api/auth/sso/exchange", { code }),
    /** Create an account; the set-password link is emailed. */
    signUp: (input: SignUpInput) => post<{ mailSent: boolean }>("/api/auth/signup", input),
    /** Use a set-password link and sign in. */
    setPassword: (token: string, password: string) =>
      post<LoginResult>("/api/auth/set-password", { token, password }),
    logout: () => post<void>("/api/auth/logout"),
    me: () => get<PublicUser>("/api/auth/me"),
    ssoStartUrl: () => `${apiUrl}/api/auth/sso/start`,
  },
  users: {
    list: () => get<PublicUser[]>("/api/users"),
    /** Role assignments in the projects the signed-in user can read. */
    memberships: () => get<UserMembership[]>("/api/users/memberships"),
    invite: (input: InviteUserInput) => post<InviteResult>("/api/users/invite", input),
    update: (id: string, input: UpdateUserInput) =>
      patch<PublicUser>(`/api/users/${enc(id)}`, input),
    sendPasswordLink: (id: string) =>
      post<PasswordLinkResult>(`/api/users/${enc(id)}/password-link`),
    /** The signed-in user's own UI settings. */
    setPreferences: (preferences: UserPreferences) =>
      put<PublicUser>("/api/users/me/preferences", preferences),
  },
  projects: {
    list: () => get<ProjectSummary[]>("/api/projects"),
    create: (input: Partial<CreateProjectInput> & { name: string }) =>
      post<Project>("/api/projects", input),
    get: (id: string) => get<Project>(`/api/projects/${enc(id)}`),
    update: (id: string, input: UpdateProjectInput) =>
      patch<Project>(`/api/projects/${enc(id)}`, input),
    members: (id: string) => get<RoleAssignment[]>(`/api/projects/${enc(id)}/members`),
    assignRole: (id: string, input: AssignRoleInput) =>
      post<RoleAssignment>(`/api/projects/${enc(id)}/members`, input),
    removeRole: (id: string, assignmentId: string) =>
      del(`/api/projects/${enc(id)}/members/${enc(assignmentId)}`),
    definitions: (id: string) => get<BaselineDefinition[]>(`/api/projects/${enc(id)}/definitions`),
    metrics: (id: string) => get<ProjectMetrics>(`/api/projects/${enc(id)}/metrics`),
  },
  plans: {
    list: (projectId: string) => get<Plan[]>(`/api/projects/${enc(projectId)}/plans`),
    dependencyIssues: (projectId: string) =>
      get<PlanDependencyIssues[]>(`/api/projects/${enc(projectId)}/dependency-issues`),
    create: (projectId: string, input: CreatePlanInput) =>
      post<Plan>(`/api/projects/${enc(projectId)}/plans`, input),
    view: (planId: string) => get<PlanView>(`/api/plans/${enc(planId)}/view`),
    update: (planId: string, input: UpdatePlanInput) =>
      patch<Plan>(`/api/plans/${enc(planId)}`, input),
    delete: (planId: string, version: number) =>
      del(`/api/plans/${enc(planId)}?version=${version}`),
  },
  items: {
    get: (id: string) => get<Task>(`/api/items/${enc(id)}`),
    create: (input: CreateTaskInput) => post<Task>("/api/items", input),
    update: (id: string, input: UpdateTaskInput) => patch<Task>(`/api/items/${enc(id)}`, input),
    move: (id: string, input: MoveTaskInput) => post<Task>(`/api/items/${enc(id)}/move`, input),
    reorder: (id: string, input: ReorderTaskInput) =>
      post<Task>(`/api/items/${enc(id)}/reorder`, input),
    changeLevel: (id: string, input: ChangeTaskLevelInput) =>
      post<Task>(`/api/items/${enc(id)}/level`, input),
    setPredecessors: (id: string, input: SetPredecessorsInput) =>
      put<Dependency[]>(`/api/items/${enc(id)}/predecessors`, input),
    delete: (id: string, version: number) => del(`/api/items/${enc(id)}?version=${version}`),
    addReference: (input: Partial<AddReferenceInput> & { itemId: string; planId: string }) =>
      post<PlanItemReference>("/api/references", input),
    referenceTargets: (itemId: string) =>
      get<ReferenceTarget[]>(`/api/items/${enc(itemId)}/reference-targets`),
    setReferenceType: (id: string, input: SetReferenceTypeInput) =>
      post<PlanLink>(`/api/references/${enc(id)}/type`, input),
    removeReference: (id: string) => del(`/api/references/${enc(id)}`),
    moveReference: (id: string, input: MoveReferenceInput) =>
      post<PlanItemReference>(`/api/references/${enc(id)}/move`, input),
    reorderReference: (id: string, input: ReorderTaskInput) =>
      post<PlanItemReference>(`/api/references/${enc(id)}/reorder`, input),
    changeReferenceLevel: (id: string, input: ChangeTaskLevelInput) =>
      post<PlanItemReference>(`/api/references/${enc(id)}/level`, input),
    proposeTaskChange: (id: string, input: Partial<ProposeTaskChangeInput>) =>
      post<ChangeRequestWithApprovals>(`/api/references/${enc(id)}/propose`, input),
    createDependency: (input: CreateDependencyInput) =>
      post<Dependency>("/api/dependencies", input),
    deleteDependency: (id: string) => del(`/api/dependencies/${enc(id)}`),
    /** Link a task to a WBS work package, or unlink it (null). */
    linkToWBSWorkPackage: (taskId: string, wbsWorkPackageId: string | null) =>
      put<Task>(`/api/items/${enc(taskId)}/wbs-link`, { wbsWorkPackageId }),
  },
  baselines: {
    list: (planId: string) => get<Baseline[]>(`/api/plans/${enc(planId)}/baselines`),
    tree: (planId: string) => get<BaselineTreeNode[]>(`/api/plans/${enc(planId)}/baselines/tree`),
    get: (id: string) => get<Baseline>(`/api/baselines/${enc(id)}`),
    create: (input: CreateBaselineInput) => post<Baseline>("/api/baselines", input),
    lock: (id: string, version: number) =>
      post<Baseline>(`/api/baselines/${enc(id)}/lock`, { version }),
    updateItem: (id: string, itemId: string, input: UpdateBaselineItemInput) =>
      put<Baseline>(`/api/baselines/${enc(id)}/items/${enc(itemId)}`, input),
    delete: (id: string) => del(`/api/baselines/${enc(id)}`),
    compare: (input: CompareBaselinesInput) =>
      post<BaselineComparison>("/api/baselines/compare", input),
  },
  changeRequests: {
    list: (planId: string) =>
      get<ChangeRequestWithApprovals[]>(`/api/plans/${enc(planId)}/change-requests`),
    create: (input: CreateChangeRequestInput) =>
      post<ChangeRequestWithApprovals>("/api/change-requests", input),
    withdraw: (id: string) => post<ChangeRequest>(`/api/change-requests/${enc(id)}/withdraw`),
    /** Pending approvals the user can decide; with `subprojects`, also of the project's subprojects. */
    pending: (projectId?: string, subprojects = false) =>
      get<PendingApproval[]>(
        `/api/approvals/pending${projectId ? `?projectId=${enc(projectId)}${subprojects ? "&subprojects=true" : ""}` : ""}`,
      ),
    forItem: (itemId: string) => get<TaskApprovalRequest[]>(`/api/items/${enc(itemId)}/approvals`),
    history: (itemId: string) => get<TaskHistory>(`/api/items/${enc(itemId)}/history`),
    decide: (approvalId: string, input: DecideApprovalInput) =>
      post<ChangeRequestWithApprovals>(`/api/approvals/${enc(approvalId)}/decision`, input),
  },
  timelines: {
    list: (projectId: string) => get<Timeline[]>(`/api/projects/${enc(projectId)}/timelines`),
    get: (id: string) => get<Timeline>(`/api/timelines/${enc(id)}`),
    create: (projectId: string, input: CreateTimelineInput) =>
      post<Timeline>(`/api/projects/${enc(projectId)}/timelines`, input),
    update: (id: string, input: UpdateTimelineInput) =>
      patch<Timeline>(`/api/timelines/${enc(id)}`, input),
  },
  workspaces: {
    list: (projectId: string) => get<Workspace[]>(`/api/projects/${enc(projectId)}/workspaces`),
    create: (projectId: string, input: SaveWorkspaceInput) =>
      post<Workspace>(`/api/projects/${enc(projectId)}/workspaces`, input),
    update: (projectId: string, id: string, input: SaveWorkspaceInput) =>
      put<Workspace>(`/api/projects/${enc(projectId)}/workspaces/${enc(id)}`, input),
  },
  reports: {
    list: (projectId: string) => get<ReportDefinition[]>(`/api/projects/${enc(projectId)}/reports`),
    create: (projectId: string, name: string) =>
      post<ReportDefinition>(`/api/projects/${enc(projectId)}/reports`, { name }),
    get: (id: string) => get<ReportDefinition>(`/api/reports/${enc(id)}`),
    update: (id: string, input: UpdateReportInput) =>
      put<ReportDefinition>(`/api/reports/${enc(id)}`, input),
    delete: (id: string) => del(`/api/reports/${enc(id)}`),
    /** Returns the generated file. */
    run: async (id: string, input: Partial<RunReportInput>): Promise<Blob> => {
      if (configError) throw new Error(configError);
      const res = await fetch(`${apiUrl}/api/reports/${enc(id)}/run`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(input),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as ApiErrorBody | null;
        throw new ApiError(
          res.status,
          err?.error.code ?? "HTTP",
          err?.error.message ?? res.statusText,
        );
      }
      return res.blob();
    },
  },
  wbs: {
    listProjects: (projectId: UUID) =>
      get<WBSProject[]>(`/api/projects/${enc(projectId)}/wbs-projects`),
    getProject: (id: UUID) => get<WBSProject>(`/api/wbs-projects/${enc(id)}`),
    createProject: (projectId: UUID, input: CreateWBSProjectInput) =>
      post<WBSProject>(`/api/projects/${enc(projectId)}/wbs-projects`, input),
    updateProject: (id: UUID, input: UpdateWBSProjectInput) =>
      put<WBSProject>(`/api/wbs-projects/${enc(id)}`, input),
    deleteProject: (id: UUID) => del(`/api/wbs-projects/${enc(id)}`),
    /** One WBS: its summary elements and every work package of the project, as placed there. */
    getElementTree: (wbsProjectId: UUID) =>
      get<WBSNode[]>(`/api/wbs-elements?wbsProjectId=${enc(wbsProjectId)}`),
    getElement: (id: UUID) => get<WBSElement>(`/api/wbs-elements/${enc(id)}`),
    /** The project's work packages, shared by all its WBSes. */
    workPackages: (projectId: UUID) =>
      get<WorkPackage[]>(`/api/projects/${enc(projectId)}/work-packages`),
    /** The tasks linked to a work package, from any plan. */
    tasksOfWorkPackage: (id: UUID) => get<WorkPackageTasks>(`/api/wbs-elements/${enc(id)}/tasks`),
    workPackageUsage: (projectId: UUID) =>
      get<Record<UUID, WorkPackageUsage>>(`/api/projects/${enc(projectId)}/work-package-usage`),
    createElement: (input: CreateWBSElementInput) => post<WBSNode>("/api/wbs-elements", input),
    updateElement: (id: UUID, input: UpdateWBSElementInput) =>
      put<WBSNode>(`/api/wbs-elements/${enc(id)}`, input),
    deleteElement: (id: UUID) => del(`/api/wbs-elements/${enc(id)}`),
    /** Dependencies between the WBS's elements (activity networks show them). */
    dependencies: (wbsProjectId: UUID) =>
      get<WBSDependency[]>(`/api/wbs-projects/${enc(wbsProjectId)}/dependencies`),
    addDependency: (wbsProjectId: UUID, input: CreateWBSDependencyInput) =>
      post<WBSDependency>(`/api/wbs-projects/${enc(wbsProjectId)}/dependencies`, input),
    /** Finish-to-Start from each element to the next; pairs already linked are skipped. */
    linkElements: (wbsProjectId: UUID, elementIds: UUID[]) =>
      post<WBSDependency[]>(`/api/wbs-projects/${enc(wbsProjectId)}/dependencies/chain`, {
        elementIds,
      }),
    updateDependency: (id: UUID, input: UpdateWBSDependencyInput) =>
      put<WBSDependency>(`/api/wbs-dependencies/${enc(id)}`, input),
    deleteDependency: (id: UUID) => del(`/api/wbs-dependencies/${enc(id)}`),
    /** A task in a plan for each work package of the WBS (`ItemService.createForWorkPackages`). */
    createTasks: (wbsProjectId: UUID, input: CreateWorkPackageTasksInput) =>
      post<WorkPackageTasksCreated>(`/api/wbs-projects/${enc(wbsProjectId)}/tasks`, input),
  },
  activityNetworks: {
    list: (projectId: UUID) =>
      get<ActivityNetwork[]>(`/api/projects/${enc(projectId)}/activity-networks`),
    get: (id: UUID) => get<ActivityNetwork>(`/api/activity-networks/${enc(id)}`),
    create: (projectId: UUID, input: CreateActivityNetworkInput) =>
      post<ActivityNetwork>(`/api/projects/${enc(projectId)}/activity-networks`, input),
    update: (id: UUID, input: UpdateActivityNetworkInput) =>
      put<ActivityNetwork>(`/api/activity-networks/${enc(id)}`, input),
    delete: (id: UUID) => del(`/api/activity-networks/${enc(id)}`),
  },
  products: {
    list: (projectId: UUID) => get<Product[]>(`/api/projects/${enc(projectId)}/products`),
    /** Each product with a line per configuration identifier, its producers, users and dates. */
    overview: (projectId: UUID) =>
      get<ProductOverview[]>(`/api/projects/${enc(projectId)}/product-overview`),
    create: (projectId: UUID, input: CreateProductInput) =>
      post<Product>(`/api/projects/${enc(projectId)}/products`, input),
    update: (id: UUID, input: UpdateProductInput) =>
      put<Product>(`/api/products/${enc(id)}`, input),
    delete: (id: UUID) => del(`/api/products/${enc(id)}`),
    linksOfTask: (taskId: UUID) => get<ProductLink[]>(`/api/items/${enc(taskId)}/products`),
    linksOfElement: (elementId: UUID) =>
      get<ProductLink[]>(`/api/wbs-elements/${enc(elementId)}/products`),
    addLink: (productId: UUID, input: CreateProductLinkInput) =>
      post<ProductLink>(`/api/products/${enc(productId)}/links`, input),
    updateLink: (id: UUID, input: UpdateProductLinkInput) =>
      put<ProductLink>(`/api/product-links/${enc(id)}`, input),
    removeLink: (id: UUID) => del(`/api/product-links/${enc(id)}`),
    views: (projectId: UUID) => get<ProductView[]>(`/api/projects/${enc(projectId)}/product-views`),
    createView: (projectId: UUID, input: CreateProductViewInput) =>
      post<ProductView>(`/api/projects/${enc(projectId)}/product-views`, input),
    updateView: (id: UUID, input: UpdateProductViewInput) =>
      put<ProductView>(`/api/product-views/${enc(id)}`, input),
    deleteView: (id: UUID) => del(`/api/product-views/${enc(id)}`),
  },
  organizations: {
    list: (projectId: UUID) => get<Organization[]>(`/api/projects/${enc(projectId)}/organizations`),
    create: (projectId: UUID, input: CreateOrganizationInput) =>
      post<Organization>(`/api/projects/${enc(projectId)}/organizations`, input),
    update: (id: UUID, input: UpdateOrganizationInput) =>
      put<Organization>(`/api/organizations/${enc(id)}`, input),
    delete: (id: UUID) => del(`/api/organizations/${enc(id)}`),
    /** All positions of the project's organizations, by title. */
    projectPositions: (projectId: UUID) =>
      get<OrgPosition[]>(`/api/projects/${enc(projectId)}/positions`),
    /** Parents before their subordinates, siblings in order. */
    positions: (id: UUID) => get<OrgPosition[]>(`/api/organizations/${enc(id)}/positions`),
    createPosition: (id: UUID, input: CreatePositionInput) =>
      post<OrgPosition>(`/api/organizations/${enc(id)}/positions`, input),
    updatePosition: (id: UUID, input: UpdatePositionInput) =>
      put<OrgPosition>(`/api/org-positions/${enc(id)}`, input),
    deletePosition: (id: UUID) => del(`/api/org-positions/${enc(id)}`),
    /** Draw the subordinates of every position on a level the same way. */
    setLevelLayout: (organizationId: UUID, input: LevelLayoutInput) =>
      put<{ changed: number }>(`/api/organizations/${enc(organizationId)}/level-layout`, input),
    departments: (projectId: UUID) =>
      get<Department[]>(`/api/projects/${enc(projectId)}/departments`),
    createDepartment: (projectId: UUID, input: CreateDepartmentInput) =>
      post<Department>(`/api/projects/${enc(projectId)}/departments`, input),
    updateDepartment: (id: UUID, input: UpdateDepartmentInput) =>
      put<Department>(`/api/departments/${enc(id)}`, input),
    deleteDepartment: (id: UUID) => del(`/api/departments/${enc(id)}`),
  },
};
