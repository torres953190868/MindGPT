import { describe, expect, it } from "vitest";
import { getNodePath, getVisibleNodeIds } from "@/lib/graph";
import {
  SAMPLE_NODE_IDS,
  SAMPLE_PROJECT_ID,
  createSampleProject,
} from "@/lib/sample-project";

const NODE_LAYOUT_WIDTH = 316;
const NODE_LAYOUT_HEIGHT = 240;

describe("createSampleProject", () => {
  it.each(["zh", "en"] as const)(
    "builds a valid, collision-free 7-node sample tree (%s)",
    (language) => {
      const project = createSampleProject(language);
      const nodes = Object.values(project.nodes);

      expect(project.id).toBe(SAMPLE_PROJECT_ID);
      expect(project.title.trim().length).toBeGreaterThan(0);
      expect(nodes).toHaveLength(7);

      // Valid root node
      const root = project.nodes[project.rootNodeId];
      expect(root).toBeDefined();
      expect(root.parentId).toBeNull();
      expect(root.branchType).toBe("root");

      // Expected branch type distribution: 1 root, 3 continue, 3 branch
      expect(nodes.filter((node) => node.branchType === "root")).toHaveLength(1);
      expect(nodes.filter((node) => node.branchType === "continue")).toHaveLength(3);
      expect(nodes.filter((node) => node.branchType === "branch")).toHaveLength(3);

      // All parent/child links are bidirectional, valid, and reachable from root
      for (const node of nodes) {
        expect(node.projectId).toBe(SAMPLE_PROJECT_ID);
        expect(node.title.trim().length).toBeGreaterThan(0);
        expect(node.summary.trim().length).toBeGreaterThan(0);
        expect(node.messages.length).toBeGreaterThanOrEqual(2);
        expect(node.collapsed).toBe(false);

        const uniqueChildren = new Set(node.children);
        expect(uniqueChildren.size).toBe(node.children.length);

        for (const childId of node.children) {
          const child = project.nodes[childId];
          expect(child).toBeDefined();
          expect(child.parentId).toBe(node.id);
        }

        if (node.parentId !== null) {
          const parent = project.nodes[node.parentId];
          expect(parent).toBeDefined();
          expect(parent.children).toContain(node.id);
        }

        const path = getNodePath(project, node.id);
        expect(path[0]?.id).toBe(project.rootNodeId);
        expect(path[path.length - 1]?.id).toBe(node.id);
      }

      // All nodes are visible by default
      expect(getVisibleNodeIds(project).size).toBe(nodes.length);

      // No bounding-box collisions between any pair of nodes
      for (let i = 0; i < nodes.length; i += 1) {
        for (let j = i + 1; j < nodes.length; j += 1) {
          const a = nodes[i].position;
          const b = nodes[j].position;
          const horizontalOverlap =
            a.x < b.x + NODE_LAYOUT_WIDTH && a.x + NODE_LAYOUT_WIDTH > b.x;
          const verticalOverlap =
            a.y < b.y + NODE_LAYOUT_HEIGHT && a.y + NODE_LAYOUT_HEIGHT > b.y;
          expect(horizontalOverlap && verticalOverlap).toBe(false);
        }
      }

      // Curated notes with node source paths
      expect(project.notes.trim().length).toBeGreaterThan(100);
      expect(project.notes).toContain("→");

      // At least one multi-turn node (so the turn-count badge displays)
      const multiTurnNodes = nodes.filter(
        (node) => node.messages.filter((message) => message.role === "user").length >= 2,
      );
      expect(multiTurnNodes.length).toBeGreaterThanOrEqual(1);
      expect(
        project.nodes[SAMPLE_NODE_IDS.sqrtDk].messages.filter(
          (message) => message.role === "user",
        ).length,
      ).toBe(2);
    },
  );

  it("returns fresh independent instances on every call", () => {
    const first = createSampleProject("en");
    const second = createSampleProject("en");

    first.nodes[SAMPLE_NODE_IDS.root].collapsed = true;
    first.nodes[SAMPLE_NODE_IDS.root].position.x = 999;
    first.nodes[SAMPLE_NODE_IDS.root].children.push("extra");

    expect(second.nodes[SAMPLE_NODE_IDS.root].collapsed).toBe(false);
    expect(second.nodes[SAMPLE_NODE_IDS.root].position.x).not.toBe(999);
    expect(second.nodes[SAMPLE_NODE_IDS.root].children).not.toContain("extra");
  });
});
