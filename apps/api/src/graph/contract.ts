import type { GitCommit, GitGraph, GraphEdge, GraphNode } from "@template/shared/graph";

export function contractGraph(
  commits: GitCommit[],
  repository: Pick<GitGraph["stats"], "repository" | "path" | "shallow" | "headBranch">,
): GitGraph {
  const byId = new Map(commits.map((commit) => [commit.id, commit]));
  const children = new Map<string, number>();
  for (const commit of commits) {
    for (const parent of commit.parents) {
      children.set(parent, (children.get(parent) ?? 0) + 1);
    }
  }

  const nodes: GraphNode[] = [];
  for (const commit of commits) {
    const boundary = commit.parents.some((parent) => !byId.has(parent));
    const childCount = children.get(commit.id) ?? 0;
    if (
      commit.parents.length === 0 ||
      boundary ||
      childCount > 1 ||
      commit.parents.length > 1 ||
      commit.refs.length > 0
    ) {
      nodes.push({
        ...commit,
        kind:
          commit.parents.length === 0 || boundary
            ? "root"
            : commit.parents.length > 1
              ? "merge"
              : childCount > 1
                ? "fork"
                : "tip",
        isHead: commit.refs.some((ref) => ref.kind === "head"),
        boundary,
      });
    }
  }

  const kept = new Set(nodes.map((node) => node.id));
  const edges: GraphEdge[] = [];
  for (const node of nodes) {
    for (const parent of node.parents) {
      let cursor = byId.get(parent);
      const hidden: GitCommit[] = [];
      while (cursor && !kept.has(cursor.id)) {
        hidden.push(cursor);
        cursor = byId.get(cursor.parents[0]);
      }
      if (cursor) {
        edges.push({
          id: `${cursor.id}:${node.id}:${parent}`,
          source: cursor.id,
          target: node.id,
          collapsedCount: hidden.length,
          commits: hidden.reverse(),
        });
      }
    }
  }

  const refs = commits.flatMap((commit) => commit.refs);
  return {
    nodes,
    edges,
    stats: {
      ...repository,
      totalCommits: commits.length,
      visibleCommits: nodes.length,
      hiddenCommits: commits.length - nodes.length,
      branches: refs.filter((ref) => ref.kind === "local").length,
      remoteBranches: refs.filter((ref) => ref.kind === "remote").length,
      tags: refs.filter((ref) => ref.kind === "tag").length,
      roots: nodes.filter((node) => node.kind === "root").length,
    },
  };
}
