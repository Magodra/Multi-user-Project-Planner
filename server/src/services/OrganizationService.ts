/**
 * Project organizations (org charts), their positions and the project's
 * departments.
 *
 * Reading needs `project.read`. Organizations, positions and departments are
 * changed by editors of the project's plans (`requireProjectEditor`), like
 * the project's WBSes and products. A position is held by a project member
 * (a user with a role in the project) or is vacant.
 */
import {
  type CreateDepartmentInput,
  type CreateOrganizationInput,
  type CreatePositionInput,
  type Department,
  type LevelLayoutInput,
  type OrgPosition,
  type Organization,
  type UpdateDepartmentInput,
  type UpdateOrganizationInput,
  type UpdatePositionInput,
  REPORTING_LEVELS,
  connectorOf,
  lineLabelOf,
  type OrgLineLabels,
  createDepartmentInput,
  createOrganizationInput,
  createPositionInput,
  levelLayoutInput,
  levelOf,
  positionsInOrder,
  updateDepartmentInput,
  updateOrganizationInput,
  updatePositionInput,
} from "@planning/shared";
import { ConflictError, ValidationError } from "../domain/errors.js";
import {
  afterRemoval,
  assertPosition,
  assertReportingLines,
  siblingOrder,
} from "../domain/organizations.js";
import type { StorageAdapter } from "../storage/StorageAdapter.js";
import type { AccessService } from "./AccessService.js";
import type { AuditService } from "./AuditService.js";
import type { EventBus } from "./events.js";
import { removeFromReports } from "./reports/ReportService.js";
import { assertMembers } from "./resources.js";
import { type ServiceContext, mustGet, newMeta, touch } from "./support.js";

export class OrganizationService {
  constructor(
    private readonly storage: StorageAdapter,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly events: EventBus,
  ) {}

  // --- organizations ---------------------------------------------------------

  async list(ctx: ServiceContext, projectId: string): Promise<Organization[]> {
    await this.access.require(ctx, projectId, null, "project.read");
    return (await this.storage.query("organization", { projectId })).sort(byName);
  }

  async get(ctx: ServiceContext, organizationId: string): Promise<Organization> {
    const organization = await mustGet(this.storage, "organization", organizationId);
    await this.access.require(ctx, organization.projectId, null, "project.read");
    return organization;
  }

  async create(
    ctx: ServiceContext,
    projectId: string,
    raw: CreateOrganizationInput,
  ): Promise<Organization> {
    const input = createOrganizationInput.parse(raw);
    await mustGet(this.storage, "project", projectId);
    await this.access.requireProjectEditor(ctx, projectId);
    const organization: Organization = {
      ...newMeta(ctx),
      projectId,
      name: input.name,
      description: input.description,
      ...(input.connectors && { connectors: input.connectors }),
      ...(input.lineLabels && { lineLabels: lineLabelsOf(input.lineLabels) }),
    };
    const saved = await this.storage.transaction(async (tx) => {
      const o = await tx.save("organization", organization);
      await this.audit.record(tx, ctx, {
        projectId,
        entityType: "organization",
        entityId: o.id,
        action: "create",
        details: { name: o.name },
      });
      return o;
    });
    this.emit(projectId, "organization", saved.id, "create");
    return saved;
  }

  async update(
    ctx: ServiceContext,
    organizationId: string,
    raw: UpdateOrganizationInput,
  ): Promise<Organization> {
    const input = updateOrganizationInput.parse(raw);
    const existing = await mustGet(this.storage, "organization", organizationId);
    await this.access.requireProjectEditor(ctx, existing.projectId);
    const saved = await this.storage.transaction(async (tx) => {
      const current = await mustGet(tx, "organization", organizationId);
      if (current.version !== input.version)
        throw new ConflictError("Organization was changed by someone else");
      const o = await tx.save(
        "organization",
        touch(current, ctx, {
          ...(input.name !== undefined && { name: input.name }),
          ...(input.description !== undefined && { description: input.description }),
          ...(input.connectors !== undefined && { connectors: input.connectors }),
          ...(input.lineLabels !== undefined && { lineLabels: lineLabelsOf(input.lineLabels) }),
        }),
      );
      const labelsChanged =
        input.lineLabels !== undefined &&
        REPORTING_LEVELS.some((l) => lineLabelOf(current, l) !== lineLabelOf(o, l));
      const connectorsChanged =
        input.connectors !== undefined &&
        REPORTING_LEVELS.some((l) => connectorOf(current, l) !== connectorOf(o, l));
      await this.audit.record(tx, ctx, {
        projectId: o.projectId,
        entityType: "organization",
        entityId: o.id,
        action: "update",
        details: {
          name: o.name,
          ...(connectorsChanged && { connectors: o.connectors }),
          ...(labelsChanged && { lineLabels: o.lineLabels }),
        },
      });
      return o;
    });
    this.emit(saved.projectId, "organization", saved.id, "update");
    return saved;
  }

