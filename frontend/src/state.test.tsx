import React from "react";
import { cleanup, render } from "@testing-library/react";
import * as fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";

import { Screen } from "./App";
import type { Article } from "./components/articles";
import { Action, initialState, reducer } from "./state";

/** The reducer plus a model of everything outside it: the real inbox and the network. */
class Simulation {
  state = initialState;
  inbox: Article[];
  loads: { loadId: number; snapshot: Article[] }[] = [];
  archiving: string[] = [];
  archived = new Set<string>();
  trace: string[] = [];

  constructor(size: number) {
    this.inbox = Array.from({ length: size }, (_, i) => ({
      id: `a${i}`,
      title: `Article ${i}`,
      url: `https://example.com/${i}`,
    }));
    this.startLoad();
  }

  startLoad() {
    // The worst case for staleness: the server reads the inbox as soon as it's asked.
    this.loads.push({ loadId: this.state.loadId, snapshot: this.inbox });
  }

  dispatch(action: Action) {
    this.trace.push(
      [
        action.type,
        "loadId" in action && action.loadId,
        "id" in action && action.id,
      ]
        .filter(Boolean)
        .join(" "),
    );
    const { loadId } = this.state;
    this.state = reducer(this.state, action);
    if (this.state.loadId !== loadId) this.startLoad();
  }

  /** Everything that could happen next, given the screen and what's in flight. */
  possibleSteps(): (() => void)[] {
    const { view } = this.state;
    return [
      ...this.loads.flatMap((load) => {
        const { loadId, snapshot } = load;
        const settle = (action: Action) => () => {
          this.loads = this.loads.filter((l) => l !== load);
          this.dispatch(action);
        };
        return [
          settle({ type: "load-ok", loadId, articles: snapshot }),
          settle({ type: "load-fail", loadId, message: "load failed" }),
        ];
      }),
      ...this.archiving.flatMap((id) => {
        const settle = (action: Action) => () => {
          this.archiving = this.archiving.filter((a) => a !== id);
          if (action.type === "archive-ok") {
            this.inbox = this.inbox.filter((a) => a.id !== id);
            this.archived.add(id);
          }
          this.dispatch(action);
        };
        return [
          settle({ type: "archive-ok", id }),
          settle({ type: "archive-fail", id, message: "archive failed" }),
        ];
      }),
      ...(view.status === "ready" ? view.articles : []).map(({ id }) => () => {
        this.archiving.push(id);
        this.dispatch({ type: "click", id });
      }),
      ...(view.status === "error"
        ? [() => this.dispatch({ type: "retry" })]
        : []),
    ];
  }
}

const noop = () => undefined;

describe("state", () => {
  afterEach(cleanup);

  it("keeps the screen consistent with the inbox for any order of events", async () => {
    const { container, rerender } = render(<div />);

    const check = (sim: Simulation) => {
      const { view } = sim.state;
      const trace = sim.trace.join(", ");
      rerender(<Screen view={view} onArticleClick={noop} onRetry={noop} />);
      const shown = [...container.querySelectorAll("a")].map(
        (a) => a.textContent,
      );
      const titles = (articles: Article[]) => articles.map((a) => a.title);

      // Never both shown and archived.
      const archived = [...sim.archived].map((id) => `Article ${id.slice(1)}`);
      expect(
        shown.filter((t) => t && archived.includes(t)),
        trace,
      ).toEqual([]);

      // A list is exactly the inbox minus what's being archived, so an article whose
      // archive failed is back as soon as there is a list again.
      const expected = sim.inbox.filter((a) => !sim.archiving.includes(a.id));
      expect(shown, trace).toEqual(
        view.status === "ready" ? titles(expected) : [],
      );

      expect(container.textContent?.includes("No more articles."), trace).toBe(
        view.status === "ready" && expected.length === 0,
      );
      expect(container.querySelector("button") !== null, trace).toBe(
        view.status === "error",
      );
    };

    // Each number picks one of the steps possible at that point.
    const choices = fc.array(fc.nat(), { maxLength: 30, size: "max" });
    await fc.assert(
      fc.property(fc.nat(4), choices, (size, picks) => {
        const sim = new Simulation(size);
        check(sim);
        for (const pick of picks) {
          const steps = sim.possibleSteps();
          if (!steps.length) break;
          steps[pick % steps.length]();
          check(sim);
        }
      }),
      { numRuns: 1000 },
    );
  });

  // Needs a precise 11-step order that the random runs above practically never hit.
  it("ignores the result of a load that a retry has replaced", () => {
    const [a, b, c] = ["a", "b", "c"].map((id) => ({
      id,
      title: id,
      url: `https://example.com/${id}`,
    }));
    const actions: Action[] = [
      { type: "load-ok", loadId: 1, articles: [a, b, c] },
      { type: "click", id: "a" },
      { type: "click", id: "b" },
      { type: "click", id: "c" },
      { type: "archive-fail", id: "a", message: "rate limited" },
      { type: "retry" },
      // Load 2 has read the inbox, b included, but is slow to answer.
      { type: "archive-ok", id: "b" },
      { type: "archive-fail", id: "c", message: "rate limited" },
      { type: "retry" },
      { type: "load-ok", loadId: 2, articles: [a, b, c] },
      { type: "load-ok", loadId: 3, articles: [a, c] },
    ];
    const views = actions.map(
      (_, i) => actions.slice(0, i + 1).reduce(reducer, initialState).view,
    );
    expect(views.at(-2)).toEqual({ status: "loading" });
    expect(views.at(-1)).toEqual({ status: "ready", articles: [a, c] });
  });

  it("ignores a late failure of a duplicate archive request", () => {
    const article = { id: "a", title: "A", url: "https://example.com/a" };
    const actions: Action[] = [
      { type: "load-ok", loadId: 1, articles: [article] },
      // Two clicks before React re-renders send two requests for the same article.
      { type: "click", id: "a" },
      { type: "click", id: "a" },
      { type: "archive-ok", id: "a" },
      { type: "archive-fail", id: "a", message: "rate limited" },
    ];
    expect(actions.reduce(reducer, initialState).view).toEqual({
      status: "ready",
      articles: [],
    });
  });
});
