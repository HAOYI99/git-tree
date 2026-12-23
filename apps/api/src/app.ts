import { Hono } from "hono";
import { isAbsolute } from "node:path";
import { readGraph } from "./graph/git";

export function createGraphApp(repoPath = process.env.GIT_TREE_REPO || process.cwd()) {
  const app = new Hono();
  app.onError((error, c) => {
    console.error("[git-tree]", error.message);
    return c.json({ error: `Cannot read repository: ${error.message}` }, 500);
  });
  app.get("/healthz", (c) => c.json({ ok: true, service: "git-tree" }));
  app.get("/api/graph", async (c) => {
    c.header("Cache-Control", "no-store");
    const requestedPath = c.req.query("repo");
    if (requestedPath !== undefined && !isAbsolute(requestedPath.trim())) {
      return c.json({ error: "Enter the full absolute path to a local Git repository." }, 400);
    }
    return c.json(await readGraph(requestedPath?.trim() ?? repoPath));
  });
  return app;
}