  /** Delete an organization with its positions; its report elements go too. */
  async delete(ctx: ServiceContext, organizationId: string): Promise<void> {
    const organization = await mustGet(this.storage, "organization", organizationId);
    await this.access.requireProjectEditor(ctx, organization.projectId);
    await this.storage.transaction(async (tx) => {
      const positions = await tx.query("orgPosition", { organizationId });
      for (const p of positions) await tx.delete("orgPosition", p.id, p.version);
      await removeFromReports(tx, ctx.user.id, organization.projectId, { organizationId });
      await tx.delete("organization", organization.id, organization.version);
      await this.audit.record(tx, ctx, {
        projectId: organization.projectId,
        entityType: "organization",
        entityId: organization.id,
        action: "delete",
        // The positions' ids and creation times keep the metrics' history (`positionLifetimes`).
        details: {
          name: organization.name,
          positions: positions.length,
          positionList: positions.map((p) => ({ id: p.id, createdAt: p.createdAt })),
        },
      });
    });
    this.emit(organization.projectId, "organization", organization.id, "delete");
  }

  // --- positions -------------------------------------------------------------

  /** The organization's positions, parents before their subordinates, siblings in order. */
  async positions(ctx: ServiceContext, organizationId: string): Promise<OrgPosition[]> {
    const organization = await this.get(ctx, organizationId);
    return positionsInOrder(
      await this.storage.query("orgPosition", { organizationId: organization.id }),
    );
  }

  /** Every position in the project's organizations (e.g. to list who holds which). */
  async projectPositions(ctx: ServiceContext, projectId: string): Promise<OrgPosition[]> {
    await this.access.require(ctx, projectId, null, "project.read");
    return (await this.storage.query("orgPosition", { projectId })).sort(
      (a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id),
    );
  }

  async createPosition(
    ctx: ServiceContext,
    organizationId: string,
    raw: CreatePositionInput,
  ): Promise<OrgPosition> {
    const input = createPositionInput.parse(raw);
    const organization = await mustGet(this.storage, "organization", organizationId);
    const { projectId } = organization;
    await this.access.requireProjectEditor(ctx, projectId);
    await this.assertHolder(projectId, input.userId, null);
    await this.assertDepartment(projectId, input.departmentId);
    const saved = await this.storage.transaction(async (tx) => {
      const positions = await tx.query("orgPosition", { organizationId });
      const { sortOrder: place, ...values } = input;
      const position: OrgPosition = {
        ...newMeta(ctx),
        projectId,
        organizationId,
        ...values,
        sortOrder: 0,
      };
      const all = [...positions, position];
      assertPosition(all, position);
      assertReportingLines(all, position, position.reportsTo);
      const order = siblingOrder(all, position.parentId, position.id, place);
      position.sortOrder = order.indexOf(position.id) + 1;
      const p = await tx.save("orgPosition", position);
      await this.saveOrder(tx, ctx, positions, order);
      await this.audit.record(tx, ctx, {
        projectId,
        entityType: "orgPosition",
        entityId: p.id,
        action: "create",
        details: { organizationId, title: p.title, userId: p.userId },
      });
      return p;
    });
    this.emit(projectId, "orgPosition", saved.id, "create");
    return saved;
  }

