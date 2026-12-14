// Starts the Worker under `wrangler dev` (workerd, as in production)
// against the fake SFU, on free ports, with throwaway storage. With
// `live`, it runs against Cloudflare's SFU on .dev.vars' credentials.

import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startFakeSfu } from "./fake-sfu.mjs";

export const root = join(dirname(fileURLToPath(import.meta.url)), "..");

export const freePort = () =>
  new Promise((resolve) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });

export async function startStack({ live = false, ...sfuOptions } = {}) {
  const sfu = live ? null : await startFakeSfu(sfuOptions);
  // wrangler needs the assets directory to exist; a build fills it.
  mkdirSync(join(root, "dist/client"), { recursive: true });
  const persist = mkdtempSync(join(tmpdir(), "call-worker-"));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  // These win over .dev.vars, so a test never reaches the real SFU by
  // accident.
  const vars = live
    ? { DEV_LOGIN: "1" }
    : {
        SFU_API_BASE: `http://127.0.0.1:${sfu.port}/v1`,
        AUTH_SECRET: "test-secret",
        REALTIME_APP_ID: "app",
        REALTIME_APP_SECRET: "app-secret",
        TURN_KEY_ID: "turn-key",
        TURN_KEY_API_TOKEN: "turn-token",
        DEV_LOGIN: "1",
      };
  const worker = spawn(
    join(root, "node_modules/.bin/wrangler"),
    [
      "dev",
      "--env",
      "",
      "--ip",
      "127.0.0.1",
      "--port",
      String(port),
      "--inspector-port",
      String(await freePort()),
      "--persist-to",
      persist,
      "--show-interactive-dev-session=false",
      ...Object.entries(vars).flatMap(([k, v]) => ["--var", `${k}:${v}`]),
    ],
    {
      cwd: root,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        WRANGLER_SEND_METRICS: "false",
        WRANGLER_HIDE_BANNER: "true",
      },
    },
  );
  let log = "";
  worker.stdout.on("data", (d) => (log += d));
  worker.stderr.on("data", (d) => (log += d));
  const stop = () => {
    worker.kill();
    sfu?.close();
    rmSync(persist, { recursive: true, force: true });
  };
  const deadline = Date.now() + 60_000;
  for (;;) {
    try {
      if ((await fetch(`${base}/api/me`)).ok) break;
    } catch {
      // Not up yet.
    }
    if (Date.now() > deadline || worker.exitCode !== null) {
      stop();
      throw new Error(`wrangler dev didn't start:\n${log}`);
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return { base, sfu, stop, log: () => log };
}
