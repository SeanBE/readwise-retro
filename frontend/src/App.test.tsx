import React from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import App from "./App";
import type { Article } from "./api";
import { openInNewTab } from "./open";

vi.mock("./open", () => ({ openInNewTab: vi.fn() }));

const day = 86_400_000;

function article(
  id: string,
  title: string,
  daysAgo: number,
  extra: Partial<Article> = {},
): Article {
  return {
    id,
    url: `https://example.test/${id}`,
    title,
    site: "example.test",
    author: "",
    summary: "",
    minutes: 5,
    savedAt: new Date(Date.now() - daysAgo * day).toISOString(),
    progress: 0,
    ...extra,
  };
}

interface Call {
  method: string;
  url: string;
  body?: { location: string };
}

/** An in-memory stand-in for the API, recording every request. */
function fakeApi(
  initial: Article[],
  opts: { failMoves?: boolean; failList?: boolean } = {},
) {
  const location = new Map(initial.map((a) => [a.id, "new"]));
  const calls: Call[] = [];
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    });

  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, url, body });
    if (method === "GET") {
      if (opts.failList)
        return json({ message: "Readwise rate limit hit." }, 429);
      const articles = initial.filter((a) => location.get(a.id) === "new");
      return json({ count: articles.length, articles });
    }
    if (opts.failMoves)
      return json({ message: "Readwise returned an error (500)." }, 502);
    location.set(url.slice(url.lastIndexOf("/") + 1), body.location);
    return json({});
  });
  vi.stubGlobal("fetch", fetch);
  return { moves: () => calls.filter((c) => c.method === "PATCH") };
}

const press = (key: string) =>
  act(() => void fireEvent.keyDown(window, { key }));
/** Press a key and hold it until it has repeated twice. */
const hold = (key: string, target: Element | Window = window) =>
  [false, true, true].map((repeat) => {
    let notCancelled = true;
    act(() => {
      notCancelled = fireEvent.keyDown(target, { key, repeat });
    });
    return notCancelled;
  });
const selectedRow = () =>
  document.querySelector('li[aria-current="true"]') as HTMLElement;
const rowTitles = () =>
  [...document.querySelectorAll("li a")].map((a) => a.textContent);

const inbox = [
  article("a1", "Newest article", 1, {
    summary: "A short summary.",
    author: "Ada",
    minutes: 9,
  }),
  article("a2", "Middle article", 10),
  article("a3", "Oldest article", 100, { progress: 0.5 }),
];

