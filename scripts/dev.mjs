import { spawn } from "node:child_process";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2).filter((arg) => arg !== "--");
const repoIndex = args.indexOf("--repo");
const input = repoIndex >= 0 ? args[repoIndex + 1] : args[0];
if (repoIndex >= 0 && !input) throw new Error("--repo requires a repository path");
const repo = resolve(input || process.env.GIT_TREE_REPO || process.cwd());
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
console.log(`\n  git tree / ${repo}\n  Open http://localhost:5173\n`);
// Invoke the JS entry point directly so paths are never interpreted by a shell.
const cli = resolve(root, "node_modules", "vite-plus", "bin", "vp");
const child = spawn(process.execPath, [cli, "run", "--filter", "./apps/*", "--parallel", "dev"], {
  cwd: root,
  stdio: "inherit",
  env: { ...process.env, GIT_TREE_REPO: repo },
});
child.on("error", (error) => {
  console.error(error.message);
  process.exitCode = 1;
});
child.on("exit", (code) => {
  process.exitCode = code ?? 1;
});
