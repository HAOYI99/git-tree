import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Command,
  Copy,
  FolderGit2,
  GitBranch,
  GitCommitHorizontal,
  GitFork,
  GitMerge,
  Globe2,
  Layers3,
  LoaderCircle,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Tag,
  Trees,
  X,
} from "@template/ui/components/icons";
import { Button } from "@template/ui/components/button";
import { Badge } from "@template/ui/components/badge";
import { Input } from "@template/ui/components/input";
import type { GitCommit, GitGraph, GitRef, GraphEdge, GraphNode } from "@template/shared/graph";
import { GraphCanvas, type Selection } from "./graph/GraphCanvas";
import { createDemoGraph } from "./graph/demo";
import {
  branchScopeLabels,
  filterGraph,
  layoutGraph,
  refColor,
  type BranchScope,
} from "./graph/layout";

async function fetchGraph(signal: AbortSignal, repositoryPath = ""): Promise<GitGraph> {
  const search = repositoryPath
    ? `?${new URLSearchParams({ repo: repositoryPath }).toString()}`
    : "";
  const response = await fetch(`/api/graph${search}`, { signal });
  if (!response.ok) {
    const body = await response.text();
    let message = body;
    try {
      message = (JSON.parse(body) as { error?: string }).error || body;
    } catch {
      /* Preserve non-JSON server errors. */
    }
    throw new Error(message || `Repository request failed (${response.status})`);
  }
  return response.json();
}

