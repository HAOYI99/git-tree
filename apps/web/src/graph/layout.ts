import type { GitGraph, GitRef, GraphEdge, GraphNode } from "@template/shared/graph";

export type LayoutMode = "radial" | "horizontal";
export type BranchScope = "local" | "remote" | "both";
export const branchScopeLabels: Record<BranchScope, string> = {
  local: "Local only",
  remote: "Remote only",
  both: "Local + remote",
};
export const branchColors = [
  "#2563eb",
  "#6366c9",
  "#b16b17",
  "#b14e82",
  "#0e8196",
  "#487b52",
  "#bd613a",
  "#477db4",
];

export function refColor(name: string) {
  let value = 0;
  for (const char of name) value = (value * 31 + char.charCodeAt(0)) >>> 0;
  return branchColors[value % branchColors.length];
}

export function visibleRefs(refs: GitRef[], scope: BranchScope, tags: boolean) {
  return refs.filter(
    (ref) =>
      ref.kind === "head" ||
      (ref.kind === "local" && scope !== "remote") ||
      (ref.kind === "remote" && scope !== "local") ||
      (ref.kind === "tag" && tags),
  );
}

export function filterGraph(graph: GitGraph, scope: BranchScope, tags: boolean): GitGraph {
  const parents = new Map<string, string[]>();
  for (const edge of graph.edges) {
    const list = parents.get(edge.target) ?? [];
    list.push(edge.source);
    parents.set(edge.target, list);
  }
  const visible = new Set<string>();
  const stack = graph.nodes
    .filter((node) =>
      visibleRefs(node.refs, scope, tags).some(
        (ref) => ref.kind !== "head" || (scope !== "remote" && graph.stats.headBranch === null),
      ),
    )
    .map((node) => node.id);
  while (stack.length) {
    const id = stack.pop()!;
    if (visible.has(id)) continue;
    visible.add(id);
    stack.push(...(parents.get(id) ?? []));
  }
  const nodes = graph.nodes
    .filter((node) => visible.has(node.id))
    .map((node) => ({ ...node, refs: visibleRefs(node.refs, scope, tags) }));
  const edges = graph.edges.filter((edge) => visible.has(edge.source) && visible.has(edge.target));
  const commitIds = new Set(nodes.map((node) => node.id));
  for (const edge of edges) {
    for (const commit of edge.commits) commitIds.add(commit.id);
  }
  const refs = nodes.flatMap((node) => node.refs);
  return {
    nodes,
    edges,
    stats: {
      ...graph.stats,
      totalCommits: commitIds.size,
      visibleCommits: nodes.length,
      hiddenCommits: commitIds.size - nodes.length,
      branches: refs.filter((ref) => ref.kind === "local").length,
      remoteBranches: refs.filter((ref) => ref.kind === "remote").length,
      tags: refs.filter((ref) => ref.kind === "tag").length,
      roots: nodes.filter((node) => node.kind === "root").length,
    },
  };
}

export interface PositionedNode {
  node: GraphNode;
  x: number;
  y: number;
  angle: number;
  color: string;
  label: string;
}

export interface PositionedEdge {
  edge: GraphEdge;
  path: string;
  x: number;
  y: number;
  color: string;
  secondary: boolean;
}

export interface GraphLayout {
  nodes: PositionedNode[];
  edges: PositionedEdge[];
  bounds: { x: number; y: number; width: number; height: number };
}

function spreadTree(nodes: PositionedNode[], parents: Map<string, string>) {
  const indices = new Map(nodes.map((item, index) => [item.node.id, index]));
  const springs = nodes.flatMap((item, target) => {
    const source = indices.get(parents.get(item.node.id) ?? "");
    return source === undefined ? [] : [{ source, target }];
  });
  const fixed = new Set(nodes.filter((item) => !parents.has(item.node.id)));
  const steps = Math.max(12, Math.min(500, Math.floor(12_000_000 / nodes.length ** 2)));
  const fx = new Float64Array(nodes.length);
  const fy = new Float64Array(nodes.length);
  for (let step = 0; step < steps; step++) {
    for (let index = 0; index < nodes.length; index++) {
      fx[index] = -nodes[index].x * 0.001;
      fy[index] = -nodes[index].y * 0.001;
    }
    for (let index = 0; index < nodes.length; index++) {
      for (let other = index + 1; other < nodes.length; other++) {
        let dx = nodes[index].x - nodes[other].x;
        let dy = nodes[index].y - nodes[other].y;
        if (Math.abs(dx) + Math.abs(dy) < 0.01) {
          dx = index % 2 ? 0.1 : -0.1;
          dy = 0.1;
        }
        const distance = Math.max(1, Math.hypot(dx, dy));
        const strength = 5000 / distance ** 3;
        fx[index] += dx * strength;
        fy[index] += dy * strength;
        fx[other] -= dx * strength;
        fy[other] -= dy * strength;
      }
    }
    for (const { source, target } of springs) {
      const dx = nodes[source].x - nodes[target].x;
      const dy = nodes[source].y - nodes[target].y;
      const distance = Math.hypot(dx, dy) || 1;
      const strength = ((distance - 90) * 0.07) / distance;
      fx[target] += dx * strength;
      fy[target] += dy * strength;
      fx[source] -= dx * strength;
      fy[source] -= dy * strength;
    }
    const limit = 9 * (1 - step / (steps * 1.2));
    for (let index = 0; index < nodes.length; index++) {
      if (fixed.has(nodes[index])) continue;
      const distance = Math.hypot(fx[index], fy[index]) || 1;
      const amount = Math.min(limit, distance) / distance;
      nodes[index].x += fx[index] * amount;
      nodes[index].y += fy[index] * amount;
    }
  }
}

