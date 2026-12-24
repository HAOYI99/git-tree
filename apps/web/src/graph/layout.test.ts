import { describe, expect, it } from "vite-plus/test";
import type { GitGraph, GraphNode } from "@template/shared/graph";
import { createDemoGraph } from "./demo";
import { ancestry, filterGraph, layoutGraph } from "./layout";

function fixture() {
  const graph = createDemoGraph();
  const base = graph.nodes[0];
  const node = (id: string, parents: string[], refs: GraphNode["refs"] = []): GraphNode => ({
    ...base,
    id,
    parents,
    refs,
    message: id,
    kind: parents.length ? "tip" : "root",
    isHead: refs.some((ref) => ref.kind === "head"),
  });
  graph.nodes = [
    node("root", []),
    node("fork", ["shared-2"], [{ name: "merged", kind: "local" }]),
    node("main", ["fork"], [{ name: "main", kind: "local" }]),
    node(
      "local",
      ["local-1"],
      [
        { name: "feature/active", kind: "local" },
        { name: "HEAD", kind: "head" },
      ],
    ),
    node("remote", ["remote-2"], [{ name: "origin/active", kind: "remote" }]),
    node("tag-only", [], [{ name: "v1", kind: "tag" }]),
    node("internal-only", [], [{ name: "refs/tool/checkpoint", kind: "other" }]),
    node("detached", [], [{ name: "HEAD", kind: "head" }]),
    node("orphan", [], [{ name: "orphan", kind: "local" }]),
  ];
  graph.edges = [
    { source: "root", target: "fork", ids: ["shared-1", "shared-2"] },
    { source: "fork", target: "main", ids: [] },
    { source: "fork", target: "local", ids: ["local-1"] },
    { source: "fork", target: "remote", ids: ["remote-1", "remote-2"] },
  ].map(({ source, target, ids }) => ({
    id: `${source}:${target}`,
    source,
    target,
    collapsedCount: ids.length,
    commits: ids.map((id, index) => node(id, [ids[index - 1] ?? source])),
  }));
  graph.stats = {
    ...graph.stats,
    totalCommits: 14,
    visibleCommits: 9,
    hiddenCommits: 5,
    branches: 4,
    remoteBranches: 1,
    tags: 1,
    roots: 5,
    headBranch: "feature/active",
  };
  return graph;
}

