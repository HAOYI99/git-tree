import { describe, expect, it } from "vite-plus/test";
import type { GraphNode } from "@template/shared/graph";
import { createDemoGraph } from "./demo";
import { ancestry, filterGraph, layoutGraph } from "./layout";

describe("branch layouts", () => {
  it("positions a primary branch tree while preserving every additional merge connection", () => {
    const graph = createDemoGraph();
    const radial = layoutGraph(graph, "radial");
    const horizontal = layoutGraph(graph, "horizontal");
    expect(radial.nodes).toHaveLength(graph.nodes.length);
    expect(radial.edges).toHaveLength(graph.edges.length);
    expect(new Set(radial.nodes.map((item) => item.node.id)).size).toBe(graph.nodes.length);
    const horizontalById = new Map(horizontal.nodes.map((item) => [item.node.id, item]));
    for (const edge of graph.edges) {
      expect(horizontalById.get(edge.target)!.x).toBeGreaterThan(
        horizontalById.get(edge.source)!.x,
      );
    }
    expect(radial.nodes.some((item) => item.x < -100)).toBe(true);
    expect(radial.nodes.some((item) => item.x > 100)).toBe(true);
    const primary = radial.edges.filter((edge) => !edge.secondary);
    expect(primary).toHaveLength(graph.nodes.length - 1);
    expect(new Set(primary.map((item) => item.edge.target)).size).toBe(primary.length);
    expect(radial.edges.some((edge) => edge.secondary)).toBe(true);
    expect(layoutGraph(graph, "radial").nodes.map(({ x, y }) => [x, y])).toEqual(
      radial.nodes.map(({ x, y }) => [x, y]),
    );
  });

  it("traces both parents of a merge without highlighting unrelated branches", () => {
    const graph = createDemoGraph();
    const head = graph.nodes.find((node) => node.isHead)!;
    const highlighted = ancestry(graph, [head.id]);
    const incoming = graph.edges.filter((edge) => edge.target === head.id);
    expect(incoming).toHaveLength(2);
    expect(incoming.every((edge) => highlighted.edges.has(edge.id))).toBe(true);
    const unrelated = graph.nodes.find((node) =>
      node.refs.some((ref) => ref.name === "docs/getting-started"),
    )!;
    expect(highlighted.nodes.has(unrelated.id)).toBe(false);
  });

  it("prunes remote-only history but preserves shared ancestors and HEAD", () => {
    const graph = createDemoGraph();
    const filtered = filterGraph(graph, "local", false);
    expect(
      filtered.nodes
        .flatMap((node) => node.refs)
        .some((ref) => ref.kind === "remote" || ref.kind === "tag"),
    ).toBe(false);
    const remoteOnly = graph.nodes.find((node) =>
      node.refs.some((ref) => ref.name === "origin/experiment"),
    )!;
    expect(filtered.nodes.some((node) => node.id === remoteOnly.id)).toBe(false);
    expect(filtered.nodes.some((node) => node.isHead)).toBe(true);
    expect(filtered.nodes.some((node) => node.kind === "root")).toBe(true);
  });

  it("supports disconnected roots and empty repositories", () => {
    const graph = createDemoGraph();
    const first = graph.nodes[0];
    const second = { ...first, id: "another-root", parents: [] };
    const layout = layoutGraph({ ...graph, nodes: [first, second], edges: [] }, "radial");
    expect(layout.nodes).toHaveLength(2);
    expect(layout.nodes[0].x).not.toBe(layout.nodes[1].x);
    expect(layoutGraph({ ...graph, nodes: [], edges: [] }, "radial").nodes).toEqual([]);
  });

  it("hides internal refs and their exclusive histories without losing normal branches", () => {
    const graph = createDemoGraph();
    const head = graph.nodes.find((node) => node.isHead)!;
    head.refs.push({ name: "refs/internal/head-backup", kind: "other" });
    const checkpoint = {
      ...head,
      id: "internal-checkpoint",
      isHead: false,
      parents: [head.id],
      refs: [{ name: "refs/internal/checkpoint", kind: "other" as const }],
    };
    const filtered = filterGraph(
      {
        ...graph,
        nodes: [
          ...graph.nodes,
          checkpoint,
          { ...checkpoint, id: "internal-only-root", kind: "root", parents: [] },
        ],
        edges: [
          ...graph.edges,
          {
            id: "internal-edge",
            source: head.id,
            target: checkpoint.id,
            collapsedCount: 0,
            commits: [],
          },
        ],
      },
      "both",
      true,
    );
    expect(filtered.nodes.flatMap((node) => node.refs).some((ref) => ref.kind === "other")).toBe(
      false,
    );
    expect(filtered.nodes.some((node) => node.id === checkpoint.id)).toBe(false);
    expect(filtered.edges.some((edge) => edge.id === "internal-edge")).toBe(false);
    expect(filtered.nodes.find((node) => node.isHead)?.refs).toEqual(
      head.refs.filter((ref) => ref.kind !== "other"),
    );
    expect(filtered.nodes).toHaveLength(graph.nodes.length);
  });

  function createFilterFixture() {
    const graph = createDemoGraph();
    const base = graph.nodes[0];
    const commit = (id: string, parents: string[], refs: GraphNode["refs"] = []): GraphNode => ({
      ...base,
      id,
      parents,
      refs,
      message: id,
      kind: parents.length ? "tip" : "root",
      isHead: refs.some((ref) => ref.kind === "head"),
      boundary: false,
    });
    const fork = commit(
      "fork",
      ["shared-2"],
      [
        { name: "shared", kind: "local" },
        { name: "origin/shared", kind: "remote" },
      ],
    );
    fork.kind = "fork";
    graph.nodes = [
      commit("root", []),
      fork,
      commit(
        "local",
        ["local-1"],
        [
          { name: "main", kind: "local" },
          { name: "HEAD", kind: "head" },
        ],
      ),
      commit("remote", ["remote-2"], [{ name: "origin/main", kind: "remote" }]),
      commit("tag-only", [], [{ name: "v1", kind: "tag" }]),
      commit("internal-only", [], [{ name: "refs/tool/checkpoint", kind: "other" }]),
    ];
    graph.edges = [
      { source: "root", target: "fork", ids: ["shared-1", "shared-2"] },
      { source: "fork", target: "local", ids: ["local-1"] },
      { source: "fork", target: "remote", ids: ["remote-1", "remote-2"] },
    ].map(({ source, target, ids }) => ({
      id: `${source}:${target}`,
      source,
      target,
      collapsedCount: ids.length,
      commits: ids.map((id, index) => commit(id, [ids[index - 1] ?? source])),
    }));
    graph.stats = {
      ...graph.stats,
      totalCommits: 11,
      visibleCommits: 6,
      hiddenCommits: 5,
      branches: 2,
      remoteBranches: 2,
      tags: 1,
      roots: 3,
      headBranch: "main",
    };
    return graph;
  }

  describe("filtered commit totals", () => {
    it.each([
      {
        scope: "local",
        nodes: ["root", "fork", "local"],
        total: 6,
        hidden: 3,
        local: 2,
        remote: 0,
      },
      {
        scope: "remote",
        nodes: ["root", "fork", "remote"],
        total: 7,
        hidden: 4,
        local: 0,
        remote: 2,
      },
      {
        scope: "both",
        nodes: ["root", "fork", "local", "remote"],
        total: 9,
        hidden: 5,
        local: 2,
        remote: 2,
      },
    ] as const)("counts the unique history for $scope branches", (test) => {
      const graph = createFilterFixture();
      const filtered = filterGraph(graph, test.scope, false);
      expect(filtered.nodes.map((node) => node.id)).toEqual(test.nodes);
      expect(filtered.stats).toMatchObject({
        totalCommits: test.total,
        visibleCommits: test.nodes.length,
        hiddenCommits: test.hidden,
        branches: test.local,
        remoteBranches: test.remote,
        tags: 0,
        roots: 1,
      });
      expect(filtered.stats.totalCommits).toBe(
        filtered.stats.visibleCommits + filtered.stats.hiddenCommits,
      );
      expect(graph.stats.totalCommits).toBe(11);
    });

    it("counts optional tag history once and excludes refs outside the branch scope", () => {
      const graph = createFilterFixture();
      graph.nodes
        .find((node) => node.id === "fork")!
        .refs.push({ name: "shared-tag", kind: "tag" });
      const filtered = filterGraph(graph, "remote", true);
      expect(filtered.stats).toMatchObject({
        totalCommits: 8,
        hiddenCommits: 4,
        branches: 0,
        remoteBranches: 2,
        tags: 2,
        roots: 2,
      });
      expect(filtered.nodes.flatMap((node) => node.refs).some((ref) => ref.kind === "local")).toBe(
        false,
      );
      expect(filtered.nodes.some((node) => node.isHead)).toBe(false);
    });

    it("does not keep local HEAD history when there are no selected remote refs", () => {
      const graph = createFilterFixture();
      graph.nodes = graph.nodes.map((node) => ({
        ...node,
        refs: node.refs.filter((ref) => ref.kind !== "remote"),
      }));
      const filtered = filterGraph(graph, "remote", false);
      expect(filtered.nodes).toEqual([]);
      expect(filtered.edges).toEqual([]);
      expect(filtered.stats).toMatchObject({
        totalCommits: 0,
        visibleCommits: 0,
        hiddenCommits: 0,
        branches: 0,
        remoteBranches: 0,
        tags: 0,
        roots: 0,
      });
    });

    it("includes detached HEAD only in local modes unless remote history already contains it", () => {
      const graph = createFilterFixture();
      graph.stats.headBranch = null;
      graph.nodes = graph.nodes.map((node) => ({
        ...node,
        refs: node.refs.filter((ref) => ref.kind !== "local"),
      }));
      expect(filterGraph(graph, "local", false).stats.totalCommits).toBe(6);
      expect(filterGraph(graph, "both", false).stats.totalCommits).toBe(9);
      expect(filterGraph(graph, "remote", false).nodes.some((node) => node.isHead)).toBe(false);
      graph.nodes
        .find((node) => node.id === "local")!
        .refs.push({
          name: "origin/detached",
          kind: "remote",
        });
      expect(
        filterGraph(graph, "remote", false).nodes.find((node) => node.isHead)?.refs,
      ).toContainEqual({
        name: "HEAD",
        kind: "head",
      });
    });
  });

  it("keeps a repeated fork-and-merge tree legible when fitted to a normal canvas", () => {
    const graph = createDemoGraph();
    const base = graph.nodes[0];
    graph.nodes = [{ ...base, id: "root", parents: [], refs: [], kind: "root", isHead: false }];
    graph.edges = [];
    let parent = "root";
    for (let index = 0; index < 24; index++) {
      const branch = `branch-${index}`;
      const trunk = `trunk-${index}`;
      const merge = `merge-${index}`;
      graph.nodes.push(
        {
          ...base,
          id: branch,
          parents: [parent],
          kind: "tip",
          isHead: false,
          refs: [{ kind: "local", name: branch }],
        },
        { ...base, id: trunk, parents: [parent], kind: "fork", isHead: false, refs: [] },
        { ...base, id: merge, parents: [trunk, branch], kind: "merge", isHead: false, refs: [] },
      );
      for (const [source, target] of [
        [parent, trunk],
        [parent, branch],
        [trunk, merge],
        [branch, merge],
      ]) {
        graph.edges.push({
          id: `${source}:${target}`,
          source,
          target,
          collapsedCount: 0,
          commits: [],
        });
      }
      parent = merge;
    }
    const layout = layoutGraph(graph, "radial");
    const scale = Math.min(1.25, 750 / layout.bounds.width, 420 / layout.bounds.height);
    const touching = layout.nodes.filter((node, index) =>
      layout.nodes.some(
        (other, otherIndex) =>
          index !== otherIndex && Math.hypot(node.x - other.x, node.y - other.y) * scale < 12,
      ),
    );
    expect(touching.length / layout.nodes.length).toBeLessThan(0.15);
  });
});
