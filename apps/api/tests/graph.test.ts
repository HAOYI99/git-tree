import { describe, expect, it } from "vite-plus/test";
import type { GitCommit } from "@template/shared/graph";
import { contractGraph } from "../src/graph/contract";
import { parseLog, readGraph } from "../src/graph/git";
import { createGraphApp } from "../src/app";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const repository = { repository: "test", path: "test", shallow: false, headBranch: "main" };
function commit(id: string, parents: string[], decorated = false): GitCommit {
  return {
    id,
    parents,
    author: "Test",
    date: "2026-01-01",
    relativeDate: "today",
    message: id,
    refs: decorated ? [{ name: id, kind: "local" }] : [],
  };
}

describe("exact graph contraction", () => {
  it("counts only intermediate commits, in root-to-tip order", () => {
    const graph = contractGraph(
      [commit("a", []), commit("b", ["a"]), commit("c", ["b"]), commit("d", ["c"], true)],
      repository,
    );
    expect(graph.nodes.map((node) => node.id)).toEqual(["a", "d"]);
    expect(graph.edges[0]).toMatchObject({ source: "a", target: "d", collapsedCount: 2 });
    expect(graph.edges[0].commits.map((item) => item.id)).toEqual(["b", "c"]);
    expect(graph.stats.hiddenCommits).toBe(2);
  });

  it("keeps undecorated forks and merges, including both paths between the same endpoints", () => {
    const graph = contractGraph(
      [
        commit("a", []),
        commit("b", ["a"]),
        commit("fork", ["b"]),
        commit("left", ["fork"]),
        commit("right1", ["fork"]),
        commit("right2", ["right1"]),
        commit("merge", ["left", "right2"]),
        commit("tip", ["merge"], true),
      ],
      repository,
    );
    expect(graph.nodes.map((node) => [node.id, node.kind])).toEqual([
      ["a", "root"],
      ["fork", "fork"],
      ["merge", "merge"],
      ["tip", "tip"],
    ]);
    expect(graph.edges.map((edge) => edge.collapsedCount)).toEqual([1, 1, 2, 0]);
    expect(graph.edges.filter((edge) => edge.target === "merge")).toHaveLength(2);
    expect(new Set(graph.edges.map((edge) => edge.id)).size).toBe(graph.edges.length);
    expect(graph.edges.reduce((sum, edge) => sum + edge.collapsedCount, 0)).toBe(
      graph.stats.hiddenCommits,
    );
  });

  it("preserves decorated linear commits, disconnected roots, detached HEAD and boundaries", () => {
    const head = commit("head", ["tag"]);
    head.refs = [{ name: "HEAD", kind: "head" }];
    const graph = contractGraph(
      [
        commit("root", []),
        commit("tag", ["root"], true),
        head,
        commit("other", [], true),
        commit("shallow", ["missing"], true),
      ],
      repository,
    );
    expect(graph.nodes).toHaveLength(5);
    expect(graph.nodes.find((node) => node.id === "head")?.isHead).toBe(true);
    expect(graph.nodes.find((node) => node.id === "shallow")?.boundary).toBe(true);
    expect(graph.edges.every((edge) => edge.collapsedCount === 0)).toBe(true);
    expect(contractGraph([], repository).nodes).toEqual([]);
  });

  it("preserves pipes, newlines and Unicode in commit metadata", () => {
    const result = parseLog(
      [
        "abc",
        "parent",
        "Author | A",
        "2026-01-01",
        "today",
        "Title | body\n\nDetails, 中文\n",
        "\n",
      ].join("\0"),
    );
    expect(result[0].message).toBe("Title | body\n\nDetails, 中文");
    expect(result[0].author).toBe("Author | A");
  });
});

it("extracts a real repo read-only, including annotated tags, remote refs and an unborn repo", async () => {
  const path = mkdtempSync(join(tmpdir(), "git tree test-"));
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", path, ...args], { encoding: "utf8" }).trim();
  try {
    git("init", "--quiet");
    expect((await readGraph(path)).nodes).toEqual([]);
    git(
      "-c",
      "user.name=Tester",
      "-c",
      "user.email=test@example.invalid",
      "commit",
      "--allow-empty",
      "-m",
      "root | message\n\nfull body",
    );
    git("tag", "lightweight");
    git(
      "-c",
      "user.name=Tester",
      "-c",
      "user.email=test@example.invalid",
      "tag",
      "-a",
      "annotated",
      "-m",
      "release",
    );
    git("update-ref", "refs/remotes/origin/main", "HEAD");
    git("update-ref", "refs/custom/snapshot", "HEAD");
    git(
      "-c",
      "user.name=Tester",
      "-c",
      "user.email=test@example.invalid",
      "commit",
      "--allow-empty",
      "-m",
      "middle",
    );
    git(
      "-c",
      "user.name=Tester",
      "-c",
      "user.email=test@example.invalid",
      "commit",
      "--allow-empty",
      "-m",
      "tip",
    );
    const before = git("status", "--porcelain=v1");
    const graph = await readGraph(path);
    expect(graph.stats.headBranch).toBe(git("symbolic-ref", "--short", "HEAD"));
    expect(graph.stats.totalCommits).toBe(3);
    expect(graph.nodes).toHaveLength(2);
    expect(graph.edges[0].collapsedCount).toBe(1);
    expect(graph.nodes.find((node) => node.kind === "root")?.refs).toEqual(
      expect.arrayContaining([
        { name: "annotated", kind: "tag" },
        { name: "lightweight", kind: "tag" },
        { name: "origin/main", kind: "remote" },
        { name: "refs/custom/snapshot", kind: "other" },
      ]),
    );
    expect(git("status", "--porcelain=v1")).toBe(before);
    const response = await createGraphApp(path).request("/api/graph");
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ stats: { totalCommits: 3 } });
    const switched = await createGraphApp(join(path, "missing default repository")).request(
      `/api/graph?${new URLSearchParams({ repo: path }).toString()}`,
    );
    expect(switched.status).toBe(200);
    expect(await switched.json()).toMatchObject({ stats: { totalCommits: 3 } });
    expect(git("status", "--porcelain=v1")).toBe(before);
    git("checkout", "--detach", "--quiet");
    const detached = await readGraph(path);
    expect(detached.stats.headBranch).toBeNull();
    expect(detached.nodes.some((node) => node.isHead)).toBe(true);
  } finally {
    rmSync(path, { recursive: true, force: true });
  }
}, 30_000);

it("rejects empty or relative repository selections without changing the configured default", async () => {
  const app = createGraphApp("unused default");
  for (const repo of ["", "relative-repository"]) {
    const response = await app.request(`/api/graph?${new URLSearchParams({ repo }).toString()}`);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: "Enter the full absolute path to a local Git repository.",
    });
  }
});