function subject(commit: GitCommit) {
  return commit.message.split("\n")[0];
}
function formatDate(date: string) {
  return new Date(date).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export function App() {
  const queryClient = useQueryClient();
  const [repositoryPath, setRepositoryPath] = useState(
    () => new URLSearchParams(window.location.search).get("repo") ?? "",
  );
  const [draftPath, setDraftPath] = useState("");
  const [openingRepository, setOpeningRepository] = useState(false);
  const [repositoryError, setRepositoryError] = useState("");
  const [demo, setDemo] = useState(false);
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [branchScope, setBranchScope] = useState<BranchScope>("local");
  const [showTags, setShowTags] = useState(false);
  const [hideMerged, setHideMerged] = useState(false);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [hover, setHover] = useState<Selection | null>(null);
  const [sidebar, setSidebar] = useState(() => window.matchMedia("(min-width: 601px)").matches);
  const [filters, setFilters] = useState(false);
  const [repoInfo, setRepoInfo] = useState(false);
  const [help, setHelp] = useState(false);
  const [copyStatus, setCopyStatus] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const helpRef = useRef<HTMLDialogElement>(null);
  const repositoryRef = useRef<HTMLDialogElement>(null);
  const repositoryRequest = useRef<AbortController | null>(null);
  useEffect(() => {
    const dialog = repositoryRef.current;
    if (!repoInfo || !dialog) return;
    dialog.showModal();
    const input = dialog.querySelector("input");
    input?.focus();
    input?.select();
    return () => {
      dialog.close();
      repositoryRequest.current?.abort();
    };
  }, [repoInfo]);
  useEffect(() => {
    const dialog = helpRef.current;
    if (!help || !dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, [help]);
  const result = useQuery({
    queryKey: ["git-graph", repositoryPath],
    queryFn: ({ signal }) => fetchGraph(signal, repositoryPath),
    retry: false,
  });
  const demoGraph = useMemo(() => createDemoGraph(), []);
  const graph = demo ? demoGraph : result.data;
  const tree = useMemo(
    () => (graph ? layoutGraph(filterGraph(graph, branchScope, showTags, hideMerged)) : null),
    [graph, branchScope, showTags, hideMerged],
  );
  const filtered = tree?.graph ?? null;
  const stats = filtered?.stats;
  const branchCount = (stats?.branches ?? 0) + (stats?.remoteBranches ?? 0);
  const refs = useMemo(
    () =>
      filtered?.nodes.flatMap((node) =>
        node.refs.filter((ref) => ref.kind !== "head").map((ref) => ({ ...ref, node })),
      ) ?? [],
    [filtered],
  );
  const localRefs = refs.filter((ref) => ref.kind === "local");
  const remoteRefs = refs.filter((ref) => ref.kind === "remote");
  const tagRefs = refs.filter((ref) => ref.kind === "tag");
  const currentBranch = graph?.stats.headBranch;
  const active = hover ?? selection;
  const activeNode =
    active?.kind === "node" ? filtered?.nodes.find((node) => node.id === active.id) : null;
  const activeEdge =
    active?.kind === "edge" ? filtered?.edges.find((edge) => edge.id === active.id) : null;
  const head = filtered?.nodes.find((node) => node.isHead);
  const searchMatches = refs.filter((ref) =>
    ref.name.toLowerCase().includes(deferredQuery.trim().toLowerCase()),
  );
  const hiddenPercent = stats?.totalCommits
    ? Math.round((stats.hiddenCommits / stats.totalCommits) * 100)
    : 0;
  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopyStatus("Copied to clipboard");
    } catch (error) {
      setCopyStatus(
        `Could not copy: ${error instanceof Error ? error.message : "clipboard unavailable"}`,
      );
    }
  };
  const select = (value: Selection | null) => {
    setSelection(value);
    setHover(null);
    if (value && window.innerWidth <= 600) setSidebar(false);
  };
  const changeSource = () => {
    setDemo(!demo);
    select(null);
    setQuery("");
  };
  const openRepository = () => {
    setDraftPath(result.data?.stats.path ?? repositoryPath);
    setRepositoryError("");
    setOpeningRepository(false);
    setRepoInfo(true);
  };
  const closeRepository = () => {
    repositoryRequest.current?.abort();
    setRepoInfo(false);
    setOpeningRepository(false);
  };
  const loadRepository = async () => {
    const path = draftPath.trim();
    if (!path || openingRepository) return;
    const controller = new AbortController();
    repositoryRequest.current = controller;
    setOpeningRepository(true);
    setRepositoryError("");
    try {
      const next = await fetchGraph(controller.signal, path);
      if (controller.signal.aborted) return;
      queryClient.setQueryData(["git-graph", path], next);
      setRepositoryPath(path);
      const url = new URL(window.location.href);
      url.searchParams.set("repo", path);
      window.history.replaceState(null, "", url);
      setDemo(false);
      setQuery("");
      select(null);
      closeRepository();
    } catch (error) {
      if (!controller.signal.aborted) {
        setRepositoryError(error instanceof Error ? error.message : "Could not open repository.");
      }
    } finally {
      if (!controller.signal.aborted) setOpeningRepository(false);
    }
  };
  const changeBranchScope = (value: BranchScope) => {
    setBranchScope(value);
    select(null);
  };
  const toggleRemoteBranches = (value: boolean) => {
    setBranchScope(value ? "both" : "local");
    select(null);
  };
  const toggleTags = (value: boolean) => {
    setShowTags(value);
    select(null);
  };

  return (
    <div
      className="app-shell"
      onKeyDown={(event) => {
        if (repoInfo || help) return;
        if (
          ((event.metaKey || event.ctrlKey) && event.key === "k") ||
          (event.key === "/" && !(event.target instanceof HTMLInputElement))
        ) {
          event.preventDefault();
          setSidebar(true);
          requestAnimationFrame(() => searchRef.current?.focus());
        }
        if (event.key === "Escape") {
          setHelp(false);
          setFilters(false);
          select(null);
        }
      }}
    >
      <header className="app-header">
        <a className="brand" href="/" aria-label="Git tree home">
          <span className="brand-mark">
            <GitBranch size={21} strokeWidth={1.8} />
          </span>
          <span>
            Git <span className="brand-light">tree</span>
          </span>
        </a>
        <div className="header-divider" />
        <div className="repository-picker">
          <button
            className="repository-button"
            aria-haspopup="dialog"
            title={demo ? "Illustrative demo repository" : graph?.stats.path}
            onClick={openRepository}
          >
            <FolderGit2 size={16} />
            <span>{graph?.stats.repository ?? "Local repository"}</span>
            <ChevronDown size={13} />
          </button>
        </div>
        <Badge variant="outline">
          <span className="live-dot" />
          {demo ? "Demo" : "Local"}
        </Badge>
        <div className="header-spacer" />
        <span className="read-only">
          <span className="live-dot" />
          Read-only
        </span>
        <Button
          className="open-repository-button"
          aria-label="Open repository"
          onClick={openRepository}
        >
          <FolderGit2 data-icon="inline-start" />
          <span>Open repository</span>
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label="About Git tree"
          onClick={() => setHelp(true)}
        >
          <CircleHelp />
        </Button>
      </header>

      <div className="workspace">
        {sidebar ? (
          <aside className="sidebar">
            <div className="sidebar-top">
              <span className="eyebrow">WORKSPACE</span>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Collapse sidebar"
                onClick={() => setSidebar(false)}
              >
                <PanelLeftClose />
              </Button>
            </div>
            <div className="active-nav">
              <Network size={17} />
              <span>Branch explorer</span>
              <span className="nav-shortcut">
                <Command size={10} /> K
              </span>
            </div>
            <div className="sidebar-search">
              <Search size={15} />
              <Input
                ref={searchRef}
                aria-label="Search branches, tags or commit hash"
                placeholder="Find a branch..."
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  select(null);
                }}
              />
              {query ? (
                <button aria-label="Clear search" onClick={() => setQuery("")}>
                  <X size={12} />
                </button>
              ) : (
                <kbd>/</kbd>
              )}
            </div>
            <div className="branch-scroll">
              {query ? (
                <div className="search-summary">
                  {searchMatches.length} matching ref{searchMatches.length === 1 ? "" : "s"}
                </div>
              ) : null}
              {branchScope !== "remote" ? (
                <BranchGroup
                  title="LOCAL BRANCHES"
                  icon="branch"
                  refs={localRefs}
                  headBranch={currentBranch}
                  query={deferredQuery}
                  selection={selection}
                  onSelect={select}
                />
              ) : null}
              {branchScope !== "local" ? (
                <BranchGroup
                  title="REMOTES"
                  icon="remote"
                  refs={remoteRefs}
                  query={deferredQuery}
                  selection={selection}
                  onSelect={select}
                />
              ) : null}
              {showTags ? (
                <BranchGroup
                  title="TAGS"
                  icon="tag"
                  refs={tagRefs}
                  query={deferredQuery}
                  selection={selection}
                  onSelect={select}
                />
              ) : null}
            </div>
            <div className="sidebar-bottom">
              <div className="local-message">
                <span className="local-message-icon">
                  <FolderGit2 size={18} />
                </span>
                <div>
                  <strong>Your repositories stay local</strong>
                  <p>Read-only access. Nothing uploaded.</p>
                </div>
              </div>
              <button className="demo-link" onClick={changeSource}>
                <Sparkles size={14} />
                {demo ? "Return to local repository" : "Explore a demo repository"}
                <ArrowUpRight size={13} />
              </button>
              <div className="sidebar-footer">
                <span>GIT TREE</span>
                <span>
                  v0.1.0 <span className="live-dot" />
                </span>
              </div>
            </div>
          </aside>
        ) : null}

        <main className="main-workspace">
          <section className="page-toolbar">
            <div className="page-title-row">
              {!sidebar ? (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Expand sidebar"
                  onClick={() => setSidebar(true)}
                >
                  <PanelLeftOpen />
                </Button>
              ) : null}
              <span className="page-title-icon">
                <GitFork size={21} />
              </span>
              <div>
                <h1>Branch explorer</h1>
                <p>A living tree, rooted in {tree?.mainBranch ?? "your local history"}.</p>
              </div>
              {demo ? <Badge variant="secondary">DEMO</Badge> : null}
            </div>
            <div className="toolbar-actions">
              <div className="filter-anchor">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setFilters(!filters)}
                  aria-expanded={filters}
                >
                  <SlidersHorizontal data-icon="inline-start" />
                  Filters
                  {branchScope !== "both" || !showTags ? (
                    <span className="filter-indicator" />
                  ) : null}
                </Button>
                {filters ? (
                  <div className="header-popover filter-popover">
                    <fieldset>
                      <legend>Branch source</legend>
                      <label>
                        <input
                          type="radio"
                          name="branch-source"
                          value="local"
                          checked={branchScope === "local"}
                          onChange={() => changeBranchScope("local")}
                        />
                        <GitBranch size={15} />
                        Local only
                      </label>
                      <label>
                        <input
                          type="radio"
                          name="branch-source"
                          value="remote"
                          checked={branchScope === "remote"}
                          onChange={() => changeBranchScope("remote")}
                        />
                        <Globe2 size={15} />
                        Remote only
                      </label>
                      <label>
                        <input
                          type="radio"
                          name="branch-source"
                          value="both"
                          checked={branchScope === "both"}
                          onChange={() => changeBranchScope("both")}
                        />
                        <Layers3 size={15} />
                        Local + remote
                      </label>
                    </fieldset>
                    <fieldset>
                      <legend>Additional history</legend>
                      <label>
                        <input
                          type="checkbox"
                          checked={hideMerged}
                          onChange={(event) => {
                            setHideMerged(event.target.checked);
                            select(null);
                          }}
                        />
                        <Layers3 size={15} />
                        Hide merged branches
                      </label>
                      <label>
                        <input
                          type="checkbox"
                          checked={showTags}
                          onChange={(event) => toggleTags(event.target.checked)}
                        />
                        <Tag size={15} />
                        Include tags
                      </label>
                    </fieldset>
                    <p>
                      All local branches are shown by default, merged or not. Remote-only branches
                      exclude refs matching any local name or tip commit. Remote only source shows
                      all cached remote refs. Nothing is fetched; shared commits count once.
                    </p>
                  </div>
                ) : null}
              </div>
              <Button
                variant="outline"
                size="sm"
                disabled={result.isFetching || demo}
                onClick={() => {
                  select(null);
                  void result.refetch();
                }}
              >
                <RefreshCw data-icon="inline-start" className={result.isFetching ? "spin" : ""} />
                Refresh
              </Button>
            </div>
          </section>
          <div className="view-toolbar">
            <div className="view-breadcrumb">
              <span className="live-dot" />
              {branchScopeLabels[branchScope]}
              {hideMerged ? " · merged hidden" : ""}
              <ChevronRight size={12} />
              <span>{stats?.totalCommits.toLocaleString() ?? 0} commits</span>
            </div>
            <label className="extra-branches-toggle">
              <input
                type="checkbox"
                checked={branchScope !== "local"}
                onChange={(event) => toggleRemoteBranches(event.target.checked)}
              />
              <span title="Add cached remote branches only when neither their name nor tip commit matches a local branch. Local branches stay visible. Does not fetch.">
                Show remote-only branches
              </span>
            </label>
          </div>
          {result.isError && !demo ? (
            <div className="error-banner" role="alert">
              <strong>Could not read this repository.</strong>
              <span>{result.error.message}</span>
              <Button variant="outline" size="sm" onClick={() => void result.refetch()}>
                Try again
              </Button>
            </div>
          ) : null}
          <div className="explorer-area">
            <div className="canvas-wrapper">
              {filtered && !filtered.nodes.length && graph?.nodes.length ? (
                <div className="loading-view">
                  <GitBranch size={30} />
                  <h2>No history matches this filter</h2>
                  <p>Choose another branch source or include tags.</p>
                  <Button variant="outline" onClick={() => setFilters(true)}>
                    Change filters
                  </Button>
                </div>
              ) : tree ? (
                <GraphCanvas
                  key={`${repositoryPath}:${demo}:${branchScope}:${showTags}:${hideMerged}`}
                  layout={tree}
                  query={deferredQuery}
                  selection={selection}
                  onSelect={select}
                  onHover={setHover}
                />
              ) : (
                <div className="loading-view">
                  {result.isFetching ? (
                    <>
                      <LoaderCircle className="spin" size={25} />
                      <h2>Loading repository</h2>
                      <p>Reading local Git history. Nothing leaves your machine.</p>
                    </>
                  ) : (
                    <>
                      <FolderGit2 size={30} />
                      <h2>No repository loaded</h2>
                      <p>Open a local Git repository to explore its branches.</p>
                      <Button onClick={openRepository}>
                        <FolderGit2 data-icon="inline-start" />
                        Open repository
                      </Button>
                    </>
                  )}
                </div>
              )}
              <div className="graph-legend">
                <span>
                  <i className="legend-root" />
                  Root
                </span>
                <span>
                  <i className="legend-fork" />
                  Branch point
                </span>
                <span>
                  <i className="legend-leaf" />
                  Tag leaf
                </span>
                <span>
                  <i className="legend-tip" />
                  Branch tip
                </span>
              </div>
            </div>
            <aside className="inspector" aria-label="Graph inspector">
              {activeNode ? (
                <NodeDetails
                  node={activeNode}
                  branchCommits={
                    tree?.nodes.find((item) => item.node.id === activeNode.id)?.branchCommits ?? 0
                  }
                  onCopy={copy}
                  onClose={() => select(null)}
                />
              ) : activeEdge ? (
                <EdgeDetails
                  edge={activeEdge}
                  graph={filtered!}
                  onCopy={copy}
                  onClose={() => select(null)}
                />
              ) : (
                <>
                  <div className="inspector-heading">
                    <span className="eyebrow">REPOSITORY</span>
                    <Layers3 size={15} />
                  </div>
                  <div className="overview-intro">
                    <span className="overview-icon">
                      <FolderGit2 size={24} strokeWidth={1.5} />
                    </span>
                    <h2>{graph?.stats.repository ?? "Repository overview"}</h2>
                    <p>
                      {demo
                        ? "Illustrative repository. Not your local history."
                        : (graph?.stats.path ?? "Open a repository to get started.")}
                    </p>
                  </div>
                  <div className="stat-grid">
                    <div>
                      <strong>{stats?.totalCommits.toLocaleString() ?? "—"}</strong>
                      <span>Total commits</span>
                    </div>
                    <div>
                      <strong>{filtered ? branchCount : "—"}</strong>
                      <span>
                        {branchScope === "local"
                          ? "Local branches"
                          : branchScope === "remote"
                            ? "Remote branches"
                            : "Branches"}
                      </span>
                    </div>
                    <div>
                      <strong>{filtered?.nodes.length ?? "—"}</strong>
                      <span>Tree junctions</span>
                    </div>
                    <div>
                      <strong>
                        {hiddenPercent}
                        <small>%</small>
                      </strong>
                      <span>History collapsed</span>
                    </div>
                  </div>
                  <div className="inspector-section">
                    <div className="section-label">
                      <span>CHECKED OUT</span>
                      <GitBranch size={13} />
                    </div>
                    {head ? (
                      <button
                        className="head-card"
                        onClick={() => select({ kind: "node", id: head.id })}
                      >
                        <span className="head-card-ref">
                          <GitBranch size={15} />
                          {currentBranch || "Detached HEAD"}
                          <span>HEAD</span>
                        </span>
                        <strong>{subject(head)}</strong>
                        <span className="commit-meta">
                          <code>{head.id.slice(0, 7)}</code>
                          <span>{head.relativeDate}</span>
                          <ArrowUpRight size={13} />
                        </span>
                      </button>
                    ) : (
                      <p className="empty-note">
                        {graph?.nodes.some((node) => node.isHead)
                          ? "Checked-out commit is outside the current filter."
                          : "No checked-out commit."}
                      </p>
                    )}
                  </div>
                  <div className="inspector-tip">
                    <span className="tip-icon">
                      <ArrowDownLeft size={17} />
                    </span>
                    <strong>Inspect your history</strong>
                    <p>
                      Hover over a branch or leaf to inspect its name, commits and ancestry. Move
                      away to return to this overview.
                    </p>
                  </div>
                  <div className="inspector-bottom">
                    <span className="live-dot" />
                    {demo
                      ? "Illustrative data · not your repository"
                      : graph
                        ? "Connected to your local repository"
                        : "Waiting for local repository"}
                  </div>
                </>
              )}
            </aside>
          </div>
          <footer className="status-bar">
            <span>
              <span className="live-dot" />
              {demo ? "Demo mode" : "Local connection"}
              <i />
              {filtered?.nodes.length ?? 0} nodes
              <i />
              {stats?.hiddenCommits.toLocaleString() ?? 0} commits folded
              {graph?.stats.shallow ? <strong>Shallow history</strong> : null}
            </span>
            <span>
              <GitBranch size={12} />
              {branchCount} branches<span className="status-separator">/</span>
              <Tag size={12} />
              {stats?.tags ?? 0} tags
            </span>
          </footer>
        </main>
      </div>
      {copyStatus ? (
        <div className="copy-feedback" role="status">
          <Check size={15} />
          {copyStatus}
          <button onClick={() => setCopyStatus("")} aria-label="Dismiss clipboard message">
            <X size={13} />
          </button>
        </div>
      ) : null}
      {repoInfo ? (
        <dialog
          ref={repositoryRef}
          className="repository-dialog"
          aria-labelledby="repository-title"
          aria-describedby="repository-description"
          onCancel={closeRepository}
          onClick={(event) => {
            if (event.target === event.currentTarget) closeRepository();
          }}
        >
          <div className="repository-dialog-content">
            <Button
              className="help-close"
              variant="ghost"
              size="icon"
              aria-label="Close repository picker"
              onClick={closeRepository}
            >
              <X />
            </Button>
            <span className="repository-dialog-icon">
              <FolderGit2 size={24} />
            </span>
            <h2 id="repository-title">Open a repository</h2>
            <p id="repository-description">
              Enter the folder path of a Git repository on this machine. Switch projects without
              restarting the server.
            </p>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void loadRepository();
              }}
            >
              <fieldset disabled={openingRepository} className="repository-field">
                <label htmlFor="repository-path">Local repository path</label>
                <Input
                  id="repository-path"
                  autoFocus
                  required
                  spellCheck={false}
                  autoComplete="off"
                  placeholder="C:\source\my-project"
                  value={draftPath}
                  aria-invalid={Boolean(repositoryError)}
                  aria-describedby={repositoryError ? "repository-error" : "repository-path-hint"}
                  onChange={(event) => {
                    setDraftPath(event.target.value);
                    setRepositoryError("");
                  }}
                />
                <small id="repository-path-hint">
                  Paste the full folder path, not a GitHub URL. Worktrees and bare repos work too.
                </small>
              </fieldset>
              {repositoryError ? (
                <p className="repository-error" id="repository-error" role="alert">
                  {repositoryError}
                </p>
              ) : null}
              <div className="repository-dialog-actions">
                <Button type="button" variant="outline" onClick={closeRepository}>
                  Cancel
                </Button>
                <Button type="submit" disabled={openingRepository || !draftPath.trim()}>
                  {openingRepository ? (
                    <LoaderCircle data-icon="inline-start" className="spin" />
                  ) : (
                    <FolderGit2 data-icon="inline-start" />
                  )}
                  {openingRepository ? "Opening..." : "Open repository"}
                </Button>
              </div>
            </form>
            <p className="privacy-note">
              <Globe2 size={14} />
              Local only. No checkout, fetch or changes to your files.
            </p>
          </div>
        </dialog>
      ) : null}
      {help ? (
        <dialog
          ref={helpRef}
          className="help-backdrop"
          aria-labelledby="help-title"
          onCancel={() => setHelp(false)}
          onClick={(event) => {
            if (event.target === event.currentTarget) setHelp(false);
          }}
        >
          <section className="help-dialog" onClick={(event) => event.stopPropagation()}>
            <Button
              className="help-close"
              variant="ghost"
              size="icon"
              autoFocus
              aria-label="Close help"
              onClick={() => setHelp(false)}
            >
              <X />
            </Button>
            <span className="brand-mark">
              <Trees size={24} />
            </span>
            <h2 id="help-title">Explore repository topology</h2>
            <p>
              Git tree keeps roots, forks, merges and decorated commits. Linear history becomes
              curved links; each number is the exact count of hidden commits, excluding its
              endpoints.
            </p>
            <p>
              Scroll to zoom, drag the canvas to pan, and use Fit Tree to return to the rooted view.
              Use Tab and Enter to inspect nodes and links. Press Escape to clear your selection.
            </p>
            <p>
              Repository access is read-only and bound to your local machine. This view makes no
              network requests beyond the local server.
            </p>
            <p>
              Use Open repository in the header to view another local project. Paste its full folder
              path; the current repository stays open if the path cannot be read.
            </p>
            <Button variant="secondary" onClick={() => setHelp(false)}>
              Back to explorer
            </Button>
          </section>
        </dialog>
      ) : null}
    </div>
  );
}

