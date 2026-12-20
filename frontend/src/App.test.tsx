import React from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import App from "./App";

const ARTICLES = [
  { id: "a1", url: "https://example.com/1", title: "First article" },
  { id: "a2", url: "https://example.com/2", title: "Second article" },
];

const json = (status: number, body: unknown) =>
  Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
  );

// Archive requests never settle unless a test says otherwise, like a slow network.
const pending = () => new Promise<Response>(() => undefined);

type Handler = (url: string, init?: RequestInit) => Promise<Response>;

const mockFetch = (handler: Handler) =>
  vi
    .spyOn(globalThis, "fetch")
    .mockImplementation((input: RequestInfo | URL, init?: RequestInit) =>
      handler(String(input), init),
    );

const listThenArchive =
  (archive: () => Promise<Response>): Handler =>
  (url, init) =>
    init?.method === "DELETE" ? archive() : json(200, { articles: ARTICLES });

describe("App", () => {
  beforeEach(() => {
    // Opening the article in a new tab isn't under test (and jsdom can't navigate).
    vi.spyOn(window, "open").mockImplementation(() => null);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("shows 'No more articles.' when the last two are clicked in the same tick", async () => {
    mockFetch(listThenArchive(pending));
    render(<App />);
    const first = await screen.findByText("First article");
    const second = screen.getByText("Second article");

    // Both clicks are handled before React re-renders, so both handlers see the
    // same render's state.
    act(() => {
      first.click();
      second.click();
    });

    expect(screen.queryByText("First article")).toBeNull();
    expect(screen.queryByText("Second article")).toBeNull();
    expect(screen.getByText("No more articles.")).toBeTruthy();
  });

  it("shows 'No more articles.' for an empty inbox, after loading", async () => {
    mockFetch(() => json(200, { articles: [] }));
    render(<App />);
    expect(screen.getByText("Loading...")).toBeTruthy();
    expect(await screen.findByText("No more articles.")).toBeTruthy();
  });

  it("restores the article and shows the error when archiving fails", async () => {
    const fetchMock = mockFetch(
      listThenArchive(() =>
        json(500, { message: "Readwise returned an error (500)." }),
      ),
    );
    render(<App />);
    (await screen.findByText("First article")).click();

    expect(
      await screen.findByText("Readwise returned an error (500)."),
    ).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith("/api/articles/a1", {
      method: "DELETE",
    });

    // The error screen hides the list; after Retry the article is still there.
    act(() => screen.getByText("Retry").click());
    expect(await screen.findByText("First article")).toBeTruthy();
    expect(screen.getByText("Second article")).toBeTruthy();
  });
});
