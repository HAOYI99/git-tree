import { execFile } from "node:child_process";
import { basename, resolve } from "node:path";
import { promisify } from "node:util";
import type { GitCommit, GitGraph, GitRef } from "@template/shared/graph";
import { contractGraph } from "./contract";

const exec = promisify(execFile);

async function git(path: string, args: string[], allowedCodes: number[] = []): Promise<string> {
  try {
    const { stdout } = await exec(
      "git",
      ["--no-pager", "-c", "i18n.logOutputEncoding=UTF-8", "-C", path, ...args],
      {
        encoding: "utf8",
        maxBuffer: 256 * 1024 * 1024,
        timeout: 60_000,
        windowsHide: true,
        env: { ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0" },
      },
    );
    return stdout;
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      typeof error.code === "number" &&
      allowedCodes.includes(error.code)
    ) {
      return "";
    }
    throw error;
  }
}

export function parseLog(output: string): GitCommit[] {
  const fields = output.split("\0");
  const commits: GitCommit[] = [];
  for (let index = 0; index + 5 < fields.length; index += 6) {
    const id = fields[index].trim();
    if (!id) continue;
    commits.push({
      id,
      parents: fields[index + 1].split(" ").filter(Boolean),
      author: fields[index + 2],
      date: fields[index + 3],
      relativeDate: fields[index + 4],
      message: fields[index + 5].trimEnd(),
      refs: [],
    });
  }
  return commits;
}

export async function readGraph(inputPath: string): Promise<GitGraph> {
  const path = resolve(inputPath);
  await git(path, ["rev-parse", "--git-dir"]);
  const [head, refsOutput, shallow, root, headBranch] = await Promise.all([
    git(path, ["rev-parse", "--verify", "--quiet", "HEAD"], [1]),
    git(path, ["for-each-ref", "--format=%(refname)%00%(objectname)%00%(*objectname)"]),
    git(path, ["rev-parse", "--is-shallow-repository"]),
    git(path, ["rev-parse", "--show-toplevel"], [128]),
    git(path, ["symbolic-ref", "--quiet", "--short", "HEAD"], [1]),
  ]);
  // NUL-delimited fields preserve pipes, commas, multiline bodies and Unicode.
  const log = await git(path, [
    "log",
    "--all",
    ...(head.trim() ? ["HEAD"] : []),
    "--topo-order",
    "--no-show-signature",
    "--no-notes",
    "--format=%H%x00%P%x00%an%x00%aI%x00%ar%x00%B%x00",
  ]);
  const commits = parseLog(log);
  const byId = new Map(commits.map((commit) => [commit.id, commit]));
  for (const line of refsOutput.trim().split("\n").filter(Boolean)) {
    const [fullName, object, peeled] = line.trimEnd().split("\0");
    const kind = fullName.startsWith("refs/heads/")
      ? "local"
      : fullName.startsWith("refs/remotes/")
        ? "remote"
        : fullName.startsWith("refs/tags/")
          ? "tag"
          : "other";
    let id = peeled || object;
    // Nested annotated tags may need recursive peeling. Non-commit tags are not graph nodes.
    if ((kind === "tag" || kind === "other") && !byId.has(id)) {
      id = (
        await git(path, ["rev-parse", "--verify", "--quiet", `${fullName}^{commit}`], [1])
      ).trim();
    }
    const ref: GitRef = {
      kind,
      name: fullName.replace(/^refs\/(heads|remotes|tags)\//, ""),
    };
    byId.get(id)?.refs.push(ref);
  }
  byId.get(head.trim())?.refs.push({ name: "HEAD", kind: "head" });
  const repoPath = root.trim() || path;
  return contractGraph(commits, {
    repository: basename(repoPath),
    path: repoPath,
    shallow: shallow.trim() === "true",
    headBranch: headBranch.trim() || null,
  });
}
