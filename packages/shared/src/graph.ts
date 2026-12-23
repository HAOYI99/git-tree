export type RefKind = "local" | "remote" | "tag" | "head" | "other";

export interface GitRef {
  name: string;
  kind: RefKind;
}

export interface GitCommit {
  id: string;
  parents: string[];
  author: string;
  date: string;
  relativeDate: string;
  message: string;
  refs: GitRef[];
}

export type NodeKind = "root" | "fork" | "merge" | "tip";

export interface GraphNode extends GitCommit {
  kind: NodeKind;
  isHead: boolean;
  boundary: boolean;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  collapsedCount: number;
  /** Hidden commits in root-to-tip order, excluding both endpoints. */
  commits: GitCommit[];
}

export interface GitGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  stats: {
    repository: string;
    path: string;
    totalCommits: number;
    visibleCommits: number;
    hiddenCommits: number;
    branches: number;
    remoteBranches: number;
    tags: number;
    roots: number;
    shallow: boolean;
    headBranch: string | null;
  };
}
