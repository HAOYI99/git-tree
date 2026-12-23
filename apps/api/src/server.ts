import { serve } from "@hono/node-server";
import { createGraphApp } from "./app";
const app = createGraphApp();

serve(
  {
    fetch: app.fetch,
    port: Number(process.env.PORT || 3000),
    hostname: "127.0.0.1",
  },
  (info) => {
    console.log(`API listening on http://localhost:${info.port}`);
  },
);