  /**
   * Change a position: its content (title, department, holder, assistant),
   * its 2nd and 3rd reporting lines, and its place (parent and order among
   * the siblings, which are renumbered).
   */
  async updatePosition(
    ctx: ServiceContext,
    positionId: string,
    raw: UpdatePositionInput,
  ): Promise<OrgPosition> {
    const input = updatePositionInput.parse(raw);
    const existing = await mustGet(this.storage, "orgPosition", positionId);
    const { projectId, organizationId } = existing;
    await this.access.requireProjectEditor(ctx, projectId);
    if (input.userId !== undefined)
      await this.assertHolder(projectId, input.userId, existing.userId);
    if (input.departmentId !== undefined)
      await this.assertDepartment(projectId, input.departmentId);
    const saved = await this.storage.transaction(async (tx) => {
      const positions = await tx.query("orgPosition", { organizationId });
      const current = positions.find((p) => p.id === positionId);
      if (!current || current.version !== input.version)
        throw new ConflictError("Position was changed by someone else");
      const { version: _v, sortOrder: place, ...changes } = input;
      const next: OrgPosition = {
        ...current,
        ...Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined)),
      };
      // A new primary manager is no longer a 2nd or 3rd one.
      if (input.parentId !== undefined && input.reportsTo === undefined)
        next.reportsTo = next.reportsTo.filter((l) => l.managerId !== next.parentId);
      const all = positions.map((p) => (p.id === positionId ? next : p));
      assertPosition(all, next);
      assertReportingLines(all, next, next.reportsTo);
      const moved = next.parentId !== current.parentId || place !== undefined;
      const order = moved ? siblingOrder(all, next.parentId, next.id, place) : null;
      if (order) next.sortOrder = order.indexOf(next.id) + 1;
      const p = await tx.save("orgPosition", touch(current, ctx, next));
      if (order) {
        await this.saveOrder(tx, ctx, all, order);
        // Close the gap where it was.
        if (next.parentId !== current.parentId)
          await this.saveOrder(tx, ctx, all, siblingOrder(all, current.parentId, null));
      }
      await this.audit.record(tx, ctx, {
        projectId,
        entityType: "orgPosition",
        entityId: p.id,
        action: "update",
        details: {
          organizationId,
          title: p.title,
          changes: Object.keys(changes),
          // The holder's history is kept for the metrics.
          ...(p.userId !== current.userId && { userId: p.userId }),
        },
      });
      return p;
    });
    this.emit(projectId, "orgPosition", saved.id, "update");
    return saved;
  }

  /**
   * Draw the subordinates of every position on a level (1 = the top) the same
   * way: as a tree, a list or automatically. Assistants have no subordinates
   * and are left out. Returns the number of positions changed.
   */
  async setLevelLayout(
    ctx: ServiceContext,
    organizationId: string,
    raw: LevelLayoutInput,
  ): Promise<number> {
    const { level, layout } = levelLayoutInput.parse(raw);
    const organization = await mustGet(this.storage, "organization", organizationId);
    await this.access.requireProjectEditor(ctx, organization.projectId);
    const changed = await this.storage.transaction(async (tx) => {
      const positions = await tx.query("orgPosition", { organizationId });
      const onLevel = positions.filter(
        (p) =>
          !p.assistant && levelOf(positions, p.id) === level && (p.layout ?? "auto") !== layout,
      );
      for (const p of onLevel) await tx.save("orgPosition", touch(p, ctx, { layout }));
      if (onLevel.length > 0)
        await this.audit.record(tx, ctx, {
          projectId: organization.projectId,
          entityType: "organization",
          entityId: organization.id,
          action: "update",
          details: { name: organization.name, level, layout, positions: onLevel.length },
        });
      return onLevel.length;
    });
    if (changed > 0) this.emit(organization.projectId, "organization", organization.id, "update");
    return changed;
  }

  /**
   * Delete a position. Its subordinates take its place under its manager,
   * and reporting lines to it are removed.
   */
  async deletePosition(ctx: ServiceContext, positionId: string): Promise<void> {
    const position = await mustGet(this.storage, "orgPosition", positionId);
    await this.access.requireProjectEditor(ctx, position.projectId);
    await this.storage.transaction(async (tx) => {
      const positions = await tx.query("orgPosition", { organizationId: position.organizationId });
      const current = positions.find((p) => p.id === positionId);
      if (!current) return;
      for (const changed of afterRemoval(positions, current)) {
        const stored = positions.find((p) => p.id === changed.id)!;
        await tx.save("orgPosition", touch(stored, ctx, changed));
      }
      await tx.delete("orgPosition", current.id, current.version);
      await this.audit.record(tx, ctx, {
        projectId: position.projectId,
        entityType: "orgPosition",
        entityId: position.id,
        action: "delete",
        details: {
          organizationId: position.organizationId,
          title: position.title,
          createdAt: position.createdAt,
        },
      });
    });
    this.emit(position.projectId, "orgPosition", position.id, "delete");
  }

  /** Give the siblings in `order` the places 1, 2, 3… (only those that change are saved). */
  private async saveOrder(
    tx: StorageAdapter,
    ctx: ServiceContext,
    positions: OrgPosition[],
    order: string[],
  ): Promise<void> {
    for (const [i, id] of order.entries()) {
      const p = positions.find((x) => x.id === id);
      if (!p || p.sortOrder === i + 1) continue;
      const stored = await tx.get("orgPosition", id);
      if (stored) await tx.save("orgPosition", touch(stored, ctx, { sortOrder: i + 1 }));
    }
  }

  /** A position is held by a member of the project; one already holding it may stay. */
  private async assertHolder(
    projectId: string,
    userId: string | null,
    previous: string | null,
  ): Promise<void> {
    if (userId !== null)
      await assertMembers(this.storage, projectId, [userId], previous ? [previous] : []);
  }

  private async assertDepartment(projectId: string, departmentId: string | null): Promise<void> {
    if (departmentId === null) return;
    const department = await this.storage.get("department", departmentId);
    if (department?.projectId !== projectId)
      throw new ValidationError("The department belongs to another project");
  }

  // --- departments -----------------------------------------------------------

  async departments(ctx: ServiceContext, projectId: string): Promise<Department[]> {
    await this.access.require(ctx, projectId, null, "project.read");
    return (await this.storage.query("department", { projectId })).sort(byName);
  }

  async createDepartment(
    ctx: ServiceContext,
    projectId: string,
    raw: CreateDepartmentInput,
  ): Promise<Department> {
    const input = createDepartmentInput.parse(raw);
    await mustGet(this.storage, "project", projectId);
    await this.access.requireProjectEditor(ctx, projectId);
    const department: Department = { ...newMeta(ctx), projectId, ...input };
    const saved = await this.storage.transaction(async (tx) => {
      assertUniqueName(await tx.query("department", { projectId }), department);
      const d = await tx.save("department", department);
      await this.audit.record(tx, ctx, {
        projectId,
        entityType: "department",
        entityId: d.id,
        action: "create",
        details: { name: d.name, color: d.color, style: d.style },
      });
      return d;
    });
    this.emit(projectId, "department", saved.id, "create");
    return saved;
  }

  async updateDepartment(
    ctx: ServiceContext,
    departmentId: string,
    raw: UpdateDepartmentInput,
  ): Promise<Department> {
    const input = updateDepartmentInput.parse(raw);
    const existing = await mustGet(this.storage, "department", departmentId);
    await this.access.requireProjectEditor(ctx, existing.projectId);
    const saved = await this.storage.transaction(async (tx) => {
      const current = await mustGet(tx, "department", departmentId);
      if (current.version !== input.version)
        throw new ConflictError("Department was changed by someone else");
      const next = {
        ...current,
        ...(input.name !== undefined && { name: input.name }),
        ...(input.color !== undefined && { color: input.color }),
        ...(input.style !== undefined && { style: input.style }),
      };
      assertUniqueName(await tx.query("department", { projectId: current.projectId }), next);
      const d = await tx.save("department", touch(current, ctx, next));
      await this.audit.record(tx, ctx, {
        projectId: d.projectId,
        entityType: "department",
        entityId: d.id,
        action: "update",
        details: { name: d.name, color: d.color, style: d.style },
      });
      return d;
    });
    this.emit(saved.projectId, "department", saved.id, "update");
    return saved;
  }

  /** Delete a department; its positions keep their place, without a department. */
  async deleteDepartment(ctx: ServiceContext, departmentId: string): Promise<void> {
    const department = await mustGet(this.storage, "department", departmentId);
    const { projectId } = department;
    await this.access.requireProjectEditor(ctx, projectId);
    await this.storage.transaction(async (tx) => {
      let cleared = 0;
      for (const p of await tx.query("orgPosition", { projectId }))
        if (p.departmentId === departmentId) {
          await tx.save("orgPosition", touch(p, ctx, { departmentId: null }));
          cleared++;
        }
      await tx.delete("department", department.id, department.version);
      await this.audit.record(tx, ctx, {
        projectId,
        entityType: "department",
        entityId: department.id,
        action: "delete",
        details: { name: department.name, positions: cleared },
      });
    });
    this.emit(projectId, "department", department.id, "delete");
  }

  private emit(projectId: string, entityType: string, entityId: string, action: string) {
    this.events.emit({ projectId, entityType, entityId, action, planIds: [] });
  }
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

/** Department names are unique in a project, ignoring case. */
function assertUniqueName(departments: Department[], department: Department): void {
  const name = department.name.toLowerCase();
  if (departments.some((d) => d.id !== department.id && d.name.toLowerCase() === name))
    throw new ValidationError(`There is already a department '${department.name}'`);
}

/** The names given (trimmed); empty ones are left out, so those levels have the default name. */
function lineLabelsOf(labels: OrgLineLabels): OrgLineLabels {
  const out: OrgLineLabels = {};
  for (const level of REPORTING_LEVELS) {
    const text = labels[`${level}`]?.trim();
    if (text) out[`${level}`] = text;
  }
  return out;
}
