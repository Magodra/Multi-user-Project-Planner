/** StorageAdapter contract, run against every backend (CLAUDE.md §12). */
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import type {
  AuditLogEntry,
  Baseline,
  OAuthClient,
  Party,
  Task,
  Timeline,
  WBSProject,
  WBSElement,
  ActivityNetwork,
  ActivityNetworkLink,
  WBSDependency,
  WBSPlacement,
} from "@planning/shared";
import { ConflictError, ValidationError } from "../domain/errors.js";
import type { StorageAdapter } from "./StorageAdapter.js";
import { allBackends } from "../testing/backends.js";

const NOW = "2026-01-05T00:00:00.000Z";
const meta = () => ({
  id: randomUUID(),
  version: 0,
  createdAt: NOW,
  createdBy: "u",
  updatedAt: NOW,
  updatedBy: "u",
});

function task(projectId: string, planId: string, extra: Partial<Task> = {}): Task {
  return {
    ...meta(),
    projectId,
    planId,
    parentId: null,
    taskNumber: 1,
    name: "Task",
    notes: "",
    sortOrder: 0,
    ownership: "INTERNAL",
    agreementState: "NONE",
    start: NOW,
    end: "2026-01-06T00:00:00.000Z",
    duration: 1,
    granularity: "days",
    ...extra,
  };
}