describe("branch filtering", () => {
  it("shows all local branches by default, including merged and orphan branches", () => {
    const graph = filterGraph(fixture(), "local", false);
    expect(
      graph.nodes
        .flatMap((node) => node.refs)
        .map((ref) => ref.name)
        .sort(),
    ).toEqual(["HEAD", "feature/active", "main", "merged", "orphan"]);
    expect(graph.nodes.map((node) => node.id)).toEqual(["root", "fork", "main", "local", "orphan"]);
    expect(graph.stats).toMatchObject({
      totalCommits: 8,
      hiddenCommits: 3,
      branches: 4,
      remoteBranches: 0,
      tags: 0,
      roots: 2,
    });
  });

  it("keeps a named checked-out branch even when already merged", () => {
    const graph = fixture();
    graph.stats.headBranch = "merged";
    expect(
      filterGraph(graph, "local", false, true)
        .nodes.flatMap((node) => node.refs)
        .map((ref) => ref.name),
    ).toContain("merged");
  });

  it.each([
    { scope: "local", total: 8, local: 4, remote: 0 },
    { scope: "remote", total: 7, local: 0, remote: 1 },
    { scope: "both", total: 11, local: 4, remote: 1 },
  ] as const)("counts unique commits for the $scope source", (test) => {
    const graph = filterGraph(fixture(), test.scope, false);
    expect(graph.stats).toMatchObject({
      totalCommits: test.total,
      branches: test.local,
      remoteBranches: test.remote,
      tags: 0,
    });
    expect(graph.stats.visibleCommits + graph.stats.hiddenCommits).toBe(test.total);
    expect(graph.nodes.some((node) => node.id === "detached" || node.id === "internal-only")).toBe(
      false,
    );
  });

  it("adds tag history once, including a tag sharing an existing branch point", () => {
    const graph = fixture();
    graph.nodes[1].refs.push({ name: "shared-tag", kind: "tag" });
    const filtered = filterGraph(graph, "local", true);
    expect(filtered.stats).toMatchObject({ totalCommits: 9, tags: 2, roots: 3 });
  });

  it("reports zero instead of falling back to local HEAD when no remote branches exist", () => {
    const graph = fixture();
    graph.nodes.forEach((node) => {
      node.refs = node.refs.filter((ref) => ref.kind !== "remote");
    });
    expect(filterGraph(graph, "remote", false).stats.totalCommits).toBe(0);
  });

  it("adds only genuinely remote-only branches, not local aliases or behind/ahead names", () => {
    const graph = fixture();
    graph.nodes
      .find((node) => node.id === "main")!
      .refs.push({ name: "origin/different-name", kind: "remote" });
    graph.nodes
      .find((node) => node.id === "fork")!
      .refs.push(
        { name: "origin/feature/active", kind: "remote" },
        { name: "SPSD/feature/active", kind: "remote" },
      );
    const local = filterGraph(graph, "local", false);
    const combined = filterGraph(graph, "both", false);
    expect(
      combined.nodes.flatMap((node) => node.refs).filter((ref) => ref.kind === "local"),
    ).toEqual(local.nodes.flatMap((node) => node.refs).filter((ref) => ref.kind === "local"));
    expect(
      combined.nodes
        .flatMap((node) => node.refs)
        .filter((ref) => ref.kind === "remote")
        .map((ref) => ref.name),
    ).toEqual(["origin/active"]);
    expect(combined.stats).toMatchObject({ totalCommits: 11, branches: 4, remoteBranches: 1 });
    graph.nodes.find((node) => node.id === "remote")!.refs = [
      { name: "origin/feature/active", kind: "remote" },
    ];
    const sameTree = (scope: "local" | "both") => layoutGraph(filterGraph(graph, scope, false));
    expect(sameTree("both")).toEqual(sameTree("local"));
  });

  it("hides merged branches independently, without resurrecting them through remote aliases", () => {
    const graph = fixture();
    graph.nodes
      .find((node) => node.id === "fork")!
      .refs.push({ name: "SPSD/merged", kind: "remote" });
    const filtered = filterGraph(graph, "both", false, true);
    expect(
      filtered.nodes
        .flatMap((node) => node.refs)
        .filter((ref) => ref.kind === "local")
        .map((ref) => ref.name)
        .sort(),
    ).toEqual(["feature/active", "main", "orphan"]);
    expect(
      filtered.nodes.flatMap((node) => node.refs).some((ref) => ref.name === "SPSD/merged"),
    ).toBe(false);
    expect(filterGraph(graph, "both", false).stats.branches).toBe(4);
  });
});

