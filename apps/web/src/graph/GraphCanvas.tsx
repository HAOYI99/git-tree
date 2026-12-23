import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { Expand, Minus, Plus, RotateCcw } from "@template/ui/components/icons";
import { Button } from "@template/ui/components/button";
import type { GitGraph } from "@template/shared/graph";
import { ancestry, layoutGraph, type LayoutMode } from "./layout";

export type Selection = { kind: "node"; id: string } | { kind: "edge"; id: string };
type Props = {
  graph: GitGraph;
  mode: LayoutMode;
  query: string;
  selection: Selection | null;
  onSelect: (selection: Selection | null) => void;
  onHover: (selection: Selection | null) => void;
};
type View = { x: number; y: number; scale: number };

function edgeBadgeWidth(count: number) {
  return Math.max(24, String(count).length * 6 + 10);
}

export function GraphCanvas({ graph, mode, query, selection, onSelect, onHover }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ x: number; y: number; initial: View; moved: boolean } | null>(null);
  const viewRef = useRef<View>({ x: 0, y: 0, scale: 1 });
  const [view, setViewState] = useState<View>({ x: 0, y: 0, scale: 1 });
  const [size, setSize] = useState({ width: 1000, height: 700 });
  const [hover, setHover] = useState<Selection | null>(null);
  const layout = useMemo(() => layoutGraph(graph, mode), [graph, mode]);
  const active = hover ?? selection;
  const countEdges = useMemo(
    () =>
      new Set(
        layout.edges
          .filter(
            ({ edge }) =>
              edge.collapsedCount > 0 &&
              (view.scale >= 0.25 || (active?.kind === "edge" && active.id === edge.id)),
          )
          .map(({ edge }) => edge.id),
      ),
    [layout, view.scale, active],
  );
  const labels = useMemo(() => {
    const occupied = layout.edges
      .filter((item) => countEdges.has(item.edge.id))
      .map((item) => ({
        x: item.x * view.scale + view.x - edgeBadgeWidth(item.edge.collapsedCount) / 2,
        y: item.y * view.scale + view.y - 9,
        width: edgeBadgeWidth(item.edge.collapsedCount),
        height: 18,
      }));
    for (const item of layout.nodes) {
      const diameter = Math.max(8, Math.min(16, view.scale * 35));
      occupied.push({
        x: item.x * view.scale + view.x - diameter / 2,
        y: item.y * view.scale + view.y - diameter / 2,
        width: diameter,
        height: diameter,
      });
    }
    const graphObstacles = occupied.length;
    return layout.nodes
      .filter((item) => item.node.refs.length > 0 || view.scale > 0.65)
      .filter((item) => {
        const x = item.x * view.scale + view.x,
          y = item.y * view.scale + view.y;
        return x > -20 && x < size.width + 20 && y > -20 && y < size.height + 20;
      })
      .sort((a, b) => Number(b.node.isHead) - Number(a.node.isHead))
      .map((item) => {
        const x = item.x * view.scale + view.x,
          y = item.y * view.scale + view.y;
        const decorated = item.node.refs.some((ref) => ref.kind !== "head");
        const headWidth = item.node.isHead ? 46 : 0;
        const maxChars = Math.max(6, Math.floor((size.width - 44 - headWidth) / 7.25));
        const label =
          item.label.length > maxChars ? `${item.label.slice(0, maxChars - 3)}...` : item.label;
        const width = label.length * 7.25 + headWidth + 20;
        let box = {
          x: Math.max(12, Math.min(size.width - width - 12, x + 17)),
          y: Math.max(78, y - 14),
          width,
          height: 28,
        };
        let placed = false;
        for (let offset = 0; offset < size.height && !placed; offset += 34) {
          for (const direction of offset ? [-1, 1] : [1]) {
            for (const side of [x + 17, x - width - 17]) {
              const candidate = {
                ...box,
                x: Math.max(12, Math.min(size.width - width - 12, side)),
                y: Math.max(78, y - 14) + offset * direction,
              };
              if (candidate.y < 78 || candidate.y + candidate.height > size.height - 65) continue;
              if (
                occupied.every(
                  (other) =>
                    candidate.x >= other.x + other.width + 5 ||
                    candidate.x + candidate.width + 5 <= other.x ||
                    candidate.y >= other.y + other.height + 5 ||
                    candidate.y + candidate.height + 5 <= other.y,
                )
              ) {
                box = candidate;
                placed = true;
                break;
              }
            }
            if (!placed) {
              // On narrow canvases, readable labels take priority over background graph marks.
              for (const obstacles of [occupied, occupied.slice(graphObstacles)]) {
                if (placed) break;
                search: for (let top = 78; top + 28 <= size.height - 65; top += 34) {
                  for (let left = 12; left + width <= size.width - 12; left += 12) {
                    if (
                      obstacles.every(
                        (other) =>
                          left >= other.x + other.width + 5 ||
                          left + width + 5 <= other.x ||
                          top >= other.y + other.height + 5 ||
                          top + 28 + 5 <= other.y,
                      )
                    ) {
                      box = { ...box, x: left, y: top };
                      placed = true;
                      break search;
                    }
                  }
                }
              }
            }
            if (placed) break;
          }
        }
        occupied.push(box);
        return { ...item, label, screenX: x, screenY: y, box, decorated };
      });
  }, [layout, view, size, countEdges]);
  const setView = useCallback((next: View) => {
    viewRef.current = next;
    setViewState(next);
  }, []);
  const fit = useCallback(() => {
    const { bounds } = layout;
    const scale = Math.max(
      1e-12,
      Math.min(
        1.25,
        Math.max(100, size.width - 100) / bounds.width,
        Math.max(100, size.height - 130) / bounds.height,
      ),
    );
    setView({
      x: size.width / 2 - (bounds.x + bounds.width / 2) * scale,
      y: (size.height + 10) / 2 - (bounds.y + bounds.height / 2) * scale,
      scale,
    });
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
      const scale = Math.max(1e-12, Math.min(4, current.scale * Math.exp(-event.deltaY * 0.0015)));
      const ratio = scale / current.scale;
      setView({ x: x - (x - current.x) * ratio, y: y - (y - current.y) * ratio, scale });
    };
    svg.addEventListener("wheel", wheel, { passive: false });
    return () => svg.removeEventListener("wheel", wheel);
  }, [setView]);

  const highlights = useMemo(() => {
    if (active?.kind === "node") return ancestry(graph, [active.id]);
    if (active?.kind === "edge") {
      const edge = graph.edges.find((item) => item.id === active.id);
      if (edge) {
        const path = ancestry(graph, [edge.source]);
        path.nodes.add(edge.target);
        path.edges.add(edge.id);
        return path;
      }
    }
    const normalized = query.trim().toLowerCase();
    return normalized
      ? ancestry(
          graph,
          graph.nodes
            .filter(
              (node) =>
                node.refs.some((ref) => ref.name.toLowerCase().includes(normalized)) ||
                node.id.startsWith(normalized),
            )
            .map((node) => node.id),
        )
      : null;
  }, [active, graph, query]);
  const handleHover = (value: Selection | null) => {
    setHover(value);
    onHover(value);
  };
  const zoomBy = (factor: number) => {
    const current = viewRef.current;
    const scale = Math.max(1e-12, Math.min(4, current.scale * factor));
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
  const pointerUp = () => {
    if (drag.current && !drag.current.moved) onSelect(null);
    drag.current = null;
  };
  return (
    <div className="graph-canvas" ref={containerRef}>
      <div className="canvas-heading">
        <span className="eyebrow">REPOSITORY GRAPH</span>
        <p>Solid branches. Dashed merge connections.</p>
      </div>
      <div className="canvas-coordinate">
        <span className="live-dot" /> {graph.nodes.length} topology nodes <span>/</span>{" "}
        {mode === "radial" ? "RADIAL" : "HORIZONTAL"}
      </div>
      <svg
        ref={svgRef}
        className="graph-svg"
        width={size.width}
        height={size.height}
        aria-label={`${mode} Git branch graph. Use Tab to select nodes and edges.`}
        onPointerDown={pointerDown}
        onPointerMove={pointerMove}
        onPointerUp={pointerUp}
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
          <pattern id="canvas-dots" width="24" height="24" patternUnits="userSpaceOnUse">
            <circle cx="1" cy="1" r="0.7" fill="var(--graph-dot)" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#canvas-dots)" opacity=".55" />
        <g transform={`translate(${view.x},${view.y}) scale(${view.scale})`}>
          {mode === "radial" && graph.nodes.length > 1
            ? [1, 2, 3, 4].map((ring) => (
                <circle
                  key={ring}
                  r={ring * 150}
                  fill="none"
                  stroke="var(--border)"
                  strokeDasharray="3 9"
                  opacity=".5"
                />
              ))
            : null}
          {layout.edges.map(({ edge, path, color, x, y, secondary }) => {
            const dim = highlights && !highlights.edges.has(edge.id);
            return (
              <g key={edge.id} className="graph-element" opacity={dim ? 0.11 : 1}>
                <path
                  d={path}
                  fill="none"
                  stroke={secondary && !highlights ? "var(--graph-merge-link)" : color}
                  strokeWidth={secondary ? 1 : 2 + Math.min(1, edge.collapsedCount / 25)}
                  strokeDasharray={secondary ? "4 5" : undefined}
                  vectorEffect="non-scaling-stroke"
                  opacity={secondary ? (highlights ? 0.7 : 0.3) : 0.85}
                />
                <path
                  d={path}
                  className="edge-hit"
                  fill="none"
                  stroke="transparent"
                  strokeWidth="20"
                  vectorEffect="non-scaling-stroke"
                  data-interactive="true"
                  tabIndex={0}
                  role="button"
                  aria-label={`${edge.collapsedCount} hidden commits, ${edge.source.slice(0, 7)} to ${edge.target.slice(0, 7)}`}
                  onMouseEnter={() => handleHover({ kind: "edge", id: edge.id })}
                  onMouseLeave={() => handleHover(null)}
                  onFocus={() => handleHover({ kind: "edge", id: edge.id })}
                  onBlur={() => handleHover(null)}
                  onClick={() => onSelect({ kind: "edge", id: edge.id })}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      onSelect({ kind: "edge", id: edge.id });
                    }
                  }}
                />
                {countEdges.has(edge.id) ? (
                  <g
                    transform={`translate(${x},${y}) scale(${1 / view.scale})`}
                    pointerEvents="none"
                  >
                    <rect
                      x={-edgeBadgeWidth(edge.collapsedCount) / 2}
                      y="-8"
                      width={edgeBadgeWidth(edge.collapsedCount)}
                      height="16"
                      rx="4"
                      fill="var(--card)"
                      stroke="var(--graph-badge-border)"
                    />
                    <text className="edge-count" textAnchor="middle" dy="3">
                      {edge.collapsedCount}
                    </text>
                  </g>
                ) : null}
              </g>
            );
          })}
          {layout.nodes.map(({ node, x, y, color, label }) => {
            const dim = highlights && !highlights.nodes.has(node.id);
            const selected = selection?.kind === "node" && selection.id === node.id;
            return (
              <g
                key={node.id}
                transform={`translate(${x},${y}) scale(${1 / view.scale})`}
                className="graph-element node-group"
                opacity={dim ? 0.15 : 1}
              >
                {node.isHead ? (
                  <>
                    <circle r="16" fill={color} opacity=".08" />
                    <circle r="12" stroke={color} opacity=".25" fill="none" />
                  </>
                ) : null}
                {selected ? (
                  <circle r="17" fill="none" stroke={color} strokeDasharray="3 3" />
                ) : null}
                <g
                  data-interactive="true"
                  tabIndex={0}
                  role="button"
                  aria-label={`${node.kind}: ${label}${node.isHead ? ", HEAD" : ""}`}
                  onMouseEnter={() => handleHover({ kind: "node", id: node.id })}
                  onMouseLeave={() => handleHover(null)}
                  onFocus={() => handleHover({ kind: "node", id: node.id })}
                  onBlur={() => handleHover(null)}
                  onClick={() => onSelect({ kind: "node", id: node.id })}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      onSelect({ kind: "node", id: node.id });
                    }
                  }}
                >
                  <circle r="13" fill="transparent" />
                  <g transform={`scale(${Math.min(1, Math.max(0.5, view.scale * 3))})`}>
                    {node.kind === "merge" ? (
                      <rect
                        x="-5"
                        y="-5"
                        width="10"
                        height="10"
                        rx="2"
                        transform="rotate(45)"
                        fill="var(--card)"
                        stroke={color}
                        strokeWidth="2"
                      />
                    ) : node.kind === "fork" ? (
                      <>
                        <circle r="6" fill="var(--card)" stroke={color} strokeWidth="2" />
                        <circle r="2" fill={color} />
                      </>
                    ) : node.kind === "root" ? (
                      <>
                        <rect
                          x="-5"
                          y="-5"
                          width="10"
                          height="10"
                          rx="2"
                          fill="var(--graph-root)"
                        />
                        <circle r="1.5" fill="var(--card)" />
                      </>
                    ) : (
                      <circle
                        r="5"
                        fill={node.isHead ? color : "var(--card)"}
                        stroke={color}
                        strokeWidth="2"
                      />
                    )}
                  </g>
                  <title>
                    {node.refs.map((ref) => ref.name).join(", ") || node.id}
                    {"\n"}
                    {node.message}
                  </title>
                </g>
              </g>
            );
          })}
        </g>
        <g>
          {labels.map(({ node, color, label, box, screenX, screenY, decorated }) => {
            const dim = highlights && !highlights.nodes.has(node.id);
            return (
              <g key={node.id} className="graph-element screen-label" opacity={dim ? 0.15 : 1}>
                <path
                  d={`M${screenX},${screenY} L${box.x > screenX ? box.x - 3 : box.x + box.width + 3},${Math.max(box.y + 6, Math.min(box.y + box.height - 6, screenY))}`}
                  fill="none"
                  stroke={color}
                  opacity=".3"
                  pointerEvents="none"
                />
                <g
                  transform={`translate(${box.x},${box.y})`}
                  data-interactive="true"
                  className="clickable-label"
                  role="button"
                  tabIndex={-1}
                  aria-label={`Inspect ${label}`}
                  onMouseEnter={() => handleHover({ kind: "node", id: node.id })}
                  onMouseLeave={() => handleHover(null)}
                  onClick={() => onSelect({ kind: "node", id: node.id })}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      onSelect({ kind: "node", id: node.id });
                    }
                  }}
                >
                  {decorated ? (
                    <rect
                      width={box.width}
                      height="28"
                      rx="5"
                      fill={node.isHead ? "var(--secondary)" : "var(--card)"}
                      stroke={color}
                      strokeOpacity={node.isHead ? 0.6 : 0.3}
                    />
                  ) : null}
                  <text
                    x="9"
                    y="18"
                    className={decorated ? "node-label" : "node-hash"}
                    fill={
                      decorated
                        ? node.isHead
                          ? "var(--primary)"
                          : "var(--foreground)"
                        : "var(--muted-foreground)"
                    }
                  >
                    {label}
                  </text>
                  {node.isHead ? (
                    <g transform={`translate(${box.width - 41},5)`}>
                      <rect width="34" height="18" rx="4" fill={color} />
                      <text x="17" y="12" textAnchor="middle" className="head-label">
                        HEAD
                      </text>
                    </g>
                  ) : null}
                </g>
              </g>
            );
          })}
        </g>
      </svg>
      {!graph.nodes.length ? (
        <div className="graph-empty">
          <h3>A fresh start.</h3>
          <p>This repository has no commits yet. Make your first commit, then refresh.</p>
        </div>
      ) : null}
      <div className="canvas-bottom">
        <div className="canvas-hint">
          <span className="mouse-icon" /> Scroll to zoom <span>·</span> Drag to explore{" "}
          <span>·</span> Select to inspect
        </div>
        <div className="zoom-controls">
          <Button variant="ghost" size="icon" aria-label="Zoom out" onClick={() => zoomBy(1 / 1.2)}>
            <Minus />
          </Button>
          <span>{Math.round(view.scale * 100)}%</span>
          <Button variant="ghost" size="icon" aria-label="Zoom in" onClick={() => zoomBy(1.2)}>
            <Plus />
          </Button>
          <i />
          <Button variant="ghost" size="icon" aria-label="Fit to screen" onClick={fit}>
            <Expand />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Reset view" onClick={fit}>
            <RotateCcw />
          </Button>
        </div>
      </div>
    </div>
  );
}
