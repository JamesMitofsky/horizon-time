/**
 * pnpm garmin-watch: pnpm garmin, again each time the face's code changes.
 * The simulator can't hot reload (it runs a compiled .prg), so on every save
 * under source/, resources/ or a screen's resources-…/, or to manifest.xml
 * or monkey.jungle, this rebuilds the face and loads it into the open
 * simulator, on the watch DEVICE names, as pnpm garmin does. A save during a
 * build stops that build and starts again from the newer code.
 *
 *   pnpm garmin-watch
 *
 * Ctrl-C stops watching; the simulator stays open.
 */
import { spawn } from "node:child_process";
import { watch } from "node:fs";
import { fileURLToPath } from "node:url";

const GARMIN_DIR = fileURLToPath(new URL("..", import.meta.url));
const RUN = fileURLToPath(new URL("run-simulator.sh", import.meta.url));
// Saves come in bursts (an editor's write, then its rename), so a change
// waits this long for the rest before building, in milliseconds.
const SETTLE_MS = 200;

// What goes into the build: everything monkey.jungle reads, the
// resources-round-<w>x<h>/ folders the compiler adds for a screen among it.
const watched = (path) =>
  path === "manifest.xml" ||
  path === "monkey.jungle" ||
  path.startsWith("source/") ||
  /^resources(-[^/]+)?\//.test(path);

// Editors' swap, backup and temporary files, which never reach the build.
const scratch = (path) => {
  const name = path.split("/").pop();
  return name.startsWith(".") || name.endsWith("~") || name.endsWith(".tmp");
};

let run = null;
let timer = null;

function start() {
  // Its own process group, so stopping it stops monkeyc or monkeydo too.
  const child = spawn(RUN, { stdio: "inherit", detached: true });
  run = child;
  child.on("exit", (code, signal) => {
    if (run === child) run = null;
    if (signal == null && code !== 0) {
      console.log("\nBuild failed. Watching for the next save…");
    }
  });
}

function stop(child) {
  return new Promise((resolve) => {
    if (child.exitCode != null || child.signalCode != null) return resolve();
    child.once("exit", resolve);
    process.kill(-child.pid, "SIGTERM");
  });
}

async function restart(path) {
  console.log(`\n${path} changed. Rebuilding…`);
  const previous = run;
  run = null;
  if (previous) await stop(previous);
  start();
}

watch(GARMIN_DIR, { recursive: true }, (_event, file) => {
  if (file == null) return;
  const path = file.split("\\").join("/");
  if (!watched(path) || scratch(path)) return;
  clearTimeout(timer);
  timer = setTimeout(() => restart(path), SETTLE_MS);
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, async () => {
    clearTimeout(timer);
    if (run) await stop(run);
    process.exit(0);
  });
}

console.log("Watching the Garmin face. Ctrl-C to stop.");
start();
