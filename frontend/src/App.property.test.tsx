import React, { StrictMode } from "react";
import { act, cleanup, render } from "@testing-library/react";
import * as fc from "fast-check";
import { afterEach, expect, it, vi } from "vitest";

import App from "./App";
import { ui } from "./testing";

interface Doc {
  id: string;
  title: string;
  url: string;
}

/**
 * A server whose every answer waits until the test says so, in any order. Only knows the
 * HTTP interface, so it says nothing about how the UI keeps its state.
 */
class Server {
  inbox: Doc[];
  loads: { answer: (ok: boolean) => void }[] = [];
  archives: { title: string; answer: (ok: boolean) => void }[] = [];

  constructor(size: number) {
    this.inbox = Array.from({ length: size }, (_, i) => ({
      id: `a${i}`,
      title: `Article ${i}`,
      url: `https://example.com/${i}`,
    }));
  }

  fetch = (input: RequestInfo | URL, init?: RequestInit) =>
    new Promise<Response>((resolve) => {
      const respond = (status: number, body: unknown) =>
        resolve(new Response(JSON.stringify(body), { status }));
      const fail = () => respond(502, { message: "Upstream failed." });

      if (!init?.method || init.method === "GET") {
        // Read right away and answered later: the most stale a list can be.
        const articles = this.inbox;
        const load = {
          answer: (ok: boolean) => {
            this.loads = this.loads.filter((l) => l !== load);
            if (ok) respond(200, { articles, count: articles.length });
            else fail();
          },
        };
        this.loads.push(load);
        return;
      }

      const id = String(input).split("/").pop();
      const doc = this.inbox.find((d) => d.id === id);
      if (!doc) throw new Error(`${init.method} for unknown article ${id}`);
      const archive = {
        title: doc.title,
        answer: (ok: boolean) => {
          this.archives = this.archives.filter((a) => a !== archive);
          if (!ok) return fail();
          this.inbox = this.inbox.filter((d) => d !== doc);
          respond(200, {});
        },
      };
      this.archives.push(archive);
    });
}

/** Run a step and let the app finish reacting: response bodies are read asynchronously. */
const settle = (step: () => void) =>
  act(async () => {
    step();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("shows exactly the inbox minus what's being archived, whatever the network does", async () => {
  vi.spyOn(window, "open").mockReturnValue(null);

  const scenario = async (size: number, strict: boolean, picks: number[]) => {
    const server = new Server(size);
    vi.spyOn(globalThis, "fetch").mockImplementation(server.fetch);
    const trace: string[] = [];

    const check = () => {
      const status = ui.status();
      const archiving = server.archives.map((a) => a.title);
      const expected = server.inbox
        .map((d) => d.title)
        .filter((title) => !archiving.includes(title));
      const context = trace.join(", ");
      expect(ui.titles().sort(), context).toEqual(
        status === "ready" ? expected : [],
      );
      expect(ui.saysEmpty(), context).toBe(
        status === "ready" && !expected.length,
      );
    };

    const possibleSteps = (): [string, () => void][] => [
      ...server.loads.flatMap(({ answer }, i): [string, () => void][] => [
        [`load #${i} succeeds`, () => answer(true)],
        [`load #${i} fails`, () => answer(false)],
      ]),
      ...server.archives.flatMap(
        ({ title, answer }): [string, () => void][] => [
          [`archiving ${title} succeeds`, () => answer(true)],
          [`archiving ${title} fails`, () => answer(false)],
        ],
      ),
      ...ui
        .titles()
        .map((title): [string, () => void] => [
          `open ${title}`,
          () => ui.open(title),
        ]),
      ...ui
        .refreshers()
        .map((refresh): [string, () => void] => ["refresh", refresh]),
    ];

    render(strict ? <StrictMode children={<App />} /> : <App />);
    try {
      check();
      for (const pick of picks) {
        const steps = possibleSteps();
        if (!steps.length) break;
        const [name, step] = steps[pick % steps.length];
        trace.push(name);
        await settle(step);
        check();
      }

      // Once everything has answered, whatever is still in the inbox must be reachable.
      trace.push("everything succeeds");
      for (const { answer } of server.archives)
        await settle(() => answer(true));
      for (const { answer } of server.loads) await settle(() => answer(true));
      if (ui.status() === "error") {
        await settle(ui.refreshers()[0]);
        for (const { answer } of server.loads) await settle(() => answer(true));
      }
      expect(ui.status(), trace.join(", ")).toBe("ready");
      check();
    } finally {
      cleanup();
    }
  };

  await fc.assert(
    fc.asyncProperty(
      fc.nat(4),
      fc.boolean(),
      fc.array(fc.nat(), { maxLength: 25, size: "max" }),
      scenario,
    ),
    { numRuns: 200 },
  );
}, 30_000);
