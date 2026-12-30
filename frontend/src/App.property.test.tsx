import React, { StrictMode } from "react";
import { act, cleanup, render } from "@testing-library/react";
import * as fc from "fast-check";
import { afterEach, expect, it, vi } from "vitest";

import App from "./App";
import type { Article, Destination } from "./api";
import { ui } from "./testing";

interface Request {
  name: string;
  answer: (ok: boolean) => void;
}

/**
 * A server whose every answer waits until the test says so, in any order, plus what the user
 * should be seeing. Only knows the HTTP interface, not how the UI keeps its state.
 */
class World {
  articles: Article[];
  /** Where Readwise has each article, by title. */
  server = new Map<string, Destination>();
  /** Where the user last put it, unless that failed. */
  wanted = new Map<string, Destination>();
  /** What undo should bring back, last one first in line. */
  archived: string[] = [];
  loads: Request[] = [];
  moves: Request[] = [];

  constructor(size: number) {
    this.articles = Array.from({ length: size }, (_, i) => ({
      id: `a${i}`,
      title: `Article ${i}`,
      url: `https://example.com/${i}`,
      site: "example.com",
      author: "",
      summary: "",
      minutes: 5,
      savedAt: new Date(Date.UTC(2026, 0, 20 - i)).toISOString(),
      progress: 0,
    }));
    for (const { title } of this.articles) {
      this.server.set(title, "new");
      this.wanted.set(title, "new");
    }
  }

  titlesIn(places: Map<string, Destination>) {
    return this.articles
      .map((a) => a.title)
      .filter((title) => places.get(title) === "new");
  }

  opened(title: string) {
    this.wanted.set(title, "archive");
    this.archived.push(title);
  }

  undone() {
    const title = this.archived.pop();
    if (title) this.wanted.set(title, "new");
  }

  settled(title: string, to: Destination, ok: boolean) {
    if (ok) return this.server.set(title, to);
    if (this.wanted.get(title) !== to) return; // changed their mind since
    // Back to where it was, and undo offers exactly what is archived.
    this.wanted.set(title, to === "new" ? "archive" : "new");
    if (to === "new") this.archived.push(title);
    else this.archived = this.archived.filter((t) => t !== title);
  }

  fetch = (input: RequestInfo | URL, init?: RequestInit) =>
    new Promise<Response>((resolve) => {
      const respond = (status: number, body: unknown) =>
        resolve(new Response(JSON.stringify(body), { status }));
      const fail = () => respond(502, { message: "Upstream failed." });

      if (!init?.method || init.method === "GET") {
        // Read right away and answered later: the most stale a list can be.
        const titles = this.titlesIn(this.server);
        const articles = this.articles.filter((a) => titles.includes(a.title));
        const load: Request = {
          name: "load",
          answer: (ok) => {
            this.loads = this.loads.filter((l) => l !== load);
            if (ok) respond(200, { articles, count: articles.length });
            else fail();
          },
        };
        this.loads.push(load);
        return;
      }

      const id = String(input).split("/").pop();
      const title = this.articles.find((a) => a.id === id)?.title;
      const { location } = JSON.parse(String(init.body));
      if (!title) throw new Error(`moving unknown article ${id}`);
      const name = `moving ${title} to ${location}`;
      // Two at once could reach Readwise in either order.
      if (this.moves.some((m) => m.name.startsWith(`moving ${title} `))) {
        throw new Error(`${name} while another move is under way`);
      }
      const move: Request = {
        name,
        answer: (ok) => {
          this.moves = this.moves.filter((m) => m !== move);
          this.settled(title, location, ok);
          if (ok) respond(200, {});
          else fail();
        },
      };
      this.moves.push(move);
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

it("shows exactly what the user left in the inbox, whatever the network does", async () => {
  const scenario = async (size: number, strict: boolean, picks: number[]) => {
    const world = new World(size);
    vi.spyOn(globalThis, "fetch").mockImplementation(world.fetch);
    const trace: string[] = [];

    const check = () => {
      const context = trace.join(", ");
      const ready = ui.status() === "ready";
      const expected = world.titlesIn(world.wanted);
      expect(ui.titles(), context).toEqual(ready ? expected : []);
      expect(ui.count(), context).toBe(ready ? expected.length : null);
      expect(ui.saysEmpty(), context).toBe(ready && !expected.length);
      expect(ui.undo() !== null, context).toBe(world.archived.length > 0);
    };

    const possibleSteps = (): [string, () => void][] => {
      const undo = ui.undo();
      return [
        ...[...world.loads, ...world.moves].flatMap(
          ({ name, answer }): [string, () => void][] => [
            [`${name} succeeds`, () => answer(true)],
            [`${name} fails`, () => answer(false)],
          ],
        ),
        ...ui.titles().map((title): [string, () => void] => [
          `open ${title}`,
          () => {
            world.opened(title);
            ui.open(title);
          },
        ]),
        ...ui
          .refreshers()
          .map((refresh): [string, () => void] => ["refresh", refresh]),
        ...(undo
          ? [
              [
                "undo",
                () => {
                  world.undone();
                  undo();
                },
              ] satisfies [string, () => void],
            ]
          : []),
      ];
    };

    render(strict ? <StrictMode children={<App />} /> : <App />);
    try {
      check();
      for (const pick of picks) {
        const steps = possibleSteps();
        const [name, step] = steps[pick % steps.length];
        trace.push(name);
        await settle(step);
        check();
      }

      // Once everything has answered, Readwise has what the user sees, also after a reload.
      const answerAll = async () => {
        for (;;) {
          const [next] = [...world.moves, ...world.loads];
          if (!next) return;
          await settle(() => next.answer(true));
        }
      };
      trace.push("everything succeeds");
      await answerAll();
      expect(world.titlesIn(world.server), trace.join(", ")).toEqual(
        world.titlesIn(world.wanted),
      );
      trace.push("reload");
      await settle(ui.refreshers()[0]);
      await answerAll();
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
    { numRuns: 300 },
  );
}, 60_000);
