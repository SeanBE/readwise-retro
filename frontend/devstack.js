import { spawn } from "node:child_process";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

export const ROOT = path.resolve(import.meta.dirname, "..");
const START_TIMEOUT = 60_000; // the first run may have to download Python packages

/**
 * Starts `just dev SCENARIO` (whole loop; url is the UI) or `just api SCENARIO` (url is the
 * API) without waiting for it, so the caller can already stop it. ready() resolves to the url.
 *
 * @param {"dev" | "api"} recipe
 * @param {string} scenario
 */
export const startStack = (recipe, scenario) => {
  // detached puts everything in its own process group, so stop() can reach the fake, the API
  // and Vite however deeply just, uv and npx nest them, and nothing we didn't start.
  const child = spawn("just", [recipe, scenario], {
    cwd: ROOT,
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  for (const stream of [child.stdout, child.stderr]) {
    stream.on("data", (chunk) => (log += chunk));
  }
  /** @type {Error | undefined} */
  let spawnError;
  child.on("error", (error) => (spawnError = error));

  /** @param {NodeJS.Signals | 0} signal */
  const signalGroup = (signal) => {
    if (child.pid === undefined) return false;
    try {
      return process.kill(-child.pid, signal);
    } catch {
      return false; // no process left in the group
    }
  };

  const banner =
    recipe === "dev"
      ? /==> readwise-retro dev .*: (http:\S+)/
      : /==> api: (http:\/\/[^/\s]+\/)/;
  // /api/health doesn't touch the (fake) Readwise, so waiting can't use up the scenario.
  const probe = recipe === "dev" ? "" : "api/health";

  return {
    log: () => log,

    ready: async () => {
      const deadline = Date.now() + START_TIMEOUT;
      while (Date.now() < deadline) {
        if (spawnError) throw spawnError;
        if (child.exitCode !== null) {
          throw new Error(`just ${recipe} ${scenario} exited early:\n${log}`);
        }
        const url = log.match(banner)?.[1];
        if (url && (await fetch(url + probe).catch(() => null))?.ok) return url;
        await sleep(100);
      }
      throw new Error(
        `just ${recipe} ${scenario} didn't start in time:\n${log}`,
      );
    },

    stop: async () => {
      signalGroup("SIGTERM");
      for (let i = 0; i < 50 && signalGroup(0); i++) await sleep(100);
      signalGroup("SIGKILL");
    },
  };
};
