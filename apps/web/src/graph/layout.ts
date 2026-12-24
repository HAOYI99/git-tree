import type { GitCommit, GitGraph, GitRef, GraphEdge, GraphNode } from "@template/shared/graph";

export type BranchScope = "local" | "remote" | "both";
export const branchScopeLabels: Record<BranchScope, string> = {
  local: "Local only",
  remote: "Remote only",
  both: "Local + remote",
};
export const branchColors = ["#2563eb", "#557bb1", "#427f99", "#747caa", "#568f89"];
export function refColor(name: string) {
  let value = 0;
  for (const char of name) value = (value * 31 + char.charCodeAt(0)) >>> 0;
  return branchColors[value % branchColors.length];
}

export function ancestry(graph: GitGraph, ids: string[]) {
  const incoming = new Map<string, GraphEdge[]>();
  for (const edge of graph.edges) {
    const list = incoming.get(edge.target) ?? [];
    list.push(edge);
    incoming.set(edge.target, list);
  }
  const nodes = new Set<string>(),
    edges = new Set<string>();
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

function defaultBranch(graph: GitGraph) {
  const branches = graph.nodes.flatMap((node) =>
    node.refs
      .filter((ref) => ref.kind === "local" || ref.kind === "remote")
      .map((ref) => ({ node, ref })),
  );
  return (
    branches.find(({ ref }) => ref.kind === "local" && ref.name === "main") ??
    branches.find(({ ref }) => ref.kind === "local" && ref.name === "master") ??
    branches.find(({ ref }) => /^(origin\/)?(main|master)$/.test(ref.name)) ??
    branches.find(({ ref }) => /\/(main|master)$/.test(ref.name)) ??
    branches.find(({ ref }) => ref.kind === "local" && ref.name === graph.stats.headBranch) ??
    branches[0]
  );
}

function graphStats(graph: GitGraph, nodes: GraphNode[], edges: GraphEdge[]): GitGraph {
  const commits = new Set(nodes.map((node) => node.id));
  for (const edge of edges) for (const commit of edge.commits) commits.add(commit.id);
  const refs = nodes.flatMap((node) => node.refs);
  return {
    nodes,
    edges,
    stats: {
      ...graph.stats,
      totalCommits: commits.size,
      visibleCommits: nodes.length,
      hiddenCommits: commits.size - nodes.length,
      branches: refs.filter((ref) => ref.kind === "local").length,
      remoteBranches: refs.filter((ref) => ref.kind === "remote").length,
      tags: refs.filter((ref) => ref.kind === "tag").length,
      roots: nodes.filter((node) => node.kind === "root").length,
    },
  };
}

export function filterGraph(
  graph: GitGraph,
  scope: BranchScope,
  tags: boolean,
  hideMerged = false,
): GitGraph {
  const trunk = defaultBranch(graph);
  const mainHistory = ancestry(graph, trunk ? [trunk.node.id] : []).nodes;
  const localNames = new Set(
    graph.nodes.flatMap((node) =>
      node.refs.filter((ref) => ref.kind === "local").map((ref) => ref.name),
    ),
  );
  const localTips = new Set(
    graph.nodes
      .filter((node) => node.refs.some((ref) => ref.kind === "local"))
      .map((node) => node.id),
  );
  const nodes = graph.nodes.map((node) => ({
    ...node,
    refs: node.refs.filter((ref) => {
      if (ref.kind === "head") return true;
      if (ref.kind === "tag") return tags;
      if (ref.kind !== "local" && ref.kind !== "remote") return false;
      if (ref.kind === "local" ? scope === "remote" : scope === "local") return false;
      const name = ref.kind === "remote" ? ref.name.slice(ref.name.indexOf("/") + 1) : ref.name;
      if (ref.kind === "remote" && scope === "both") {
        if (localNames.has(name) || localTips.has(node.id)) return false;
      }
      if (!hideMerged || !trunk) return true;
      const trunkName =
        trunk.ref.kind === "remote"
          ? trunk.ref.name.slice(trunk.ref.name.indexOf("/") + 1)
          : trunk.ref.name;
      if (name === trunkName || name === graph.stats.headBranch) return true;
      return !mainHistory.has(node.id);
    }),
  }));
  const selected = ancestry(
    graph,
    nodes.filter((node) => node.refs.some((ref) => ref.kind !== "head")).map((node) => node.id),
  ).nodes;
  return graphStats(
    graph,
    nodes.filter((node) => selected.has(node.id)),
    graph.edges.filter((edge) => selected.has(edge.source) && selected.has(edge.target)),
  );
}

// The display is a first-parent tree, not a DAG timeline. Merged side history is
// assigned to one downstream segment so folding never loses or duplicates a commit.
function projectTree(graph: GitGraph): GitGraph {
  const commits = new Map<string, GitCommit>();
  for (const edge of graph.edges) for (const commit of edge.commits) commits.set(commit.id, commit);
  for (const node of graph.nodes) commits.set(node.id, node);
  const parentOf = (id: string) => commits.get(id)?.parents.find((parent) => commits.has(parent));
  const skeleton = new Set<string>();
  const stack = graph.nodes
    .filter((node) => node.refs.some((ref) => ref.kind !== "head"))
    .map((node) => node.id);
  while (stack.length) {
    const id = stack.pop()!;
    if (skeleton.has(id)) continue;
    skeleton.add(id);
    const parent = parentOf(id);
    if (parent) stack.push(parent);
  }
  const children = new Map<string, string[]>();
  for (const id of skeleton) {
    const parent = parentOf(id);
    if (!parent || !skeleton.has(parent)) continue;
    const list = children.get(parent) ?? [];
    list.push(id);
    children.set(parent, list);
  }
  const nodes: GraphNode[] = [];
  for (const id of skeleton) {
    const commit = commits.get(id)!;
    const root = !parentOf(id);
    const fork = (children.get(id)?.length ?? 0) > 1;
    if (root || fork || commit.refs.some((ref) => ref.kind !== "head"))
      nodes.push({
        ...commit,
        kind: root ? "root" : fork ? "fork" : "tip",
        isHead: commit.refs.some((ref) => ref.kind === "head"),
        boundary: commit.parents.some((parent) => !commits.has(parent)),
      });
  }
  const kept = new Set(nodes.map((node) => node.id));
  const edges: GraphEdge[] = [];
  for (const node of nodes) {
    let parent = commits.get(parentOf(node.id) ?? "");
    while (parent && !kept.has(parent.id)) parent = commits.get(parentOf(parent.id) ?? "");
    if (parent)
      edges.push({
        id: `${parent.id}:${node.id}`,
        source: parent.id,
        target: node.id,
        commits: [],
        collapsedCount: 0,
      });
  }
  const owners = new Map<string, GraphEdge>();
  const queue = edges.flatMap((edge) =>
    commits.get(edge.target)!.parents.map((id) => ({ id, edge })),
  );
  for (let index = 0; index < queue.length; index++) {
    const { id, edge } = queue[index];
    const commit = commits.get(id);
    if (!commit || kept.has(id) || owners.has(id)) continue;
    owners.set(id, edge);
    for (const parent of commit.parents) queue.push({ id: parent, edge });
  }
  const pending = new Map<string, number>();
  const descendants = new Map<string, string[]>();
  for (const commit of commits.values()) {
    const parents = commit.parents.filter((id) => commits.has(id));
    pending.set(commit.id, parents.length);
    for (const parent of parents) {
      const list = descendants.get(parent) ?? [];
      list.push(commit.id);
      descendants.set(parent, list);
    }
  }
  const order = [...pending].filter(([, count]) => !count).map(([id]) => id);
  for (let index = 0; index < order.length; index++) {
    const id = order[index],
      owner = owners.get(id);
    if (owner) owner.commits.push(commits.get(id)!);
    for (const child of descendants.get(id) ?? []) {
      const count = pending.get(child)! - 1;
      pending.set(child, count);
      if (!count) order.push(child);
    }
  }
  for (const edge of edges) edge.collapsedCount = edge.commits.length;
  const projected = graphStats(graph, nodes, edges);
  if (projected.stats.totalCommits !== commits.size)
    throw new Error("Tree projection did not preserve the selected commit history.");
  return projected;
}

type Point = { x: number; y: number };
export interface PositionedNode extends Point {
  node: GraphNode;
  color: string;
  label: string;
  side: number;
  branchCommits: number;
}
export interface PositionedEdge extends Point {
  edge: GraphEdge;
  path: string;
  woodPath: string;
  color: string;
  width: number;
  endWidth: number;
  weight: number;
  trunk: boolean;
  isHead: boolean;
  branchId: string;
}
export interface PositionedTag extends Point {
  node: GraphNode;
  ref: GitRef;
  anchorX: number;
  anchorY: number;
  width: number;
  height: number;
  side: number;
}
export interface GraphLayout {
  graph: GitGraph;
  nodes: PositionedNode[];
  edges: PositionedEdge[];
  tags: PositionedTag[];
  mainBranch: string | null;
  bounds: { x: number; y: number; width: number; height: number };
}
type Box = Point & { width: number; height: number };
function overlaps(a: Box, b: Box) {
  return (
    a.x < b.x + b.width + 12 &&
    a.x + a.width + 12 > b.x &&
    a.y < b.y + b.height + 12 &&
    a.y + a.height + 12 > b.y
  );
}
function woodWidth(weight: number) {
  return 3.5 + Math.min(28, Math.sqrt(Math.max(0, weight)) * 1.1);
}
type Cubic = { a: Point; c: Point; d: Point; b: Point };
function pointAt({ a, c, d, b }: Cubic, t: number): Point {
  const s = 1 - t;
  return {
    x: s ** 3 * a.x + 3 * s ** 2 * t * c.x + 3 * s * t ** 2 * d.x + t ** 3 * b.x,
    y: s ** 3 * a.y + 3 * s ** 2 * t * c.y + 3 * s * t ** 2 * d.y + t ** 3 * b.y,
  };
}
function tangentAt({ a, c, d, b }: Cubic, t: number): Point {
  const s = 1 - t;
  return {
    x: 3 * s ** 2 * (c.x - a.x) + 6 * s * t * (d.x - c.x) + 3 * t ** 2 * (b.x - d.x),
    y: 3 * s ** 2 * (c.y - a.y) + 6 * s * t * (d.y - c.y) + 3 * t ** 2 * (b.y - d.y),
  };
}
function normalize({ x, y }: Point): Point {
  const length = Math.hypot(x, y);
  return { x: x / length, y: y / length };
}
function branchVariation(id: string) {
  return ((id.charCodeAt(0) + id.charCodeAt(id.length - 1)) % 11) / 10;
}
function controls(a: Point, b: Point, start: Point, end: Point, variation: number): Cubic {
  const reach = (tangent: Point, fraction: number) =>
    Math.min(
      ((a.y - b.y) * fraction) / -tangent.y,
      tangent.x ? (Math.abs(b.x - a.x) * 0.45) / Math.abs(tangent.x) : Infinity,
    );
  const first = reach(start, 0.16 + variation * 0.04),
    last = reach(end, 0.66 + variation * 0.08);
  return {
    a,
    b,
    c: { x: a.x + start.x * first, y: a.y + start.y * first },
    d: { x: b.x - end.x * last, y: b.y - end.y * last },
  };
}
function curve(cubic: Cubic, startWidth: number, endWidth: number, flare: number) {
  const { a, b, c, d } = cubic;
  const left: string[] = [],
    right: string[] = [];
  let middle = { x: 0, y: 0 };
  for (let index = 0; index <= 32; index++) {
    const t = index / 32,
      s = 1 - t;
    const { x, y } = pointAt(cubic, t);
    const { x: dx, y: dy } = tangentAt(cubic, t);
    const taper = t * t * (3 - 2 * t);
    const radius = (startWidth + (endWidth - startWidth) * taper + flare * s ** 6) / 2,
      length = Math.hypot(dx, dy) || 1;
    left.push(
      `${(x - (dy / length) * radius).toFixed(2)},${(y + (dx / length) * radius).toFixed(2)}`,
    );
    right.push(
      `${(x + (dy / length) * radius).toFixed(2)},${(y - (dx / length) * radius).toFixed(2)}`,
    );
    if (index === 16) middle = { x, y };
  }
  return {
    path: `M${a.x},${a.y} C${c.x},${c.y} ${d.x},${d.y} ${b.x},${b.y}`,
    woodPath: `M${left.join(" L")} L${right.reverse().join(" L")} Z`,
    ...middle,
  };
}

export function layoutGraph(history: GitGraph): GraphLayout {
  const graph = projectTree(history);
  const main = defaultBranch(graph);
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const incoming = new Map(graph.edges.map((edge) => [edge.target, edge]));
  const children = new Map<string, string[]>();
  for (const edge of graph.edges) {
    const list = children.get(edge.source) ?? [];
    list.push(edge.target);
    children.set(edge.source, list);
  }
  const trunk = new Set<string>();
  let cursor: string | undefined = main?.node.id;
  while (cursor) {
    trunk.add(cursor);
    cursor = incoming.get(cursor)?.source;
  }
  const roots = graph.nodes.filter((node) => !incoming.has(node.id)).map((node) => node.id);
  roots.sort((a, b) => Number(trunk.has(b)) - Number(trunk.has(a)) || a.localeCompare(b));
  const order = [...roots];
  for (let index = 0; index < order.length; index++)
    order.push(...(children.get(order[index]) ?? []));
  const weights = new Map<string, number>(),
    leaves = new Map<string, number>();
  for (const id of order.toReversed()) {
    const list = children.get(id) ?? [];
    weights.set(
      id,
      1 +
        (incoming.get(id)?.collapsedCount ?? 0) +
        list.reduce((sum, child) => sum + weights.get(child)!, 0),
    );
    leaves.set(
      id,
      Math.max(
        1,
        list.reduce((sum, child) => sum + leaves.get(child)!, 0),
      ),
    );
  }
  const structural = new Set(
    order.filter(
      (id) =>
        !incoming.has(id) ||
        (children.get(id)?.length ?? 0) !== 1 ||
        byId.get(id)!.refs.some((ref) => ref.kind === "local" || ref.kind === "remote"),
    ),
  );
  const structuralParents = new Map<string, string>();
  const structuralChildren = new Map<string, string[]>();
  for (const id of structural) {
    let parent = incoming.get(id)?.source;
    while (parent && !structural.has(parent)) parent = incoming.get(parent)?.source;
    if (!parent) continue;
    structuralParents.set(id, parent);
    const list = structuralChildren.get(parent) ?? [];
    list.push(id);
    structuralChildren.set(parent, list);
  }
  const trunkOrder = order.filter((id) => trunk.has(id) && structural.has(id));
  const trunkHeight = Math.max(540, (trunkOrder.length - 1) * 85);
  const spans = new Map<string, number>();
  for (const id of order.toReversed().filter((id) => structural.has(id))) {
    const list = structuralChildren.get(id) ?? [];
    spans.set(
      id,
      list.length ? 85 + list.reduce((sum, child) => sum + spans.get(child)! + 40, -40) : 65,
    );
  }
  const boughs = trunkOrder.flatMap((id) =>
    (structuralChildren.get(id) ?? []).filter((child) => !trunk.has(child)),
  );
  const boughSides = new Map(boughs.map((id, index) => [id, index % 2 ? 1 : -1]));
  const boughOffsets = new Map<string, number>();
  const outside = new Map([
    [-1, 0],
    [1, 0],
  ]);
  // Higher sprouts occupy the inner lanes; older, lower sprouts stay outside
  // them. Every subtree owns a disjoint horizontal interval.
  for (const id of boughs.toReversed()) {
    const side = boughSides.get(id)!;
    boughOffsets.set(id, outside.get(side)! + 85);
    outside.set(side, outside.get(side)! + spans.get(id)! + 125);
  }
  const positioned = new Map<string, PositionedNode>();
  const tangents = new Map<string, Point>();
  const rootX = new Map<string, number>();
  let forestOffset = Math.max(...outside.values(), 0) + 180;
  for (const id of order.filter((id) => structural.has(id))) {
    const node = byId.get(id)!,
      parent = positioned.get(structuralParents.get(id) ?? "");
    const trunkIndex = trunkOrder.indexOf(id);
    let x = 0,
      y = 0,
      side = 1;
    if (!parent) {
      const rootIndex = roots.indexOf(id);
      side = rootIndex % 2 ? -1 : 1;
      x = rootIndex ? side * forestOffset : 0;
      if (rootIndex) forestOffset += spans.get(id)! + 180;
    } else if (trunk.has(id)) {
      const progress = trunkIndex / Math.max(1, trunkOrder.length - 1);
      x = 0;
      y = -progress * trunkHeight;
    } else {
      const sprout = trunk.has(parent.node.id);
      const siblings = (structuralChildren.get(parent.node.id) ?? []).filter(
        (child) => !trunk.has(child),
      );
      const index = siblings.indexOf(id);
      side = sprout ? boughSides.get(id)! : parent.side;
      x = sprout
        ? side * boughOffsets.get(id)!
        : parent.x +
          side *
            (85 +
              siblings.slice(0, index).reduce((sum, sibling) => sum + spans.get(sibling)! + 40, 0));
      const rise = sprout ? 205 : 185 + Math.min(55, leaves.get(parent.node.id)! * 5);
      y = parent.y - rise;
    }
    const refs = node.refs.filter((ref) => ref.kind === "local" || ref.kind === "remote");
    const preferred = refs.find((ref) => ref.kind === "local") ?? refs[0];
    const name = preferred ? preferred.name + (refs.length > 1 ? ` +${refs.length - 1}` : "") : "";
    const label = name.length > 38 ? `${name.slice(0, 35)}...` : name;
    positioned.set(id, {
      node,
      x,
      y,
      side,
      color: node.isHead ? "#2563eb" : "#6284ae",
      label,
      branchCommits: 0,
    });
    rootX.set(id, parent ? rootX.get(parent.node.id)! : Math.abs(x));
    const inherited = tangents.get(parent?.node.id ?? "") ?? { x: 0, y: -1 };
    const direction = parent ? normalize({ x: x - parent.x, y: y - parent.y }) : inherited;
    tangents.set(
      id,
      trunk.has(id)
        ? { x: 0, y: -1 }
        : !structuralChildren.get(id)?.length
          ? normalize({ x: side * (0.045 + branchVariation(id) * 0.035), y: -1 })
          : normalize({
              x: inherited.x * 0.45 + direction.x * 0.55,
              y: inherited.y * 0.45 + direction.y * 0.55,
            }),
    );
  }
  const curves = new Map<string, Cubic>();
  // Tag-only points subdivide existing wood; they must not stretch the trunk or
  // create a new branch merely because the tag filter was enabled.
  for (const id of structural) {
    const target = positioned.get(id)!;
    const sourceId = structuralParents.get(id);
    if (!sourceId) continue;
    const source = positioned.get(sourceId)!;
    const chain: string[] = [];
    let point = incoming.get(id)?.source;
    while (point && point !== sourceId) {
      chain.push(point);
      point = incoming.get(point)?.source;
    }
    chain.reverse();
    const points = [...chain, id];
    const lengths = points.map((pointId) => 1 + (incoming.get(pointId)?.collapsedCount ?? 0));
    const total = lengths.reduce((sum, length) => sum + length, 0);
    const cubic = controls(
      source,
      target,
      tangents.get(sourceId)!,
      tangents.get(id)!,
      branchVariation(sourceId),
    );
    let distance = 0,
      previous = 0;
    for (const [index, pointId] of points.entries()) {
      distance += lengths[index];
      const t = distance / total;
      const a = pointAt(cubic, previous),
        b = pointAt(cubic, t);
      const start = tangentAt(cubic, previous),
        end = tangentAt(cubic, t);
      const fraction = (t - previous) / 3;
      curves.set(incoming.get(pointId)!.id, {
        a,
        b,
        c: { x: a.x + start.x * fraction, y: a.y + start.y * fraction },
        d: { x: b.x - end.x * fraction, y: b.y - end.y * fraction },
      });
      previous = t;
      if (pointId === id) continue;
      const node = byId.get(pointId)!;
      rootX.set(pointId, rootX.get(sourceId)!);
      positioned.set(pointId, {
        node,
        ...b,
        side: target.side,
        label: "",
        color: "#6284ae",
        branchCommits: 0,
      });
    }
  }
  // Lift outward growth into an upward canopy. This affine projection on each
  // side preserves disjoint branches and tangent continuity, unlike per-node nudges.
  const canopyPoint = (point: Point, origin: number): Point => ({
    x: point.x * 0.78,
    y: (point.y - (Math.abs(point.x) - origin) * 0.55) * 0.94,
  });
  for (const item of positioned.values())
    Object.assign(item, canopyPoint(item, rootX.get(item.node.id)!));
  for (const edge of graph.edges) {
    const cubic = curves.get(edge.id)!;
    for (const key of ["a", "c", "d", "b"] as const)
      cubic[key] = canopyPoint(cubic[key], rootX.get(edge.source)!);
  }
  const tags: PositionedTag[] = [];
  const occupied: Box[] = [...positioned.values()].map((item) => ({
    x: item.x - 8,
    y: item.y - 8,
    width: 16,
    height: 16,
  }));
  for (const item of positioned.values()) {
    const refs = item.node.refs.filter((ref) => ref.kind === "tag");
    for (const [index, ref] of refs.entries()) {
      const width = 42;
      let candidate: Box = { x: 0, y: 0, width, height: 28 };
      let side = index % 2 ? -1 : 1;
      for (let attempt = 0; ; attempt++) {
        side = (index + attempt) % 2 ? -1 : 1;
        const distance = 16 + Math.floor((index + attempt) / 8) * (width + 16);
        candidate = {
          x: item.x + (side < 0 ? -distance - width : distance),
          y: item.y - 42 - ((index + attempt) % 4) * 40,
          width,
          height: 28,
        };
        if (occupied.every((other) => !overlaps(candidate, other))) break;
      }
      tags.push({ ...candidate, node: item.node, ref, side, anchorX: item.x, anchorY: item.y });
      occupied.push(candidate);
    }
  }
  const headPath = ancestry(
    graph,
    graph.nodes.filter((node) => node.isHead).map((node) => node.id),
  );
  const branchTips = new Map<string, string>();
  for (const id of order.toReversed()) {
    const node = byId.get(id)!;
    const list = children.get(id) ?? [];
    const child = list.find((childId) => trunk.has(childId)) ?? list[0];
    branchTips.set(
      id,
      node.refs.some((ref) => ref.kind === "local" || ref.kind === "remote")
        ? id
        : (branchTips.get(child ?? "") ?? id),
    );
  }
  const trunkDiameter = (id: string) => {
    const progress = Math.min(1, Math.max(0, -positioned.get(id)!.y / (trunkHeight * 0.94)));
    const carried = (children.get(id) ?? []).reduce((sum, child) => sum + weights.get(child)!, 0);
    return (
      Math.max(woodWidth(carried), 4.5 + 30 * (1 - progress) ** 1.2) + 10 * Math.exp(-progress * 16)
    );
  };
  const edges = graph.edges.map((edge): PositionedEdge => {
    const weight = weights.get(edge.target)!;
    const onTrunk = trunk.has(edge.source) && trunk.has(edge.target);
    const width = onTrunk ? trunkDiameter(edge.source) : woodWidth(weight + 1);
    const endWidth = onTrunk
      ? trunkDiameter(edge.target)
      : woodWidth(
          (children.get(edge.target) ?? []).reduce((sum, child) => sum + weights.get(child)!, 0),
        );
    const flare = (children.get(edge.source)?.length ?? 0) > 1 ? Math.min(7, width * 0.22) : 0;
    return {
      edge,
      ...curve(curves.get(edge.id)!, width, endWidth, flare),
      width: width + flare,
      endWidth,
      weight,
      color: headPath.edges.has(edge.id)
        ? "#2563eb"
        : trunk.has(edge.target)
          ? "#365f91"
          : "#7092b8",
      trunk: onTrunk,
      isHead: headPath.edges.has(edge.id),
      branchId: trunk.has(edge.target)
        ? (main?.node.id ?? edge.target)
        : branchTips.get(edge.target)!,
    };
  });
  const nodes = [...positioned.values()];
  for (const item of nodes) {
    const reachable = ancestry(history, [item.node.id]);
    const ids = new Set(reachable.nodes);
    for (const edge of history.edges)
      if (reachable.edges.has(edge.id)) for (const commit of edge.commits) ids.add(commit.id);
    item.branchCommits = ids.size;
  }
  const boxes = [
    ...nodes.map((node) => ({ x: node.x - 20, y: node.y - 20, width: 40, height: 60 })),
    ...tags,
  ];
  const minX = Math.min(0, ...boxes.map((box) => box.x)) - 30;
  const minY = Math.min(0, ...boxes.map((box) => box.y)) - 35;
  const maxX = Math.max(0, ...boxes.map((box) => box.x + box.width)) + 30;
  return {
    graph,
    nodes,
    edges,
    tags,
    mainBranch: main?.ref.name ?? null,
    bounds: { x: minX, y: minY, width: maxX - minX, height: -minY + 60 },
  };
}