function BranchGroup({
  title,
  icon,
  refs,
  query,
  selection,
  onSelect,
  headBranch,
}: {
  title: string;
  icon: "branch" | "remote" | "tag";
  refs: (GitRef & { node: GraphNode })[];
  query: string;
  selection: Selection | null;
  onSelect: (selection: Selection) => void;
  headBranch?: string | null;
}) {
  const [open, setOpen] = useState(true);
  const items = refs.filter((ref) => ref.name.toLowerCase().includes(query.trim().toLowerCase()));
  const Icon = icon === "remote" ? Globe2 : icon === "tag" ? Tag : GitBranch;
  return (
    <section className="branch-group">
      <button className="branch-group-heading" onClick={() => setOpen(!open)} aria-expanded={open}>
        <ChevronDown size={12} className={open ? "" : "closed-chevron"} />
        <span>{title}</span>
        <span className="group-count">{refs.length}</span>
      </button>
      {open ? (
        <div className="branch-items">
          {items.length ? (
            items.map((ref) => (
              <button
                key={`${ref.kind}:${ref.name}`}
                className={`branch-row${selection?.kind === "node" && selection.id === ref.node.id ? " selected" : ""}`}
                onClick={() => onSelect({ kind: "node", id: ref.node.id })}
                title={ref.name}
              >
                <Icon
                  size={14}
                  style={{ color: ref.node.isHead ? "var(--primary)" : refColor(ref.name) }}
                />
                <span>{ref.name}</span>
                {ref.name === headBranch && ref.kind === "local" ? (
                  <span className="branch-current-dot" />
                ) : null}
              </button>
            ))
          ) : (
            <p className="branch-empty">
              {query
                ? "No matching references"
                : `No ${icon === "branch" ? "local branches" : icon === "remote" ? "remote branches" : "tags"} yet`}
            </p>
          )}
        </div>
      ) : null}
    </section>
  );
}