describe("bottom-up organic tree", () => {
  it("chooses a side at the trunk and never reverses it along the same bough", () => {
    const tree = layoutGraph(filterGraph(createDemoGraph(), "both", false));
    const points = new Map(tree.nodes.map((item) => [item.node.id, item]));
    const trunk = new Set(
      tree.edges.filter((edge) => edge.trunk).flatMap(({ edge }) => [edge.source, edge.target]),
    );
    for (const { edge } of tree.edges.filter((item) => !item.trunk)) {
      const source = points.get(edge.source)!;
      const target = points.get(edge.target)!;
      expect((target.x - source.x) * target.side).toBeGreaterThan(0);
    }
    expect(
      tree.edges
        .filter(({ edge }) => !trunk.has(edge.source))
        .every(({ edge }) => points.get(edge.target)!.side === points.get(edge.source)!.side),
    ).toBe(true);
  });

  it("centers the main/master root and grows every segment upward, with outward boughs", () => {
    const graph = filterGraph(createDemoGraph(), "local", false);
    const layout = layoutGraph(graph);
    const byId = new Map(layout.nodes.map((item) => [item.node.id, item]));
    const root = layout.nodes.find((item) => item.node.kind === "root")!;
    expect([root.x, root.y]).toEqual([0, 0]);
    expect(layout.mainBranch).toBe("main");
    const main = layout.nodes.find((item) => item.node.refs.some((ref) => ref.name === "main"))!;
    expect(main.x).toBe(0);
    expect(
      layout.edges
        .filter((edge) => edge.trunk)
        .every(({ edge }) => byId.get(edge.source)!.x === 0 && byId.get(edge.target)!.x === 0),
    ).toBe(true);
    for (const { edge } of layout.edges) {
      expect(byId.get(edge.target)!.y).toBeLessThan(byId.get(edge.source)!.y - 40);
      expect(byId.get(edge.source)!.y - byId.get(edge.target)!.y).toBeGreaterThan(
        Math.abs(byId.get(edge.target)!.x - byId.get(edge.source)!.x) * 0.5,
      );
    }
    expect(layout.nodes.some((item) => item.x < -100)).toBe(true);
    expect(layout.nodes.some((item) => item.x > 100)).toBe(true);
    expect(layoutGraph(graph).nodes.map(({ x, y }) => [x, y])).toEqual(
      layout.nodes.map(({ x, y }) => [x, y]),
    );
  });

  it("folds merge noise without losing, duplicating or miscounting merged history", () => {
    const graph = filterGraph(createDemoGraph(), "local", false);
    const layout = layoutGraph(graph);
    expect(layout.graph.nodes.length).toBeLessThan(graph.nodes.length);
    expect(layout.graph.nodes.every((node) => node.kind !== "merge")).toBe(true);
    const commits = [
      ...layout.graph.nodes.map((node) => node.id),
      ...layout.graph.edges.flatMap((edge) => edge.commits.map((commit) => commit.id)),
    ];
    expect(new Set(commits).size).toBe(graph.stats.totalCommits);
    expect(commits.length).toBe(graph.stats.totalCommits);
    expect(layout.graph.edges.every((edge) => edge.collapsedCount === edge.commits.length)).toBe(
      true,
    );
    expect(layout.graph.stats.hiddenCommits).toBe(
      graph.stats.totalCommits - layout.graph.nodes.length,
    );
  });

  it("uses heavier, tapered wood at the trunk and attaches every tag leaf to its exact commit", () => {
    const graph = filterGraph(createDemoGraph(), "local", true);
    const tagged = graph.nodes.find((node) => node.refs.some((ref) => ref.kind === "tag"))!;
    tagged.refs.push(
      ...Array.from({ length: 10 }, (_, index) => ({
        name: `release-${index}`,
        kind: "tag" as const,
      })),
    );
    const layout = layoutGraph(graph);
    expect(layout.tags).toHaveLength(11);
    const anchor = layout.nodes.find((item) => item.node.id === tagged.id)!;
    for (const leaf of layout.tags) {
      expect(leaf.node.id).toBe(tagged.id);
      expect([leaf.anchorX, leaf.anchorY]).toEqual([anchor.x, anchor.y]);
    }
    for (let index = 0; index < layout.tags.length; index++) {
      const a = layout.tags[index];
      for (const b of layout.tags.slice(index + 1)) {
        expect(
          a.x + a.width <= b.x ||
            b.x + b.width <= a.x ||
            a.y + a.height <= b.y ||
            b.y + b.height <= a.y,
        ).toBe(true);
      }
    }
    const base = layout.edges.find((item) => item.trunk)!;
    const twig = layout.edges.toSorted((a, b) => a.weight - b.weight)[0];
    expect(base.width).toBeGreaterThan(twig.width);
    expect(base.width).toBeGreaterThan(base.endWidth);
    expect(base.woodPath).toMatch(/Z$/);
  });

  it("preserves disconnected named roots with extras and handles an empty repository", () => {
    const graph = filterGraph(fixture(), "both", false);
    const layout = layoutGraph(graph);
    expect(layout.graph.nodes.some((node) => node.id === "orphan")).toBe(true);
    const empty: GitGraph = { ...graph, nodes: [], edges: [] };
    expect(layoutGraph(empty).nodes).toEqual([]);
  });

  it("subdivides wood for a linear tag without moving the branch endpoint", () => {
    const graph = fixture();
    const root = graph.nodes[0];
    const main = graph.nodes.find((node) => node.id === "main")!;
    graph.nodes = [
      root,
      {
        ...root,
        id: "tagged",
        parents: ["root"],
        kind: "tip",
        refs: [{ kind: "tag", name: "release" }],
      },
      { ...main, parents: ["tagged"] },
    ];
    graph.edges = [
      ["root", "tagged"],
      ["tagged", "main"],
    ].map(([source, target]) => ({
      id: `${source}:${target}`,
      source,
      target,
      collapsedCount: 0,
      commits: [],
    }));
    const plain = layoutGraph(filterGraph(graph, "local", false));
    const tagged = layoutGraph(filterGraph(graph, "local", true));
    const end = (layout: ReturnType<typeof layoutGraph>) =>
      layout.nodes.find((item) => item.node.id === "main")!;
    expect([end(tagged).x, end(tagged).y]).toEqual([end(plain).x, end(plain).y]);
    expect(tagged.tags).toHaveLength(1);
    expect(tagged.tags[0].anchorY).toBeLessThan(0);
    expect(tagged.tags[0].anchorY).toBeGreaterThan(end(tagged).y);
  });

  it("uses available merge ancestry when a shallow boundary is missing its first parent", () => {
    const graph = fixture();
    const main = graph.nodes.find((node) => node.id === "main")!;
    main.parents = ["unavailable", "fork"];
    main.boundary = true;
    graph.stats.shallow = true;
    const selected = filterGraph(graph, "local", false);
    const tree = layoutGraph(selected);
    expect(tree.graph.stats.totalCommits).toBe(selected.stats.totalCommits);
    expect(tree.graph.stats.shallow).toBe(true);
    expect(tree.nodes.find((item) => item.node.id === "main")?.node.boundary).toBe(true);
  });

  it("retains full DAG ancestry for history inspection before the visual projection", () => {
    const graph = createDemoGraph();
    const head = graph.nodes.find((node) => node.isHead)!;
    const incoming = graph.edges.filter((edge) => edge.target === head.id);
    expect(incoming.every((edge) => ancestry(graph, [head.id]).edges.has(edge.id))).toBe(true);
  });

  it("continues every curve along its parent's tangent, including tag subdivisions", () => {
    const tree = layoutGraph(filterGraph(createDemoGraph(), "both", true));
    const controls = (path: string) => path.match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi)!.map(Number);
    const incoming = new Map(tree.edges.map((item) => [item.edge.target, controls(item.path)]));
    for (const item of tree.edges.filter(({ edge }) => incoming.has(edge.source))) {
      const before = incoming.get(item.edge.source)!;
      const after = controls(item.path);
      const ax = before[6] - before[4],
        ay = before[7] - before[5];
      const bx = after[2] - after[0],
        by = after[3] - after[1];
      expect((ax * by - ay * bx) / (Math.hypot(ax, ay) * Math.hypot(bx, by))).toBeCloseTo(0, 8);
      expect(ax * bx + ay * by).toBeGreaterThan(0);
    }
  });

  it("curls terminal boughs upward rather than drawing straight diagonal twigs", () => {
    const tree = layoutGraph(filterGraph(createDemoGraph(), "both", false));
    const parents = new Set(tree.edges.map(({ edge }) => edge.source));
    const tips = tree.edges.filter(({ edge, trunk }) => !trunk && !parents.has(edge.target));
    expect(tips.length).toBeGreaterThan(0);
    for (const { path } of tips) {
      const [ax, ay, , , dx, dy, bx, by] = path
        .match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi)!
        .map(Number);
      expect(Math.abs((bx - dx) / (by - dy))).toBeLessThan(0.16);
      const length = Math.hypot(bx - ax, by - ay);
      const bend = Math.abs((dx - ax) * (by - ay) - (dy - ay) * (bx - ax)) / length;
      expect(bend).toBeGreaterThan(length * 0.025);
    }
  });

  it("keeps curved sibling subtrees from crossing each other or the spine", () => {
    const tree = layoutGraph(filterGraph(createDemoGraph(), "both", true));
    const paths = tree.edges.map(({ edge, path }) => {
      const v = path.match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi)!.map(Number);
      return {
        id: edge.id,
        points: Array.from({ length: 33 }, (_, index) => {
          const t = index / 32,
            s = 1 - t;
          return {
            x: s ** 3 * v[0] + 3 * s ** 2 * t * v[2] + 3 * s * t ** 2 * v[4] + t ** 3 * v[6],
            y: s ** 3 * v[1] + 3 * s ** 2 * t * v[3] + 3 * s * t ** 2 * v[5] + t ** 3 * v[7],
          };
        }),
      };
    });
    const orientation = (a: { x: number; y: number }, b: typeof a, c: typeof a) =>
      (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    const crossings: string[] = [];
    for (let i = 0; i < paths.length; i++)
      for (const other of paths.slice(i + 1))
        for (let a = 1; a < 33; a++)
          for (let b = 1; b < 33; b++) {
            const p = paths[i].points[a - 1],
              q = paths[i].points[a];
            const r = other.points[b - 1],
              s = other.points[b];
            if (
              orientation(p, q, r) * orientation(p, q, s) < -1e-8 &&
              orientation(r, s, p) * orientation(r, s, q) < -1e-8
            )
              crossings.push(`${paths[i].id} crosses ${other.id}`);
          }
    expect(crossings).toEqual([]);
  });
});