export function layoutGraph(graph: GitGraph, mode: LayoutMode): GraphLayout {
  if (!graph.nodes.length)
    return { nodes: [], edges: [], bounds: { x: -200, y: -200, width: 400, height: 400 } };
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const incoming = new Map<string, GraphEdge[]>();
  const outgoing = new Map<string, GraphEdge[]>();
  for (const edge of graph.edges) {
    const parents = incoming.get(edge.target) ?? [];
    const children = outgoing.get(edge.source) ?? [];
    parents.push(edge);
    children.push(edge);
    incoming.set(edge.target, parents);
    outgoing.set(edge.source, children);
  }
  const roots = graph.nodes.filter((node) => !incoming.has(node.id)).map((node) => node.id);
  const primaryParents = new Map([...incoming].map(([id, edges]) => [id, edges[0].source]));
  const primaryEdges = new Set([...incoming.values()].map((edges) => edges[0].id));
  const headTrunk = new Set<string>();
  for (const node of graph.nodes.filter((item) => item.isHead)) {
    let cursor: string | undefined = node.id;
    while (cursor && !headTrunk.has(cursor)) {
      headTrunk.add(cursor);
      cursor = primaryParents.get(cursor);
    }
  }
  const children = new Map<string, string[]>();
  const depth = new Map(roots.map((id) => [id, 0]));
  const remaining = new Map(
    graph.nodes.map((node) => [node.id, incoming.get(node.id)?.length ?? 0]),
  );
  const order = [...roots];
  for (let index = 0; index < order.length; index++) {
    const id = order[index];
    for (const edge of outgoing.get(id) ?? []) {
      depth.set(edge.target, Math.max(depth.get(edge.target) ?? 0, (depth.get(id) ?? 0) + 1));
      const count = remaining.get(edge.target)! - 1;
      remaining.set(edge.target, count);
      if (!count) order.push(edge.target);
    }
  }
  // Lay out a first-parent spanning forest; every additional merge edge is rendered below.
  for (const node of graph.nodes) {
    const parent = incoming.get(node.id)?.[0]?.source;
    if (parent) {
      const list = children.get(parent) ?? [];
      list.push(node.id);
      children.set(parent, list);
    }
  }
  const weight = new Map<string, number>();
  const color = new Map<string, string>();
  for (let index = order.length - 1; index >= 0; index--) {
    const id = order[index];
    const list = children.get(id) ?? [];
    weight.set(
      id,
      Math.max(
        1,
        list.reduce((sum, child) => sum + weight.get(child)!, 0),
      ),
    );
    const node = byId.get(id)!;
    const ref =
      node.refs.find((item) => item.kind === "local") ??
      node.refs.find((item) => item.kind !== "head");
    color.set(
      id,
      headTrunk.has(id)
        ? branchColors[0]
        : ref
          ? refColor(ref.name)
          : (color.get(list[0]) ?? branchColors[1]),
    );
  }
  const leafCount = roots.reduce((sum, id) => sum + weight.get(id)!, 0);
  const sectors: { id: string; start: number; end: number }[] = [];
  let offset = 0;
  for (const id of roots) {
    const end = offset + weight.get(id)!;
    sectors.push({ id, start: offset, end });
    offset = end;
  }
  const nodes: PositionedNode[] = [];
  const positioned = new Map<string, PositionedNode>();
  for (let index = 0; index < sectors.length; index++) {
    const { id, start, end } = sectors[index];
    const middle = (start + end) / 2;
    const angle = (middle / leafCount) * Math.PI * 2 - Math.PI / 2;
    const level = depth.get(id)! + (roots.length > 1 ? 1 : 0);
    const parent = positioned.get(primaryParents.get(id) ?? "");
    const step = parent ? 110 : roots.length > 1 ? 220 : 0;
    const x = mode === "radial" ? (parent?.x ?? 0) + Math.cos(angle) * step : level * 235;
    const y =
      mode === "radial"
        ? (parent?.y ?? 0) + Math.sin(angle) * step
        : (middle - leafCount / 2) * 112;
    const node = byId.get(id)!;
    const refs = node.refs.filter((ref) => ref.kind !== "head");
    const label = refs.length ? refs.map((ref) => ref.name).join("  /  ") : node.id.slice(0, 7);
    const shown = label.length > 40 ? `${label.slice(0, 37)}...` : label;
    nodes.push({
      node,
      x,
      y,
      angle,
      color: color.get(id)!,
      label: shown,
    });
    positioned.set(id, nodes[nodes.length - 1]);
    let childOffset = start;
    for (const child of children.get(id) ?? []) {
      const childEnd = childOffset + weight.get(child)!;
      sectors.push({ id: child, start: childOffset, end: childEnd });
      childOffset = childEnd;
    }
  }
  if (mode === "radial" && nodes.length > 2) spreadTree(nodes, primaryParents);
  const pairs = new Map<string, number>();
  const edges = graph.edges.map((edge): PositionedEdge => {
    const from = positioned.get(edge.source)!;
    const to = positioned.get(edge.target)!;
    const pair = `${edge.source}:${edge.target}`;
    const parallel = pairs.get(pair) ?? 0;
    const secondary = !primaryEdges.has(edge.id);
    pairs.set(pair, parallel + 1);
    let cx1: number, cy1: number, cx2: number, cy2: number;
    if (mode === "radial") {
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const parent = positioned.get(primaryParents.get(edge.source) ?? "");
      const incomingAngle = parent ? Math.atan2(from.y - parent.y, from.x - parent.x) : to.angle;
      const length = Math.hypot(dx, dy);
      const bend = parallel * 35;
      if (secondary) {
        const curve = (Math.min(60, length * 0.1) + bend) / (length || 1);
        cx1 = from.x + dx / 3 - dy * curve;
        cy1 = from.y + dy / 3 + dx * curve;
        cx2 = to.x - dx / 3 - dy * curve;
        cy2 = to.y - dy / 3 + dx * curve;
      } else {
        cx1 = from.x + Math.cos(incomingAngle) * length * 0.4 - Math.sin(to.angle) * bend;
        cy1 = from.y + Math.sin(incomingAngle) * length * 0.4 + Math.cos(to.angle) * bend;
        cx2 = to.x - dx * 0.35 - Math.sin(to.angle) * bend;
        cy2 = to.y - dy * 0.35 + Math.cos(to.angle) * bend;
      }
    } else {
      cx1 = cx2 = (from.x + to.x) / 2;
      cy1 = from.y - parallel * 85;
      cy2 = to.y - parallel * 85;
    }
    return {
      edge,
      color: to.color,
      secondary,
      path: `M${from.x},${from.y} C${cx1},${cy1} ${cx2},${cy2} ${to.x},${to.y}`,
      x: (from.x + 3 * cx1 + 3 * cx2 + to.x) / 8,
      y: (from.y + 3 * cy1 + 3 * cy2 + to.y) / 8,
    };
  });
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const node of nodes) {
    minX = Math.min(minX, node.x);
    maxX = Math.max(maxX, node.x);
    minY = Math.min(minY, node.y);
    maxY = Math.max(maxY, node.y);
  }
  return {
    nodes,
    edges,
    bounds: { x: minX - 70, y: minY - 70, width: maxX - minX + 240, height: maxY - minY + 140 },
  };
}

export function ancestry(graph: GitGraph, ids: string[]) {
  const incoming = new Map<string, GraphEdge[]>();
  for (const edge of graph.edges) {
    const list = incoming.get(edge.target) ?? [];
    list.push(edge);
    incoming.set(edge.target, list);
  }
  const nodes = new Set<string>();
  const edges = new Set<string>();
  const stack = [...ids];
  while (stack.length) {
    const id = stack.pop()!;
    if (nodes.has(id)) continue;
    nodes.add(id);
    for (const edge of incoming.get(id) ?? []) {
      edges.add(edge.id);
      stack.push(edge.source);
    }
  }
  return { nodes, edges };
}
