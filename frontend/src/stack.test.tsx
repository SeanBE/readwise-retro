/**
 * The real frontend against the real api.py against the fake Readwise: nothing in between is
 * mocked, so a change to either side of /api that the other doesn't follow fails here.
 */
import React from "react";
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { startStack } from "../devstack.js";
import App from "./App";
import { ui } from "./testing";

const INBOX = [1, 2, 3, 4, 5].map((i) => `Fake article ${i}`);

const load = async () => {
  cleanup();
  render(<App />);
  // The timeout scenario takes READWISE_TIMEOUT (3s in `just api`).
  await waitFor(() => expect(ui.status()).not.toBe("loading"), {
    timeout: 10_000,
  });
};

describe.each([
  ["ok", { titles: INBOX }],
  ["empty", { titles: [] }],
  [
    "malformed-items",
    { titles: ["https://example.com/untitled", "Good item"] },
  ],
  ["archive-404", { titles: INBOX }],
  ["archive-500", { titles: INBOX }],
  ["html-500", { error: "Readwise returned an error (500)." }],
  ["rate-limit", { error: "Try again in 30 seconds." }],
  ["unauthorized", { error: "Readwise rejected the token." }],
  ["timeout", { error: "Could not reach Readwise." }],
])("%s", (scenario, expected: { titles?: string[]; error?: string }) => {
  let stack: ReturnType<typeof startStack>;
  let moves: Promise<Response>[];

  beforeEach(async () => {
    stack = startStack("api", scenario);
    const url = await stack.ready();
    moves = [];
    const realFetch = globalThis.fetch;
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const response = realFetch(new URL(String(input), url), init);
      if (init?.method && init.method !== "GET") moves.push(response);
      return response;
    });
    vi.spyOn(window, "open").mockReturnValue(null);
  }, 70_000);

  afterEach(async () => {
    cleanup();
    vi.restoreAllMocks();
    await stack.stop();
  }, 10_000);

  it("shows the inbox or the error, and archives what's opened", async () => {
    await load();
    if (expected.error) {
      expect(ui.status()).toBe("error");
      expect(ui.has(expected.error)).toBe(true);
      expect(ui.titles()).toEqual([]);
      return;
    }

    expect(ui.titles()).toEqual(expected.titles);
    expect(ui.count()).toBe(expected.titles?.length);
    const [first, ...rest] = ui.titles();
    expect(ui.saysEmpty()).toBe(!first);
    if (!first) return;

    ui.open(first);
    expect(ui.titles()).toEqual(rest);
    expect(moves).toHaveLength(1);
    const { ok } = await moves[0];

    if (scenario === "archive-500") {
      expect(ok).toBe(false);
      await waitFor(() =>
        expect(ui.has("Readwise returned an error (500).")).toBe(true),
      );
      await load();
      expect(ui.titles()).toEqual(INBOX);
    } else {
      expect(ok).toBe(true);
      expect(ui.status()).toBe("ready");
    }
    if (scenario === "ok") {
      await load();
      expect(ui.titles()).toEqual(rest);

      // And back: undo what's opened next.
      ui.open(rest[0]);
      ui.undo()?.();
      expect(ui.titles()).toEqual(rest);
      await waitFor(() => expect(moves).toHaveLength(3));
      expect((await moves[2]).ok).toBe(true);
      await load();
      expect(ui.titles()).toEqual(rest);
    }
  }, 20_000);
});
