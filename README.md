# Git tree

A local-first Git branch explorer. See your repository as a living, expanding tree instead of a vertical commit timeline.

React, TypeScript, Tailwind CSS and a small Hono server. No database, credentials, accounts, remote fonts or hosted services.

## Run locally

Requires **Node.js 22.18+**, **pnpm**, and **Git** on `PATH`.

```powershell
pnpm install

# Read this repository (defaults to the launcher's working directory)
pnpm dev

# Read any local repository, including paths containing spaces
pnpm dev -- "C:\source\my repository"
pnpm dev -- --repo "C:\source\my repository"
```

Open **http://127.0.0.1:5173**. The API listens at **http://127.0.0.1:3000/api/graph**. Both servers bind to loopback and refuse to silently switch ports.

### Open another repository

Click the blue **Open repository** button in the header (the folder icon on small screens), or click the current repository name. Paste the **full local folder path** and select **Open repository**. No server restart is needed. The selected path is kept in the local page URL, so refreshing the page preserves the repository. Invalid paths show an error in the dialog and leave your current graph open. Switching repositories does not check out branches or change files.

The path must be accessible to the machine running the Node server, not a GitHub URL or a browser folder upload. You can also choose the initial repository with the CLI examples above.

Alternatively, pass the repository using an environment variable:

```powershell
$env:GIT_TREE_REPO = "C:\source\my repository"
pnpm dev
```

On macOS/Linux, the same positional CLI works with paths such as `pnpm dev -- /path/to/repo`. A command-line path takes priority over `GIT_TREE_REPO`, which takes priority over `process.cwd()`.

Stop with Ctrl+C. Git tree does not watch the repository or fetch from remotes: use **Refresh** after Git changes. Remote refs mean the refs already present in your local checkout.

The optional **Explore a demo repository** action loads clearly labeled illustrative data. It never replaces failed or empty live data automatically.

## Explore

- A white-and-blue workspace keeps the graph, selected branch and inspector visually distinct.
- Switch between **Radial tree** and **Horizontal** layouts. Multiple roots and every merge-parent connection are preserved.
- Scroll to zoom, drag the canvas to pan, or use the zoom, fit and reset controls. Graph keyboard shortcuts: `+`, `-`, and `0`.
- Hover a node to preview its full metadata and all ancestry paths; click to pin it. Click a ref label or a branch in the sidebar to select its commit.
- Hover or select a numbered edge to inspect every folded commit, in root-to-tip order, with expandable full messages.
- Search references or a commit hash. `Ctrl+K` / `Cmd+K` focuses search; `Escape` clears selection.
- **Filters** offers **Local only** (default), **Remote only**, or **Local + remote**. Tags remain hidden by default; **Include tags** adds their histories when needed.
- Commit totals, folded-commit counts, branch/tag counts and collapse percentages follow the selected histories. Shared ancestry is counted once by commit ID, including commits inside folded edges; **Local + remote** is a union, not the sum of two potentially overlapping totals.
- Remote-only mode does not pull in unpublished local HEAD history. Detached HEAD is included in local modes; HEAD is highlighted in any mode when its commit belongs to the selected history.
- Internal `refs/*` namespaces (such as tool checkpoints) are hidden in the explorer, along with histories reachable only from those refs. The raw API still retains all refs and unfiltered stats for exact topology extraction.
- Select the hash or ref copy controls to copy the full value. Clipboard failures are reported.

Label text stays readable when zooming. Collision-separated label boxes and leader lines prevent overlapping branch names. Very large histories may require panning or zooming to inspect all detail.

At overview scale, node markers stay compact and commit-count badges are hidden to keep the tree readable. Zoom in to reveal the counts, or hover/select an edge to see its count and folded history at any scale.

## Exact graph contraction

`apps/api/src/graph/git.ts` reads the **full reachable history**, not `--simplify-by-decoration`. The log format is equivalent to `%H|%P|%an|%ar|%s`, but uses NUL-delimited fields and `%B` to preserve full multiline messages, punctuation and Unicode. It also reads typed refs and HEAD.

