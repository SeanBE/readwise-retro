import { afterEach, describe, expect, it, vi } from "vitest";

import { fetchInbox, moveArticle } from "./api";

const respond = (status: number, body: string | null) =>
  vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response(body, { status }));

const failure = (status: number | null, message: string | null) => ({
  ok: false,
  status,
  message,
});

describe("api client", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns the articles", async () => {
    const article = {
      id: "a",
      title: "A",
      url: "https://example.com",
      site: "example.com",
      author: "",
      summary: "",
      minutes: null,
      savedAt: null,
      progress: 0,
    };
    const inbox = { articles: [article], count: 1 };
    respond(200, JSON.stringify(inbox));
    expect(await fetchInbox()).toEqual({ ok: true, data: inbox });
  });

  it("accepts an empty body when moving", async () => {
    respond(204, null);
    expect(await moveArticle("a", "archive")).toEqual({ ok: true, data: null });
  });

  it.each([
    ["error with a message", 429, '{"message":"Slow down."}', "Slow down."],
    ["error without a message", 500, "{}", null],
    ["HTML error page", 502, "<html>Bad gateway</html>", null],
    ["HTML with a 200", 200, "<html>Log in</html>", null],
    ["empty list body", 200, "", null],
    ["JSON null", 200, "null", null],
    ["wrong shape", 200, '{"count":1,"articles":[{"id":"a"}]}', null],
  ])("turns %s into a failure", async (_name, status, body, message) => {
    respond(status, body);
    expect(await fetchInbox()).toEqual(failure(status, message));
  });

  it("turns a network error into a failure", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(
      new TypeError("Failed to fetch"),
    );
    expect(await fetchInbox()).toEqual(failure(null, "Failed to fetch"));
  });
});
