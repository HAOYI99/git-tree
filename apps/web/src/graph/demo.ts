import type { GitCommit, GitGraph, GitRef, GraphNode, NodeKind } from "@template/shared/graph";

// An opt-in illustrative repository. Never used as a fallback for live data.
export function createDemoGraph(): GitGraph {
  let serial = 0;
  const id = () => ((++serial * 2654435761) >>> 0).toString(16).padStart(8, "0").repeat(5);
  const metadata = (message: string): GitCommit => ({
    id: id(),
    parents: [],
    message,
    author: "Alex Morgan",
    date: "2026-12-22T14:32:00Z",
    relativeDate: "1 day ago",
    refs: [],
  });
  const nodes: GraphNode[] = [];
  const edges: GitGraph["edges"] = [];
  function node(message: string, kind: NodeKind, refs: GitRef[] = []) {
    const value: GraphNode = {
      ...metadata(message),
      kind,
      refs,
      isHead: refs.some((ref) => ref.kind === "head"),
      boundary: false,
    };
    nodes.push(value);
    return value;
  }
  function link(from: GraphNode, to: GraphNode, count: number) {
    const commits = Array.from({ length: count }, (_, index) =>
      metadata(`Refine ${to.message.toLowerCase()} (${index + 1})`),
    );
    let parent = from.id;
    for (const commit of commits) {
      commit.parents = [parent];
      parent = commit.id;
    }
    to.parents.push(parent);
    edges.push({
      id: `${from.id}:${to.id}`,
      source: from.id,
      target: to.id,
      collapsedCount: count,
      commits,
    });
  }
  const root = node("The beginning of something good", "root");
  const trunk = node("Set up the application foundation", "fork");
  link(root, trunk, 18);
  const release = node("Ship the first public release", "fork", [{ name: "v1.0.0", kind: "tag" }]);
  link(trunk, release, 12);
  const platform = node("Build the next chapter", "fork");
  link(release, platform, 24);
  const main = node(
    "Merge pull request #42: a little more polish\n\nImprove focus states and simplify the navigation.",
    "merge",
    [
      { name: "main", kind: "local" },
      { name: "HEAD", kind: "head" },
      { name: "origin/main", kind: "remote" },
    ],
  );
  link(platform, main, 8);
  const branches = [
    { name: "feature/command-menu", from: platform, count: 14, children: true },
    { name: "feature/dark-mode", from: platform, count: 9, children: false },
    { name: "fix/keyboard-navigation", from: release, count: 6, children: false },
    { name: "feature/workspaces", from: trunk, count: 22, children: true },
    { name: "docs/getting-started", from: trunk, count: 5, children: false },
    { name: "origin/experiment", from: release, count: 11, children: false },
  ];
  for (const branch of branches) {
    const base = node(
      branch.children ? "Explore a new direction" : branch.name.split("/")[1].replaceAll("-", " "),
      branch.children ? "fork" : "tip",
      branch.children
        ? []
        : [{ name: branch.name, kind: branch.name.startsWith("origin/") ? "remote" : "local" }],
    );
    link(branch.from, base, branch.count);
    if (branch.children) {
      const tip = node("Bring the details together", "tip", [{ name: branch.name, kind: "local" }]);
      const sibling = node("Try a different approach", "tip", [
        { name: `${branch.name}-v2`, kind: "local" },
      ]);
      link(base, tip, 7);
      link(base, sibling, 4);
    }
  }
  const polish = node("Polish navigation and focus states", "fork");
  link(platform, polish, 3);
  const fix = node("Fix sidebar focus restoration", "tip", [
    { name: "fix/sidebar-focus", kind: "local" },
  ]);
  link(polish, fix, 2);
  link(polish, main, 5);
  const hidden = edges.reduce((sum, edge) => sum + edge.collapsedCount, 0);
  const refs = nodes.flatMap((item) => item.refs);
  return {
    nodes,
    edges,
    stats: {
      repository: "acme / studio",
      path: "Illustrative demo repository",
      totalCommits: nodes.length + hidden,
      visibleCommits: nodes.length,
      hiddenCommits: hidden,
      branches: refs.filter((ref) => ref.kind === "local").length,
      remoteBranches: 2,
      tags: 1,
      roots: 1,
      shallow: false,
      headBranch: "main",
    },
  };
}