function NodeDetails({
  node,
  branchCommits,
  onCopy,
  onClose,
}: {
  node: GraphNode;
  branchCommits: number;
  onCopy: (value: string) => void;
  onClose: () => void;
}) {
  const Icon =
    node.kind === "merge" ? GitMerge : node.kind === "fork" ? GitFork : GitCommitHorizontal;
  return (
    <>
      <div className="inspector-heading">
        <span className="eyebrow">COMMIT PREVIEW</span>
        <Button variant="ghost" size="icon" aria-label="Clear selection" onClick={onClose}>
          <X />
        </Button>
      </div>
      <div className="commit-detail">
        <span className={`node-kind-icon kind-${node.kind}`}>
          <Icon size={23} />
        </span>
        <span className="eyebrow">
          {node.boundary ? "HISTORY BOUNDARY" : `${node.kind.toUpperCase()} COMMIT`}
        </span>
        <h2>{subject(node)}</h2>
        <div className="detail-refs">
          {node.refs.map((ref) => (
            <button
              key={`${ref.kind}:${ref.name}`}
              onClick={() => onCopy(ref.name)}
              title={`Copy ${ref.name}`}
            >
              <Badge variant={ref.kind === "head" ? "default" : "outline"}>
                {ref.kind === "tag" ? <Tag size={11} /> : <GitBranch size={11} />}
                {ref.name}
                <Copy size={10} />
              </Badge>
            </button>
          ))}
        </div>
        {node.refs.some((ref) => ref.kind === "local" || ref.kind === "remote") ? (
          <div className="detail-field">
            <span>BRANCH HISTORY</span>
            <strong>{branchCommits.toLocaleString()} unique commits</strong>
            <small>Latest commit shown below. Includes merged history.</small>
          </div>
        ) : null}
        <div className="detail-field">
          <span>COMMIT</span>
          <button
            className="hash-copy"
            onClick={() => onCopy(node.id)}
            title="Copy full commit hash"
          >
            <code>{node.id.slice(0, 12)}</code>
            <Copy size={13} />
          </button>
        </div>
        <div className="detail-field">
          <span>AUTHOR</span>
          <strong>{node.author}</strong>
        </div>
        <div className="detail-field">
          <span>AUTHORED</span>
          <strong>{formatDate(node.date)}</strong>
          <small>{node.relativeDate}</small>
        </div>
        <div className="detail-field">
          <span>FULL MESSAGE</span>
          <pre>{node.message}</pre>
        </div>
        <div className="detail-field">
          <span>FULL HASH</span>
          <code className="full-hash">{node.id}</code>
        </div>
        {node.boundary ? (
          <p className="empty-note">
            Parent history is not available in this checkout. Folded counts cover available commits
            only.
          </p>
        ) : null}
      </div>
      <div className="inspector-bottom">
        <span className="live-dot" />
        Ancestry highlighted back to the root
      </div>
    </>
  );
}