`contract.ts` independently builds the child index and keeps:

1. Commits with no parents.
2. Forks with more than one child.
3. Merges with more than one parent.
4. All ref-decorated commits, including local/remote branches, annotated/lightweight tags, other refs and detached HEAD.
5. Available-history boundaries when a parent is missing.

For each retained node and each parent, it walks backward to the nearest retained ancestor. Only intermediate commits are folded. Edges point **ancestor to descendant**, and each carries its exact `collapsedCount` and hidden commit metadata. Distinct paths between the same retained endpoints remain separate edges with unique IDs.

The layout uses a first-parent spanning forest for positioning. Radial mode grows each branch relative to its parent, then deterministically relaxes spacing so long fork/merge histories do not collapse into overlapping spokes. The tree backbone uses solid curves; **all** remaining merge links are overlaid as lighter dashed connections. Horizontal mode lays the branching forest left to right. Ancestry highlighting follows the full DAG, not only the layout tree. The layout and SVG pan/zoom are custom and dependency-free: this was chosen instead of D3 to honor the MIT/Apache-only runtime dependency requirement (D3 uses ISC).

### API

`GET /api/graph` reads the launcher's configured repository. `GET /api/graph?repo=<URL-encoded absolute local path>` reads another repository for that request only; it does not change the default or another browser tab's selection. Empty or relative `repo` values return HTTP 400. Both routes return:

```ts
{
  nodes: Array<{
    id: string;
    parents: string[];
    author: string;
    date: string; // ISO author date
    relativeDate: string;
    message: string; // full commit message
    refs: Array<{ name: string; kind: "local" | "remote" | "tag" | "head" | "other" }>;
    kind: "root" | "fork" | "merge" | "tip";
    isHead: boolean;
    boundary: boolean;
  }>;
  edges: Array<{
    id: string;
    source: string;
    target: string;
    collapsedCount: number;
    commits: GitCommit[]; // excludes both endpoints, oldest first
  }>;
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
    headBranch: string | null; // null when HEAD is detached
  }
}
```

An unborn repository returns empty arrays and zero counts. Invalid paths/Git failures produce an explicit HTTP 500 JSON error, also displayed in the UI. Bare repositories and Git worktrees are supported. In shallow clones, counts cover **locally available history only**, and the status bar warns that history is shallow. Missing history cannot be reconstructed without fetching, which this application never does.

Only read-only Git operations run: `rev-parse`, `symbolic-ref`, `for-each-ref`, and `log`. Git is launched directly with an argument array, without a shell, with optional locks disabled. No checkout, reset, fetch, index write or config change occurs. Each command has a 60-second timeout and a 256 MiB output limit; exceeding either surfaces an error instead of silently truncating history.

## Project structure

```text
apps/
  api/
    src/app.ts                 GET /api/graph and error handling
    src/graph/git.ts           Read-only extraction and lossless log parsing
    src/graph/contract.ts      Pure topology contraction
    src/server.ts              Standalone API entry
    tests/graph.test.ts        Contraction and real temporary-repository tests
  web/
    src/App.tsx               Explorer, search, filters and inspector
    src/graph/GraphCanvas.tsx  Interactive SVG rendering and viewport
    src/graph/layout.ts       Radial/Cartesian DAG positioning and ancestry
    src/graph/demo.ts          Explicit opt-in example
packages/
  shared/src/graph.ts          Shared API types
  ui/src/                     UI primitives, styles and MIT-licensed icons
scripts/dev.mjs               Cross-platform repository CLI and dev launcher
```

## Development

```powershell
pnpm test
pnpm build
pnpm check
```

The existing VitePlus workspace manages builds, type checks, formatting and tests. Runtime workspace dependencies are MIT or Apache-2.0; development toolchains have their own transitive licenses. Inspect runtime package metadata with `pnpm --filter @template/web licenses list --prod`, and the equivalent commands for `@template/api` and `@template/ui`.

The workspace began from [sichengchen/vp-full-stack-template](https://github.com/sichengchen/vp-full-stack-template). Its database, authentication and todo scaffolding have been removed from this application.
