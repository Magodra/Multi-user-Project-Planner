/** The organization figure's arrangement: trees, lists and the automatic layout. */
import { describe, expect, it } from "vitest";
import type { OrgLayout } from "@planning/shared";
import { type OrgFigurePosition, connectorPoints, orgDrawing } from "./orgFigure.js";

const position = (id: string, parentId: string | null, layout?: OrgLayout): OrgFigurePosition => ({
  id,
  parentId,
  assistant: false,
  title: id,
  name: null,
  initials: "–",
  picture: null,
  department: null,
  reportsTo: [],
  ...(layout && { layout }),
});

/** The top left corner of each position's box, found by its bold title. */
function boxes(positions: OrgFigurePosition[]): Map<string, { x: number; y: number }> {
  const drawing = orgDrawing("Team", positions, 800);
  const result = new Map<string, { x: number; y: number }>();
  for (const s of drawing.shapes)
    if (s.type === "text" && s.bold && positions.some((p) => p.id === s.text))
      result.set(s.text, { x: s.x, y: s.y });
  return result;
}

describe("orgDrawing", () => {
  const team = (layout?: OrgLayout) => [
    position("PM", null, layout),
    position("A", "PM"),
    position("A1", "A"),
    position("B", "PM"),
  ];

  it("puts subordinates with subordinates in a row by default", () => {
    const at = boxes(team());
    expect(at.get("A")!.y).toBe(at.get("B")!.y);
    expect(at.get("A")!.x).toBeLessThan(at.get("B")!.x);
  });

  it("stacks whole subtrees in a list, indented from the line down", () => {
    const at = boxes(team("list"));
    expect(at.get("A")!.x).toBe(at.get("B")!.x);
    expect(at.get("A")!.x).toBeGreaterThan(at.get("PM")!.x);
    // A's subtree comes before B.
    expect(at.get("A")!.y).toBeLessThan(at.get("A1")!.y);
    expect(at.get("A1")!.y).toBeLessThan(at.get("B")!.y);
  });

  it("puts leaves in a row when the position asks for a tree", () => {
    const leaves = (layout?: OrgLayout) => [
      position("PM", null, layout),
      position("A", "PM"),
      position("B", "PM"),
    ];
    const column = boxes(leaves());
    expect(column.get("A")!.x).toBe(column.get("B")!.x);
    const row = boxes(leaves("tree"));
    expect(row.get("A")!.y).toBe(row.get("B")!.y);
  });
});

describe("connectorPoints", () => {
  const top = { x: 0, y: 0 };
  const below = { x: 300, y: 200 };

  it("draws a straight line between the box edges", () => {
    expect(connectorPoints(below, top, "straight")).toHaveLength(2);
  });

  it("draws right angles from the facing sides through the middle", () => {
    const points = connectorPoints(below, top, "orthogonal");
    expect(points).toHaveLength(4);
    const [a, m1, m2, b] = points;
    expect(a![0]).toBe(m1![0]);
    expect(m1![1]).toBe(m2![1]);
    expect(m2![0]).toBe(b![0]);
    expect(a![1]).toBeGreaterThan(b![1]); // from the top of the lower box to the bottom of the upper
  });

  it("draws a curve with the same ends as the right angles", () => {
    const curve = connectorPoints(below, top, "curved");
    const square = connectorPoints(below, top, "orthogonal");
    expect(curve.length).toBeGreaterThan(4);
    expect(curve[0]).toEqual(square[0]);
    expect(curve.at(-1)![0]).toBeCloseTo(square.at(-1)![0]);
    expect(curve.at(-1)![1]).toBeCloseTo(square.at(-1)![1]);
  });

  it("ends at stored anchors, leaving along the side they are on", () => {
    // The lower box's right side to the upper box's left side.
    const square = connectorPoints(below, top, "orthogonal", { x: 1, y: 0 }, { x: -1, y: 0 });
    expect(square[0]).toEqual([300 + 150, 200 + 22]);
    expect(square.at(-1)).toEqual([0, 22]);
    expect(square).toHaveLength(4);
    // A corner anchor is on the box's outline; straight lines go there directly.
    expect(connectorPoints(below, top, "straight", { x: -1, y: -1 })[0]).toEqual([300, 200]);
    // One side vertical, the other horizontal: one bend.
    expect(connectorPoints(below, top, "orthogonal", undefined, { x: 1, y: 0 })).toHaveLength(3);
  });

  it("uses the organization's connector per level in the figure", () => {
    const positions = [
      position("PM", null),
      position("A", "PM"),
      { ...position("B", "PM"), reportsTo: [{ managerId: "A", level: 2 as const }] },
    ];
    const lineOf = (connectors: Parameters<typeof orgDrawing>[3]) =>
      orgDrawing("Team", positions, 800, connectors).shapes.find(
        (s) => s.type === "line" && s.dashed,
      );
    expect(lineOf({ "2": "orthogonal" })).toMatchObject({ points: { length: 4 } });
    expect(lineOf({ "2": "straight" })).toMatchObject({ points: { length: 2 } });
    expect((lineOf({}) as { points: unknown[] }).points.length).toBeGreaterThan(4);
  });
});
