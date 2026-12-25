// Runs one `just dev` scenario, drives it in Chromium and saves what happened to
// artifacts/<scenario>/. Use it through `just evidence scenario=X`; with --no-browser it only
// checks that the dev loop starts, answers through Vite and stops again.
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium } from "playwright";

const ROOT = path.resolve(import.meta.dirname, "..");
const START_TIMEOUT = 60_000; // the first run may have to download Python packages

const flags = process.argv.slice(2);
const noBrowser = flags.includes("--no-browser");
const [scenario, ...extra] = flags.filter((f) => f !== "--no-browser");
if (!scenario || extra.length) {
  console.error("usage: node evidence.js SCENARIO [--no-browser]");
  process.exit(2);
}

// detached puts the dev loop in its own process group, so stop() can reach the fake, the API
// and Vite however deeply just, uv and npx nest them, and nothing we didn't start.
const dev = spawn("just", ["dev", scenario], {
  cwd: ROOT,
  detached: true,
  stdio: ["ignore", "pipe", "pipe"],
});
let devLog = "";
for (const stream of [dev.stdout, dev.stderr]) {
  stream.on("data", (chunk) => (devLog += chunk));
}
/** @type {Error | undefined} */
let spawnError;
dev.on("error", (error) => (spawnError = error));

/** @param {NodeJS.Signals | 0} signal */
const signalGroup = (signal) => {
  if (dev.pid === undefined) return false;
  try {
    return process.kill(-dev.pid, signal);
  } catch {
    return false; // no process left in the group
  }
};

const stop = async () => {
  signalGroup("SIGTERM");
  for (let i = 0; i < 50 && signalGroup(0); i++) await sleep(100);
  signalGroup("SIGKILL");
};

for (const signal of /** @type {const} */ (["SIGINT", "SIGTERM", "SIGHUP"])) {
  process.once(signal, async () => {
    await stop();
    process.exit(1);
  });
}

/** Resolves to the UI's URL once `just dev` has printed it and Vite answers there. */
const waitForUi = async () => {
  for (const deadline = Date.now() + START_TIMEOUT; Date.now() < deadline;) {
    if (spawnError) throw spawnError;
    if (dev.exitCode !== null) throw new Error("the dev loop exited early");
    const url = devLog.match(/==> readwise-retro dev .*: (http:\S+)/)?.[1];
    if (url && (await fetch(url).catch(() => null))?.ok) return url;
    await sleep(100);
  }
  throw new Error("the dev loop didn't start in time");
};

/** @param {string} url */
const checkWithoutBrowser = async (url) => {
  const response = await fetch(`${url}api/articles`);
  console.log(`GET /api/articles -> ${response.status}`);
  console.log(JSON.stringify(await response.json()));
};

/** @param {string} text */
const parseBody = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

/** @param {string} url */
const capture = async (url) => {
  // Playwright's own signal handlers exit right away, before stop() is done. It still kills
  // the browser when this process exits.
  const browser = await chromium.launch({
    handleSIGINT: false,
    handleSIGTERM: false,
    handleSIGHUP: false,
  });
  try {
    const context = await browser.newContext({
      viewport: { width: 1000, height: 500 },
    });
    // Clicking an article also opens it; don't let that reach the internet.
    await context.route(
      (target) => target.origin !== new URL(url).origin,
      (route) => route.abort(),
    );
    const page = await context.newPage();

    /** @type {import("playwright").Request[]} */
    const apiRequests = [];
    page.on("request", (request) => {
      if (new URL(request.url()).pathname.startsWith("/api/")) {
        apiRequests.push(request);
      }
    });

    await page.goto(url);
    await page.getByText("Loading...").waitFor({ state: "hidden" });

    const article = page.getByRole("link").first();
    if (await article.isVisible()) {
      const archived = page.waitForResponse(
        (response) => response.request().method() === "DELETE",
      );
      await article.click();
      await (await archived).finished();
    }
    // Let React render the last response before looking at the page.
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    );

    const log = await Promise.all(
      apiRequests.map(async (request) => {
        const response = await request.response();
        return {
          method: request.method(),
          path: new URL(request.url()).pathname,
          status: response?.status() ?? null,
          body: response ? parseBody(await response.text()) : null,
        };
      }),
    );
    const dir = path.join(ROOT, "artifacts", scenario);
    await mkdir(dir, { recursive: true });
    await page.screenshot({ path: path.join(dir, "screenshot.png") });
    await writeFile(
      path.join(dir, "api.json"),
      `${JSON.stringify(log, null, 2)}\n`,
    );

    for (const { method, path, status } of log) {
      console.log(`${method} ${path} -> ${status}`);
    }
    console.log(await page.locator("#root").innerText());
    console.log(`Saved ${path.relative(ROOT, dir)}/{screenshot.png,api.json}`);
  } finally {
    await browser.close();
  }
};

try {
  const url = await waitForUi();
  console.log(`scenario=${scenario} at ${url}`);
  await (noBrowser ? checkWithoutBrowser(url) : capture(url));
} catch (error) {
  console.error(devLog);
  console.error(error);
  process.exitCode = 1;
} finally {
  await stop();
}
