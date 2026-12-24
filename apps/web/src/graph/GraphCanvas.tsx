import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { Expand, Minus, Plus } from "@template/ui/components/icons";
import { Button } from "@template/ui/components/button";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@template/ui/components/tooltip";
import { ancestry, type GraphLayout } from "./layout";

export type Selection = { kind: "node"; id: string } | { kind: "edge"; id: string };
type Props = {
  layout: GraphLayout;
  query: string;
  selection: Selection | null;
  onSelect: (selection: Selection | null) => void;
  onHover: (selection: Selection | null) => void;
};
type View = { x: number; y: number; scale: number };
type Preview = {
  value: Selection;
  x: number;
  y: number;
  tag?: string;
  edgeId?: string;
  key: string;
};

export function GraphCanvas({ layout, query, selection, onSelect, onHover }: Props) {
  const graph = layout.graph;
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ x: number; y: number; initial: View; moved: boolean } | null>(null);
  const viewRef = useRef<View>({ x: 0, y: 0, scale: 1 });
  const [view, setViewState] = useState<View>({ x: 0, y: 0, scale: 1 });
  const [size, setSize] = useState({ width: 1000, height: 700 });
  const [preview, setPreview] = useState<Preview | null>(null);
  const hover = preview?.value ?? null;
  const glowId = useId();
  const leafGradientId = `${glowId}-leaf`;
  const active = hover ?? selection;
  const previewNode =
    hover?.kind === "node" ? layout.nodes.find((item) => item.node.id === hover.id) : null;
  const previewEdge = graph.edges.find(
    (edge) => edge.id === (hover?.kind === "edge" ? hover.id : preview?.edgeId),
  );
  const previewName =
    preview?.tag ??
    previewNode?.node.refs.find((ref) => ref.kind === "local")?.name ??
    previewNode?.node.refs.find((ref) => ref.kind === "remote")?.name ??
    (previewNode?.node.kind === "root" ? "Initial commit" : "Commit");
  const highlights = useMemo(() => {
    if (active?.kind === "node") return ancestry(graph, [active.id]);
    if (active?.kind === "edge") {
      const edge = graph.edges.find((item) => item.id === active.id);
      if (edge) return ancestry(graph, [edge.target]);
    }
    const text = query.trim().toLowerCase();
    return text
      ? ancestry(
          graph,
          graph.nodes
            .filter(
              (node) =>
                node.id.startsWith(text) ||
                node.refs.some((ref) => ref.name.toLowerCase().includes(text)),
            )
            .map((node) => node.id),
        )
      : null;
  }, [active, graph, query]);
  const setView = useCallback((next: View) => {
    viewRef.current = next;
    setViewState(next);
  }, []);
  const fit = useCallback(() => {
    const { bounds } = layout;
    const halfWidth = Math.max(Math.abs(bounds.x), Math.abs(bounds.x + bounds.width), 120);
    const scale = Math.max(
      0.001,
      Math.min(
        1.2,
        Math.max(90, size.width - 80) / (halfWidth * 2),
        Math.max(90, size.height - 185) / Math.max(200, -bounds.y),
      ),
    );
    setView({ x: size.width / 2, y: size.height - 85, scale });
  }, [layout, size, setView]);
  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) =>
      setSize({ width: entry.contentRect.width, height: entry.contentRect.height }),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const frame = requestAnimationFrame(fit);
    return () => cancelAnimationFrame(frame);
  }, [fit]);
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = svg.getBoundingClientRect();
      const x = event.clientX - rect.left,
        y = event.clientY - rect.top;
      const current = viewRef.current;
      const scale = Math.max(0.01, Math.min(4, current.scale * Math.exp(-event.deltaY * 0.0015)));
      const ratio = scale / current.scale;
      setView({ x: x - (x - current.x) * ratio, y: y - (y - current.y) * ratio, scale });
    };
    svg.addEventListener("wheel", wheel, { passive: false });
    return () => svg.removeEventListener("wheel", wheel);
  }, [setView]);
  const handleHover = (value: Selection | null) => {
    if (!value) setPreview(null);
    onHover(value);
  };
  const closePreview = () => handleHover(null);
  const openPreview = (
    value: Selection,
    event:
      | React.MouseEvent<SVGElement>
      | React.FocusEvent<SVGElement>
      | React.KeyboardEvent<SVGElement>,
    detail?: Pick<Preview, "tag" | "edgeId">,
  ) => {
    const container = containerRef.current!.getBoundingClientRect();
    const target = event.currentTarget.getBoundingClientRect();
    setPreview({
      value,
      ...detail,
      key: `${value.kind}:${value.id}:${detail?.tag ?? detail?.edgeId ?? ""}`,
      x: ("clientX" in event ? event.clientX : target.x + target.width / 2) - container.x,
      y: ("clientY" in event ? event.clientY : target.y + target.height / 2) - container.y,
    });
    onHover(value);
  };
  const zoomBy = (factor: number) => {
    const current = viewRef.current,
      scale = Math.max(0.01, Math.min(4, current.scale * factor));
    const ratio = scale / current.scale;
    setView({
      x: size.width / 2 - (size.width / 2 - current.x) * ratio,
      y: size.height / 2 - (size.height / 2 - current.y) * ratio,
      scale,
    });
  };
  const pointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (event.button !== 0 || (event.target as Element).closest("[data-interactive]")) return;
    drag.current = { x: event.clientX, y: event.clientY, initial: viewRef.current, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const pointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!drag.current) return;
    const dx = event.clientX - drag.current.x,
      dy = event.clientY - drag.current.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) drag.current.moved = true;
    setView({
      ...drag.current.initial,
      x: drag.current.initial.x + dx,
      y: drag.current.initial.y + dy,
    });
  };
  const events = (value: Selection, detail?: Pick<Preview, "tag" | "edgeId">) => ({
    "data-interactive": true,
    role: "button",
    tabIndex: 0,
    "aria-describedby":
      preview?.key === `${value.kind}:${value.id}:${detail?.tag ?? detail?.edgeId ?? ""}`
        ? `${glowId}-tooltip`
        : undefined,
    onMouseEnter: (event: React.MouseEvent<SVGElement>) => openPreview(value, event, detail),
    onMouseLeave: (event: React.MouseEvent<SVGElement>) => {
      if (event.currentTarget !== document.activeElement) closePreview();
    },
    onFocus: (event: React.FocusEvent<SVGElement>) => openPreview(value, event, detail),
    onBlur: () => closePreview(),
    onClick: (event: React.MouseEvent<SVGElement>) => {
      onSelect(detail?.edgeId ? { kind: "edge", id: detail.edgeId } : value);
      openPreview(value, event, detail);
    },
    onKeyDown: (event: React.KeyboardEvent<SVGElement>) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        onSelect(detail?.edgeId ? { kind: "edge", id: detail.edgeId } : value);
        openPreview(value, event, detail);
      }
    },
  });
  return (
    <TooltipProvider>
      <Tooltip
        open={!!preview}
        onOpenChange={(open) => {
          if (!open) handleHover(null);
        }}
      >
        <div className="graph-canvas organic-canvas" ref={containerRef}>
          <TooltipTrigger
            render={
              <span
                aria-hidden
                style={{
                  position: "absolute",
                  left: preview?.x ?? 0,
                  top: preview?.y ?? 0,
                  width: 1,
                  height: 1,
                  pointerEvents: "none",
                }}
              />
            }
            tabIndex={-1}
          />
          <div className="canvas-heading">
            <span className="eyebrow">YOUR REPOSITORY, GROWING</span>
            <p>
              {layout.mainBranch ? `${layout.mainBranch} trunk` : "Named branch history"} · thicker
              wood, more commits
            </p>
          </div>
          <div className="canvas-coordinate">
            <span className="live-dot" /> BOTTOM-UP TREE
          </div>
          <svg
            ref={svgRef}
            className="graph-svg"
            width={size.width}
            height={size.height}
            aria-label="Bottom-up organic Git tree. Root at bottom center. Use Tab to inspect branches and tag leaves."
            onPointerDown={pointerDown}
            onPointerMove={pointerMove}
            onPointerUp={() => {
              if (drag.current && !drag.current.moved) {
                onSelect(null);
                handleHover(null);
              }
              drag.current = null;
            }}
            onPointerCancel={() => {
              drag.current = null;
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                onSelect(null);
                handleHover(null);
              }
              if (event.target !== event.currentTarget) return;
              if (event.key === "+" || event.key === "=") zoomBy(1.2);
              if (event.key === "-") zoomBy(1 / 1.2);
              if (event.key === "0") fit();
            }}
            tabIndex={0}
          >
            <defs>
              <linearGradient id={leafGradientId} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#dcefe1" />
                <stop offset="1" stopColor="#88b6a2" />
              </linearGradient>
              <filter id={glowId} x="-100%" y="-20%" width="300%" height="150%">
                <feGaussianBlur stdDeviation="7" />
              </filter>
            </defs>
            <g
              className="tree-world"
              transform={`translate(${view.x},${view.y}) scale(${view.scale})`}
            >
              {layout.nodes
                .filter((item) => item.node.kind === "root")
                .map((item) => (
                  <g
                    key={item.node.id}
                    transform={`translate(${item.x},${item.y})`}
                    pointerEvents="none"
                  >
                    <ellipse cy="9" rx="54" ry="7" fill="#365f91" opacity=".06" />
                    <path
                      d="M-28,7 Q-11,6 0,-12 Q9,5 28,7 Q10,10 0,5 Q-11,10 -28,7Z"
                      fill="#365f91"
                    />
                  </g>
                ))}
              {layout.edges.map(({ edge, path, woodPath, color, isHead, weight, branchId }) => {
                const dim = highlights && !highlights.edges.has(edge.id);
                const branch = layout.nodes.find((item) => item.node.id === branchId);
                const inspectBranch = { kind: "node" as const, id: branchId };
                return (
                  <g
                    key={edge.id}
                    className="graph-element tree-segment"
                    opacity={dim ? 0.12 : 1}
                    data-source={edge.source}
                    data-target={edge.target}
                    data-weight={weight}
                  >
                    {isHead ? (
                      <path
                        d={woodPath}
                        fill={color}
                        opacity=".22"
                        filter={`url(#${glowId})`}
                        pointerEvents="none"
                      />
                    ) : null}
                    <path
                      className="tree-wood"
                      d={woodPath}
                      fill={color}
                      opacity={isHead ? 1 : 0.88}
                    />
                    <path
                      d={path}
                      fill="none"
                      stroke="#ffffff"
                      strokeOpacity=".2"
                      strokeWidth="1.2"
                      pointerEvents="none"
                    />
                    <path
                      {...events(inspectBranch, { edgeId: edge.id })}
                      className="edge-hit"
                      d={path}
                      fill="none"
                      stroke="transparent"
                      strokeWidth="20"
                      vectorEffect="non-scaling-stroke"
                      aria-label={`${branch?.label || "Tree segment"}: ${edge.collapsedCount} folded commits`}
                    />
                  </g>
                );
              })}
              {layout.nodes.map((item) => {
                const { node, x, y, label } = item;
                const dim = highlights && !highlights.nodes.has(node.id);
                const selected = selection?.kind === "node" && selection.id === node.id;
                const isBranchTip = Boolean(label) || node.isHead;
                const budRadius =
                  node.kind === "root" ? 6 : isBranchTip ? Math.max(4.5, 4 / view.scale) : 2.5;
                return (
                  <g
                    key={node.id}
                    className="graph-element tree-joint"
                    data-commit={node.id}
                    data-root={node.kind === "root" || undefined}
                    opacity={dim ? 0.15 : 1}
                  >
                    <g
                      {...events({ kind: "node", id: node.id })}
                      transform={`translate(${x},${y})`}
                      aria-label={`${label || node.kind}${node.isHead ? ", HEAD" : ""}: ${item.branchCommits} commits`}
                    >
                      <circle r="13" fill="transparent" />
                      <circle
                        r={budRadius + (isBranchTip ? 1 : 0)}
                        fill={isBranchTip ? "#ffffff" : "#fcfdff"}
                        opacity={isBranchTip ? 0.9 : 1}
                        pointerEvents="none"
                      />
                      <circle
                        r={budRadius}
                        fill={node.isHead ? "#2563eb" : "#fcfdff"}
                        stroke={node.isHead ? "#1d4ed8" : "#6284ae"}
                        strokeWidth={selected ? 2 : isBranchTip ? 1.25 : 1.5}
                        vectorEffect="non-scaling-stroke"
                      />
                      {isBranchTip && !node.isHead ? (
                        <circle
                          cx={-budRadius * 0.3}
                          cy={-budRadius * 0.3}
                          r={Math.max(0.5, budRadius * 0.2)}
                          fill="#ffffff"
                          opacity=".9"
                          pointerEvents="none"
                        />
                      ) : null}
                      {node.isHead || selected ? (
                        <circle
                          r={Math.max(budRadius + 3, 8 / view.scale)}
                          stroke="#2563eb"
                          strokeOpacity={node.isHead ? ".22" : ".35"}
                          strokeWidth={selected ? 1.5 : 1.2}
                          fill="none"
                          vectorEffect="non-scaling-stroke"
                          pointerEvents="none"
                        />
                      ) : null}
                    </g>
                  </g>
                );
              })}
              {layout.tags.map((leaf) => {
                const dim = highlights && !highlights.nodes.has(leaf.node.id);
                const tipX = leaf.side < 0 ? leaf.x + leaf.width - 1 : leaf.x + 1;
                return (
                  <g
                    key={`${leaf.node.id}:${leaf.ref.name}`}
                    className="graph-element tag-leaf"
                    data-tag={leaf.ref.name}
                    data-commit={leaf.node.id}
                    opacity={dim ? 0.15 : 1}
                  >
                    <path
                      d={`M${leaf.anchorX},${leaf.anchorY} Q${tipX},${leaf.anchorY - 12} ${tipX},${leaf.y + leaf.height - 1}`}
                      fill="none"
                      stroke="#86a98d"
                      strokeWidth="1.5"
                    />
                    <g
                      {...events({ kind: "node", id: leaf.node.id }, { tag: leaf.ref.name })}
                      transform={`translate(${leaf.x},${leaf.y})`}
                      className="tag-leaf-badge"
                      aria-label={`Tag ${leaf.ref.name}: ${leaf.node.id}`}
                    >
                      <rect width={leaf.width} height={leaf.height} fill="transparent" />
                      <g
                        transform={
                          leaf.side < 0 ? `translate(${leaf.width},0) scale(-1,1)` : undefined
                        }
                      >
                        <path
                          className="leaf-blade"
                          d="M1 27 C1 9 15 -2 41 1 C43 19 25 32 1 27Z"
                          fill={`url(#${leafGradientId})`}
                          stroke="#669982"
                          strokeWidth="1.2"
                        />
                        <path
                          d="M2 26 Q21 15 39 3 M12 19 Q10 13 12 9 M21 13 Q20 7 24 5 M12 19 Q20 24 27 21 M21 13 Q29 18 34 14"
                          stroke="#72a389"
                          strokeWidth=".9"
                          fill="none"
                          pointerEvents="none"
                        />
                      </g>
                    </g>
                  </g>
                );
              })}
            </g>
          </svg>
          {!graph.nodes.length ? (
            <div className="graph-empty">
              <h3>No named branch history</h3>
              <p>Open a repository with branches, or change the history filters.</p>
            </div>
          ) : null}
          <TooltipContent
            id={`${glowId}-tooltip`}
            role="tooltip"
            className="max-w-64 pointer-events-none"
            side="top"
            sideOffset={12}
          >
            <div className="flex flex-col gap-1">
              <strong className="break-words">
                {previewName}
                {previewNode?.node.isHead ? " · HEAD" : ""}
              </strong>
              {previewNode ? (
                <span>{previewNode.branchCommits.toLocaleString()} commits</span>
              ) : null}
              {previewEdge ? (
                <span>{previewEdge.collapsedCount.toLocaleString()} folded in this segment</span>
              ) : null}
              {preview?.tag && previewNode ? (
                <span>
                  {previewNode.node.id.slice(0, 7)} ·{" "}
                  {new Date(previewNode.node.date).toLocaleDateString()}
                </span>
              ) : null}
            </div>
          </TooltipContent>
          <div className="canvas-bottom">
            <div className="canvas-hint">
              <span className="mouse-icon" /> Scroll to zoom <span>·</span> Drag to explore
              <span>·</span> Hover for details
            </div>
            <div className="zoom-controls">
              <Button
                variant="ghost"
                size="icon"
                aria-label="Zoom out"
                onClick={() => zoomBy(1 / 1.2)}
              >
                <Minus />
              </Button>
              <span>{Math.round(view.scale * 100)}%</span>
              <Button variant="ghost" size="icon" aria-label="Zoom in" onClick={() => zoomBy(1.2)}>
                <Plus />
              </Button>
              <i />
              <Button variant="ghost" size="sm" aria-label="Fit Tree" onClick={fit}>
                <Expand data-icon="inline-start" />
                Fit Tree
              </Button>
            </div>
          </div>
        </div>
      </Tooltip>
    </TooltipProvider>
  );
}