function EdgeDetails({
  edge,
  graph,
  onCopy,
  onClose,
}: {
  edge: GraphEdge;
  graph: GitGraph;
  onCopy: (value: string) => void;
  onClose: () => void;
}) {
  const from = graph.nodes.find((node) => node.id === edge.source);
  const to = graph.nodes.find((node) => node.id === edge.target);
  return (
    <>
      <div className="inspector-heading">
        <span className="eyebrow">FOLDED HISTORY</span>
        <Button variant="ghost" size="icon" aria-label="Clear selection" onClick={onClose}>
          <X />
        </Button>
      </div>
      <div className="edge-detail-intro">
        <span className="node-kind-icon">
          <Layers3 size={23} />
        </span>
        <h2>
          {edge.collapsedCount} hidden commit{edge.collapsedCount === 1 ? "" : "s"}
        </h2>
        <p>
          Folded history carried by this segment, including merged side history. Endpoints are not
          included; commits are listed in ancestry order.
        </p>
        <div className="edge-endpoints">
          <code>{from?.id.slice(0, 7)}</code>
          <span>→</span>
          <code>{to?.id.slice(0, 7)}</code>
        </div>
      </div>
      <ol className="collapsed-commits">
        {edge.commits.map((commit) => (
          <li key={commit.id}>
            <span className="history-dot" />
            <strong>{subject(commit)}</strong>
            <span>
              {commit.author} · {commit.relativeDate}
            </span>
            <button className="hash-copy" onClick={() => onCopy(commit.id)}>
              <code>{commit.id.slice(0, 7)}</code>
              <Copy size={11} />
            </button>
            <details>
              <summary>Full message</summary>
              <pre>{commit.message}</pre>
              <small>{formatDate(commit.date)}</small>
            </details>
          </li>
        ))}
      </ol>
      {!edge.commits.length ? (
        <p className="empty-note">These moments are directly connected. No commits are hidden.</p>
      ) : null}
    </>
  );
}
