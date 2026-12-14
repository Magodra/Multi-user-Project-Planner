import { describe, expect, it } from "vitest";
import type { Department, OrgPosition, PublicUser } from "@planning/shared";
import {
  arrangementOf,
  lineId,
  orgGraphData,
  parseLineId,
  placeOf,
  possibleLineManagers,
  possibleManagers,
  hasRoute,
  withRoute,
} from "./orgGraph";

let n = 0;
const position = (id: string, more: Partial<OrgPosition> = {}): OrgPosition => ({
  id,
  version: 1,
  createdAt: `2026-01-01T00:00:0${n++ % 10}Z`,
  createdBy: "u",
  updatedAt: "2026-01-01T00:00:00Z",
  updatedBy: "u",
  projectId: "p",
  organizationId: "o",
  parentId: null,
  sortOrder: 1,
  title: id.toUpperCase(),
  departmentId: null,
  userId: null,
  assistant: false,
  reportsTo: [],
  ...more,
});

const users = [
  { id: "u1", displayName: "Priya Nair", picture: "data:image/jpeg;base64,AAAA" },
  { id: "u2", displayName: "Ola Nordmann", picture: null },
] as PublicUser[];
const departments = [
  { id: "d1", name: "Engineering", color: "#15803d", style: "filled" },
] as Department[];

describe("orgGraphData", () => {
  const pm = position("pm", { userId: "u1" });
  const assistant = position("as", { parentId: "pm", assistant: true });
  const lead = position("lead", { parentId: "pm", userId: "u2", departmentId: "d1" });
  const dev = position("dev", {
    parentId: "lead",
    reportsTo: [{ managerId: "as", level: 3 }],
  });
  const data = orgGraphData([pm, assistant, lead, dev], departments, users);

  it("draws positions under their manager, assistants beside, in the org layout", () => {
    expect(data.view).toMatchObject({ layout: "org", template: "position", reparent: true });
    const [top, beside, under] = data.nodes;
    expect(top).toMatchObject({ id: "pm", text: "PM", name: "Priya Nair", vacant: false });
    expect(top).toMatchObject({ picture: users[0]!.picture, initials: "" });
    expect(top!.parent).toBeUndefined();
    expect(beside).toMatchObject({ parent: "pm", assistant: true, name: "Vacant", initials: "–" });
    // Without a picture, the initials; the department's name and colours.
    expect(under).toMatchObject({ initials: "ON", department: "Engineering" });
    expect((under!.style as unknown[])[1]).toMatchObject({ fill: "#15803d", color: "#ffffff" });
  });

  it("draws 2nd and 3rd reporting lines on their own layers", () => {
    expect(data.edges).toEqual([
      expect.objectContaining({ id: "dev|3|as", from: "dev", to: "as", layer: "reporting3" }),
    ]);
    expect(Object.keys(data.link_layers ?? {})).toEqual(["reporting2", "reporting3"]);
    expect(parseLineId(lineId("a", "b", 2))).toEqual({ positionId: "a", managerId: "b", level: 2 });
    expect(parseLineId("nonsense")).toBeNull();
  });

  it("ends reporting lines at their stored anchors, editable with handles", () => {
    const anchored = position("qa", {
      reportsTo: [
        {
          managerId: "pm",
          level: 2,
          fromAnchor: { x: 1, y: 0 },
          toAnchor: { x: 0, y: 1 },
          bends: [{ x: 120, y: -40 }],
        },
      ],
    });
    const d = orgGraphData([pm, anchored], departments, users);
    expect(d.edges![0]).toMatchObject({
      source_anchor: { x: 1, y: 0 },
      target_anchor: { x: 0, y: 1 },
      bends: [{ x: 120, y: -40 }],
    });
    expect(d.view).toMatchObject({ edge_handles: true });
    expect(orgGraphData([pm], departments, users, true, false).view).toMatchObject({
      edge_handles: false,
    });
  });

  it("stores the route the graph reports, rounded, and forgets reset parts", () => {
    const line = {
      managerId: "pm",
      level: 2 as const,
      toAnchor: { x: 0, y: 1 },
      bends: [{ x: 1, y: 2 }],
    };
    expect(
      withRoute(line, {
        source_anchor: { x: 0.123456, y: -1 },
        bends: [
          { x: 10.04, y: -3.06 },
          { x: 10.04, y: 50 },
        ],
      }),
    ).toEqual({
      managerId: "pm",
      level: 2,
      fromAnchor: { x: 0.123, y: -1 },
      bends: [
        { x: 10, y: -3.1 },
        { x: 10, y: 50 },
      ],
    });
    // With bends, where the boxes stood.
    expect(withRoute(line, { bends: [{ x: 1, y: 2 }] }, { x: 300.04, y: -180 })).toMatchObject({
      bends: [{ x: 1, y: 2 }],
      span: { x: 300, y: -180 },
    });
    expect(withRoute(line, {}, { x: 1, y: 1 })).not.toHaveProperty("span");
    // No bends left: routed automatically again.
    expect(withRoute(line, { bends: [] })).toEqual({ managerId: "pm", level: 2 });
    expect(withRoute(line, null)).toEqual({ managerId: "pm", level: 2 });
    expect(hasRoute(line)).toBe(true);
    expect(hasRoute({ managerId: "pm", level: 2, bends: [] })).toBe(false);
  });

  it("draws each level with the organization's connector, curved by default", () => {
    const routing = (d: typeof data) =>
      Object.values(d.link_layers ?? {}).map((l) => (l.style as { routing: string }).routing);
    expect(routing(data)).toEqual(["curved", "curved"]);
    const square = orgGraphData([pm, dev], departments, users, true, true, {
      connectors: { "3": "orthogonal" },
    });
    expect(routing(square)).toEqual(["curved", "orthogonal"]);
    // Named as the organization names them.
    const named = orgGraphData([pm, assistant, lead, dev], departments, users, true, true, {
      lineLabels: { "3": "Advisory" },
    });
    expect(Object.values(named.link_layers ?? {}).map((l) => l.text)).toEqual([
      "2nd reporting",
      "Advisory",
    ]);
    expect(named.edges?.[0]?.tooltip).toMatch(/^Advisory: /);
  });

  it("knows whom a position may report to", () => {
    const all = [pm, assistant, lead, dev];
    // Not itself, its subordinates or an assistant.
    expect(possibleManagers(all, lead).map((p) => p.id)).toEqual(["pm"]);
    // 2nd and 3rd lines: not its primary manager either, but an assistant may be one.
    expect(possibleLineManagers(all, dev).map((p) => p.id)).toEqual(["pm", "as"]);
    expect(placeOf(all, lead)).toBe(2);
  });
});

describe("arrangementOf", () => {
  it("places subordinates in a row (tree) or a column (list), or leaves it to the layout", () => {
    const pm = position("pm", { layout: "list" });
    const lead = position("lead", { parentId: "pm", layout: "tree" });
    const qa = position("qa", { parentId: "pm" });
    const dev = position("dev", { parentId: "lead" });
    const all = [pm, lead, qa, dev];
    expect(arrangementOf(all, pm)).toBe("column");
    expect(arrangementOf(all, lead)).toBe("row");
    expect(arrangementOf(all, qa)).toBeUndefined();
    const nodes = orgGraphData(all, [], users).nodes!;
    expect(nodes.find((x) => x.id === "pm")?.arrange).toBe("column");
    expect(nodes.find((x) => x.id === "qa")?.arrange).toBeUndefined();
  });
});