describe.each(allBackends)("StorageAdapter contract: $name", (backend) => {
  let storage: StorageAdapter;
  let cleanup: () => Promise<void>;
  let projectId: string;

  beforeEach(async () => {
    ({ storage, cleanup } = await backend.create());
    projectId = randomUUID();
  });
  afterEach(async () => cleanup());
  afterAll(async () => backend.teardown());

  it("creates with version 1 and reads back", async () => {
    const t = task(projectId, "p1");
    const saved = await storage.save("task", t);
    expect(saved.version).toBe(1);
    expect(await storage.get("task", t.id)).toEqual(saved);
  });

  it("returns null for unknown ids", async () => {
    expect(await storage.get("task", randomUUID())).toBeNull();
  });

  it("increments version on update and rejects stale versions", async () => {
    const saved = await storage.save("task", task(projectId, "p1"));
    const updated = await storage.save("task", { ...saved, name: "Renamed" });
    expect(updated.version).toBe(2);
    await expect(storage.save("task", { ...saved, name: "Stale" })).rejects.toBeInstanceOf(
      ConflictError,
    );
    expect((await storage.get("task", saved.id))?.name).toBe("Renamed");
  });

  it("rejects creating an entity twice", async () => {
    const t = task(projectId, "p1");
    await storage.save("task", t);
    await expect(storage.save("task", t)).rejects.toBeInstanceOf(ConflictError);
  });

  it("queries by equality, including null, in id order", async () => {
    const parent = await storage.save("task", task(projectId, "p1"));
    await storage.save("task", task(projectId, "p1", { parentId: parent.id }));
    await storage.save("task", task(projectId, "p2"));
    expect(await storage.query("task", { projectId, planId: "p1" })).toHaveLength(2);
    const roots = await storage.query("task", { projectId, parentId: null });
    expect(roots).toHaveLength(2);
    const ids = roots.map((r) => r.id);
    expect(ids).toEqual([...ids].sort());
  });

  it("finds tasks by their work package, also after linking and unlinking", async () => {
    const wbsWorkPackageId = randomUUID();
    const find = async () => (await storage.query("task", { wbsWorkPackageId })).map((t) => t.id);
    const linked = await storage.save("task", task(projectId, "p1", { wbsWorkPackageId }));
    let other = await storage.save("task", task(projectId, "p2"));
    expect(await find()).toEqual([linked.id]);
    other = await storage.save("task", { ...other, wbsWorkPackageId });
    expect(await find()).toEqual([linked.id, other.id].sort());
    await storage.save("task", { ...linked, wbsWorkPackageId: null });
    const { wbsWorkPackageId: _, ...unlinked } = other;
    await storage.save("task", unlinked);
    expect(await find()).toEqual([]);
  });

  it("rejects filters on non-queryable fields", async () => {
    await expect(storage.query("task", { name: "x" })).rejects.toBeInstanceOf(ValidationError);
  });

  it("deletes with optimistic locking", async () => {
    const saved = await storage.save("task", task(projectId, "p1"));
    await expect(storage.delete("task", saved.id, 99)).rejects.toBeInstanceOf(ConflictError);
    await storage.delete("task", saved.id, saved.version);
    expect(await storage.get("task", saved.id)).toBeNull();
  });

  it("stores child collections (baseline items, timeline entries) in order", async () => {
    const baseline: Baseline = {
      ...meta(),
      projectId,
      planId: "p1",
      name: "B1",
      kind: "SNAPSHOT",
      track: null,
      definitionId: null,
      parentBaselineId: null,
      locked: true,
      lockedAt: NOW,
      items: [
        {
          itemId: "b",
          name: "B",
          parentId: null,
          start: NOW,
          end: NOW,
          duration: 0,
          granularity: "days",
          isReference: false,
        },
        {
          itemId: "a",
          name: "A",
          parentId: "b",
          start: NOW,
          end: "2026-01-07T00:00:00.000Z",
          duration: 2.5,
          granularity: "hours",
          isReference: true,
        },
      ],
    };
    const saved = await storage.save("baseline", baseline);
    expect(await storage.get("baseline", baseline.id)).toEqual(saved);
    const timeline: Timeline = {
      ...meta(),
      projectId,
      name: "T",
      start: NOW,
      end: NOW,
      scale: "weeks",
      rows: [{ id: "r1", name: "Row" }],
      entries: [{ id: "e1", rowId: "r1", itemId: "i1", planId: "p1", placement: "on", line: 0 }],
    };
    await storage.save("timeline", timeline);
    const callout = {
      id: "e2",
      rowId: "r1",
      itemId: "i2",
      planId: "p1",
      placement: "below" as const,
      line: 0,
      calloutX: -30,
      calloutY: 42,
    };
    const withCallout = await storage.save("timeline", {
      ...timeline,
      version: 1,
      entries: [callout],
    });
    expect((await storage.get("timeline", timeline.id))?.entries).toEqual([callout]);
    const updated = await storage.save("timeline", { ...withCallout, entries: [] });
    expect((await storage.get("timeline", timeline.id))?.entries).toEqual([]);
    expect(updated.version).toBe(3);
  });

  it("handles global entities", async () => {
    const party: Party = { ...meta(), name: `Party ${randomUUID()}`, description: "" };
    await storage.save("party", party);
    expect((await storage.query("party")).some((p) => p.id === party.id)).toBe(true);
    const client: OAuthClient = {
      ...meta(),
      registration: { client_name: "ChatGPT", redirect_uris: ["https://example.com/cb"] },
    };
    await storage.save("oauthClient", client);
    expect((await storage.get("oauthClient", client.id))?.registration).toEqual(
      client.registration,
    );
  });

  it("keeps the audit log append-only", async () => {
    const entry: AuditLogEntry = {
      ...meta(),
      projectId,
      entityType: "task",
      entityId: "t1",
      action: "create",
      origin: "UI",
      details: { a: 1 },
    };
    const saved = await storage.save("auditLog", entry);
    expect(await storage.query("auditLog", { projectId })).toEqual([saved]);
    await expect(storage.save("auditLog", saved)).rejects.toBeInstanceOf(ConflictError);
    await expect(storage.delete("auditLog", saved.id, saved.version)).rejects.toBeInstanceOf(
      ConflictError,
    );
  });

  it("commits transactions atomically", async () => {
    const a = task(projectId, "p1");
    const b = task(projectId, "p1");
    await storage.transaction(async (tx) => {
      await tx.save("task", a);
      expect(await tx.get("task", a.id)).not.toBeNull();
      await tx.save("task", b);
    });
    expect(await storage.query("task", { projectId })).toHaveLength(2);
  });

  it("rolls back transactions on error", async () => {
    const existing = await storage.save("task", task(projectId, "p1"));
    const fresh = task(projectId, "p1");
    await expect(
      storage.transaction(async (tx) => {
        await tx.save("task", fresh);
        await tx.save("task", { ...existing, name: "changed" });
        await tx.save("task", { ...existing, name: "conflict" }); // stale version
      }),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(await storage.get("task", fresh.id)).toBeNull();
    expect((await storage.get("task", existing.id))?.name).toBe("Task");
  });

  it("serialises concurrent writers with optimistic locking", async () => {
    const saved = await storage.save("task", task(projectId, "p1"));
    const results = await Promise.allSettled([
      storage.save("task", { ...saved, name: "one" }),
      storage.save("task", { ...saved, name: "two" }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
  });

  describe("WBS entities", () => {
    it("creates and retrieves WBS Projects", async () => {
      const wbsProject: WBSProject = {
        ...meta(),
        projectId,
        name: "Main WBS",
        description: "Main work breakdown structure",
        projectNumber: 1,
        sortOrder: 0,
        isMaster: true,
      };
      const saved = await storage.save("wbsProject", wbsProject);
      expect(saved.version).toBe(1);
      const retrieved = await storage.get("wbsProject", wbsProject.id);
      expect(retrieved).not.toBeNull();
      expect(retrieved).toEqual(saved);
    });

    it("queries WBS Projects by projectId", async () => {
      const wbsProject1: WBSProject = {
        ...meta(),
        projectId,
        name: "WBS 1",
        description: "",
        projectNumber: 1,
        sortOrder: 0,
        isMaster: true,
      };
      const wbsProject2: WBSProject = {
        ...meta(),
        projectId: randomUUID(),
        name: "WBS 2",
        description: "",
        projectNumber: 1,
        sortOrder: 0,
        isMaster: true,
      };
      await storage.save("wbsProject", wbsProject1);
      await storage.save("wbsProject", wbsProject2);
      const result = await storage.query("wbsProject", { projectId });
      expect(result).toHaveLength(1);
      expect(result[0]!.id).toBe(wbsProject1.id);
    });

    it("creates and retrieves WBS Elements", async () => {
      const wbsProject: WBSProject = {
        ...meta(),
        projectId,
        name: "Main WBS",
        description: "",
        projectNumber: 1,
        sortOrder: 0,
        isMaster: true,
      };
      const saved1 = await storage.save("wbsProject", wbsProject);

      const element: WBSElement = {
        ...meta(),
        projectId, // FileAdapter needs this for path resolution
        wbsProjectId: saved1.id,
        parentId: null,
        code: "1",
        title: "Phase 1",
        description: "First phase",
        wbsIndex: 1,
        calculatedWBSCode: "1",
        isWorkPackage: true,
        sortOrder: 0,
      };
      const saved = await storage.save("wbsElement", element);
      expect(saved.version).toBe(1);
      const retrieved = await storage.get("wbsElement", element.id);
      expect(retrieved).not.toBeNull();
      expect(retrieved).toEqual(saved);
    });

    it("queries WBS Elements by wbsProjectId", async () => {
      const wbsProject: WBSProject = {
        ...meta(),
        projectId,
        name: "Main WBS",
        description: "",
        projectNumber: 1,
        sortOrder: 0,
        isMaster: true,
      };
      const saved1 = await storage.save("wbsProject", wbsProject);

      const elem1: WBSElement = {
        ...meta(),
        projectId, // FileAdapter needs this for path resolution
        wbsProjectId: saved1.id,
        parentId: null,
        code: "1",
        title: "Phase 1",
        description: "",
        wbsIndex: 1,
        calculatedWBSCode: "1",
        isWorkPackage: true,
        sortOrder: 0,
      };
      const elem2: WBSElement = {
        ...meta(),
        projectId: randomUUID(), // Different project
        wbsProjectId: randomUUID(),
        parentId: null,
        code: "1",
        title: "Phase 1",
        description: "",
        wbsIndex: 1,
        calculatedWBSCode: "1",
        isWorkPackage: true,
        sortOrder: 0,
      };
      await storage.save("wbsElement", elem1);
      await storage.save("wbsElement", elem2);
      const result = await storage.query("wbsElement", { wbsProjectId: saved1.id });
      expect(result).toHaveLength(1);
      expect(result[0]!.id).toBe(elem1.id);
    });

    it("creates and retrieves Activity Networks", async () => {
      const network: ActivityNetwork = {
        ...meta(),
        projectId,
        wbsProjectId: randomUUID(),
        name: "Main Network",
        description: "Main activity network",
        viewState: { zoom: 1, panX: 0, panY: 0 },
      };
      const saved = await storage.save("activityNetwork", network);
      expect(saved.version).toBe(1);
      const retrieved = await storage.get("activityNetwork", network.id);
      expect(retrieved).not.toBeNull();
      expect(retrieved).toEqual(saved);
    });

    it("queries Activity Networks by projectId", async () => {
      const otherProjectId = randomUUID();
      const network1: ActivityNetwork = {
        ...meta(),
        projectId,
        wbsProjectId: randomUUID(),
        name: "Network 1",
        description: "",
        viewState: undefined,
      };
      const network2: ActivityNetwork = {
        ...meta(),
        projectId: otherProjectId,
        wbsProjectId: randomUUID(),
        name: "Network 2",
        description: "",
        viewState: undefined,
      };
      await storage.save("activityNetwork", network1);
      await storage.save("activityNetwork", network2);
      const result = await storage.query("activityNetwork", { projectId });
      expect(result).toHaveLength(1);
      expect(result[0]!.id).toBe(network1.id);
    });

    it("creates and retrieves Activity Network Links", async () => {
      const link: ActivityNetworkLink = {
        ...meta(),
        projectId, // FileAdapter needs this for path resolution
        activityNetworkId: randomUUID(),
        fromWorkPackageId: randomUUID(),
        toWorkPackageId: randomUUID(),
        linkType: "FS",
        lagValue: 0,
        lagUnit: "d",
      };
      const saved = await storage.save("activityNetworkLink", link);
      expect(saved.version).toBe(1);
      const retrieved = await storage.get("activityNetworkLink", link.id);
      expect(retrieved).not.toBeNull();
      expect(retrieved).toEqual(saved);
    });

    it("queries Activity Network Links by activityNetworkId", async () => {
      const networkId = randomUUID();
      const otherId = randomUUID();
      const link1: ActivityNetworkLink = {
        ...meta(),
        projectId, // FileAdapter needs this for path resolution
        activityNetworkId: networkId,
        fromWorkPackageId: randomUUID(),
        toWorkPackageId: randomUUID(),
        linkType: "FS",
        lagValue: 0,
        lagUnit: "d",
      };
      const link2: ActivityNetworkLink = {
        ...meta(),
        projectId: randomUUID(), // Different project
        activityNetworkId: otherId,
        fromWorkPackageId: randomUUID(),
        toWorkPackageId: randomUUID(),
        linkType: "SS",
        lagValue: 1,
        lagUnit: "h",
      };
      await storage.save("activityNetworkLink", link1);
      await storage.save("activityNetworkLink", link2);
      const result = await storage.query("activityNetworkLink", { activityNetworkId: networkId });
      expect(result).toHaveLength(1);
      expect(result[0]!.id).toBe(link1.id);
    });

    it("stores WBS placements and queries them by WBS, element and parent", async () => {
      const [wbsA, wbsB, element, parent] = [
        randomUUID(),
        randomUUID(),
        randomUUID(),
        randomUUID(),
      ];
      const placement = (wbsProjectId: string, parentId: string | null) =>
        ({
          ...meta(),
          projectId,
          wbsProjectId,
          elementId: element,
          parentId,
          sortOrder: 2,
        }) satisfies WBSPlacement;
      const inA = await storage.save("wbsPlacement", placement(wbsA, parent));
      const inB = await storage.save("wbsPlacement", placement(wbsB, null));
      expect(await storage.get("wbsPlacement", inA.id)).toEqual(inA);
      const ids = (list: { id: string }[]) => list.map((p) => p.id).sort();
      expect(ids(await storage.query("wbsPlacement", { elementId: element }))).toEqual(
        ids([inA, inB]),
      );
      expect(ids(await storage.query("wbsPlacement", { wbsProjectId: wbsB }))).toEqual([inB.id]);
      expect(ids(await storage.query("wbsPlacement", { parentId: parent }))).toEqual([inA.id]);
      expect(
        ids(await storage.query("wbsPlacement", { elementId: element, parentId: null })),
      ).toEqual([inB.id]);
    });

    it("stores WBS dependencies and queries them by WBS and by element", async () => {
      const wbsProjectId = randomUUID();
      const [a, b, c] = [randomUUID(), randomUUID(), randomUUID()];
      const dep = (fromElementId: string, toElementId: string, wbs = wbsProjectId) =>
        ({
          ...meta(),
          projectId,
          wbsProjectId: wbs,
          fromElementId,
          toElementId,
          linkType: "FS",
        }) satisfies WBSDependency;
      const ab = await storage.save("wbsDependency", { ...dep(a, b), lagValue: -2, lagUnit: "w" });
      const bc = await storage.save("wbsDependency", dep(b, c));
      await storage.save("wbsDependency", dep(randomUUID(), randomUUID(), randomUUID()));
      expect(await storage.get("wbsDependency", ab.id)).toEqual(ab);
      const ids = (list: { id: string }[]) => list.map((d) => d.id).sort();
      expect(ids(await storage.query("wbsDependency", { wbsProjectId }))).toEqual(ids([ab, bc]));
      expect(ids(await storage.query("wbsDependency", { toElementId: b }))).toEqual([ab.id]);
      expect(ids(await storage.query("wbsDependency", { fromElementId: b }))).toEqual([bc.id]);
    });
  });
});