async function renderInbox(
  articles = inbox,
  opts?: Parameters<typeof fakeApi>[1],
) {
  const api = fakeApi(articles, opts);
  render(<App />);
  if (articles.length && !opts?.failList)
    await screen.findByText(articles[0].title);
  return api;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("App", () => {
  it("lists the inbox newest first with metadata, count and the selected summary", async () => {
    await renderInbox();

    expect(rowTitles()).toEqual([
      "Newest article",
      "Middle article",
      "Oldest article",
    ]);
    expect(screen.getByText("INBOX").textContent).toBe("INBOX 3");
    expect(
      within(selectedRow()).getByText(/example\.test · 9 min · 1d ago · Ada/),
    ).toBeTruthy();
    expect(within(selectedRow()).getByText("A short summary.")).toBeTruthy();
    expect(screen.getByLabelText("50% read")).toBeTruthy();
    expect(screen.getByText("3 items · ~19 min")).toBeTruthy();
  });

  it("counts a single article as 1 item", async () => {
    await renderInbox();

    press("e");
    press("e");
    expect(screen.getByText(/^1 item · /)).toBeTruthy();
  });

  it("has no Later list or keys", async () => {
    await renderInbox();

    expect(screen.queryByText(/later/i)).toBeNull();
    for (const key of ["l", "i", "1", "2"]) press(key);
    expect(rowTitles()).toHaveLength(3);
  });

  it("moves the selection with j and k, and jumps with g and G", async () => {
    await renderInbox();

    press("k");
    expect(selectedRow().textContent).toContain("Newest article");
    press("j");
    press("j");
    press("j");
    expect(selectedRow().textContent).toContain("Oldest article");
    press("g");
    expect(selectedRow().textContent).toContain("Newest article");
    press("G");
    expect(selectedRow().textContent).toContain("Oldest article");
  });

  it.each(["o", "Enter"])(
    "%s opens the selected article in a new tab and archives it",
    async (key) => {
      const api = await renderInbox();

      press("j");
      press(key);
      expect(openInNewTab).toHaveBeenCalledWith("https://example.test/a2");
      expect(rowTitles()).toEqual(["Newest article", "Oldest article"]);
      await waitFor(() =>
        expect(api.moves()[0]).toMatchObject({
          url: "/api/articles/a2",
          body: { location: "archive" },
        }),
      );
    },
  );

  it.each(["o", "Enter", "e"])(
    "archives only one article while %s is held",
    async (key) => {
      const api = await renderInbox();

      hold(key);
      expect(rowTitles()).toEqual(["Middle article", "Oldest article"]);
      expect(openInNewTab).toHaveBeenCalledTimes(key === "e" ? 0 : 1);
      await waitFor(() => expect(api.moves()).toHaveLength(1));
    },
  );

  it("undoes once while u is held, and keeps help open while ? is held", async () => {
    await renderInbox();

    press("e");
    press("e");
    hold("u");
    expect(rowTitles()).toHaveLength(2);
    hold("?");
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("refreshes once while r is held", async () => {
    await renderInbox();
    const before = vi.mocked(fetch).mock.calls.length;

    hold("r");
    await waitFor(() => expect(screen.queryByText(/refreshing/)).toBeNull());
    expect(vi.mocked(fetch).mock.calls.length - before).toBe(1);
  });

  it("keeps moving the selection while j is held", async () => {
    await renderInbox();

    hold("j");
    expect(selectedRow().textContent).toContain("Oldest article");
  });

  it("lets ↵ press a focused button once, not again while held", async () => {
    await renderInbox();

    const button = screen.getByRole("button", { name: /archive/ });
    expect(hold("Enter", button)).toEqual([true, false, false]);
  });

  it.each([{}, { metaKey: true }])(
    "a click on a title (%o) is left to the browser and archives it",
    async (mods) => {
      const api = await renderInbox();

      const notCancelled = fireEvent.click(
        screen.getByText("Oldest article"),
        mods,
      );
      expect(notCancelled).toBe(true);
      expect(openInNewTab).not.toHaveBeenCalled();
      await waitFor(() =>
        expect(api.moves()[0]).toMatchObject({ url: "/api/articles/a3" }),
      );
    },
  );

  it("archives with e and puts the article back with u", async () => {
    const api = await renderInbox();

    press("j");
    press("e");
    expect(rowTitles()).toEqual(["Newest article", "Oldest article"]);
    expect(screen.getByText("INBOX").textContent).toBe("INBOX 2");
    expect(screen.getByRole("status").textContent).toMatch(
      /archived: Middle article/,
    );
    expect(openInNewTab).not.toHaveBeenCalled();
    await waitFor(() => expect(api.moves()).toHaveLength(1));

    press("u");
    expect(rowTitles()).toEqual([
      "Newest article",
      "Middle article",
      "Oldest article",
    ]);
    expect(selectedRow().textContent).toContain("Middle article");
    await waitFor(() => expect(api.moves()).toHaveLength(2));
    expect(api.moves()[1]).toMatchObject({
      url: "/api/articles/a2",
      body: { location: "new" },
    });
  });

  it("restores the article and reports the error when archiving fails", async () => {
    await renderInbox(inbox, { failMoves: true });

    press("e");
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toMatch(
        /couldn't archive/,
      ),
    );
    expect(rowTitles()).toEqual([
      "Newest article",
      "Middle article",
      "Oldest article",
    ]);
  });

  it("toggles the sort order with s and remembers it", async () => {
    await renderInbox();

    press("s");
    expect(rowTitles()).toEqual([
      "Oldest article",
      "Middle article",
      "Newest article",
    ]);
    expect(localStorage.getItem("readwise-retro:sort")).toBe("oldest");
  });

  it("shows inbox zero when there's nothing left", async () => {
    await renderInbox([]);

    expect(await screen.findByText("INBOX ZERO")).toBeTruthy();
  });

  it("shows the error with a retry when the first load fails", async () => {
    await renderInbox(inbox, { failList: true });

    expect(await screen.findByText("! Readwise rate limit hit.")).toBeTruthy();
    fakeApi(inbox);
    press("r");
    expect(await screen.findByText("Newest article")).toBeTruthy();
  });

  it("opens and closes help", async () => {
    await renderInbox();

    press("?");
    expect(
      screen.getByRole("dialog", { name: "Keyboard shortcuts" }),
    ).toBeTruthy();
    press("Escape");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("archives both when two titles are clicked in the same tick", async () => {
    const api = await renderInbox(inbox.slice(0, 2));
    const [first, second] = [
      screen.getByText("Newest article"),
      screen.getByText("Middle article"),
    ];

    // Both are handled before React re-renders, so both see the same render's state.
    act(() => {
      first.click();
      second.click();
    });

    expect(screen.getByText("INBOX ZERO")).toBeTruthy();
    await waitFor(() => expect(api.moves()).toHaveLength(2));
  });

  it("keeps the list when a refresh fails", async () => {
    await renderInbox();
    fakeApi(inbox, { failList: true });

    press("r");
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe(
        "couldn't refresh: Readwise rate limit hit.",
      ),
    );
    expect(rowTitles()).toHaveLength(3);
  });
});
