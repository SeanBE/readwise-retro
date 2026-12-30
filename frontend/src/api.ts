/** Where an article can be moved: out of the inbox, or back into it to undo that. */
export type Destination = "new" | "archive";

/** What api.py's to_article() returns. */
export interface Article {
  id: string;
  url: string;
  title: string;
  site: string;
  author: string;
  summary: string;
  minutes: number | null;
  savedAt: string | null;
  progress: number;
}

export interface Inbox {
  articles: Article[];
  /** All articles in the inbox; more than `articles` when they don't fit on one page. */
  count: number;
}

export interface ApiFailure {
  ok: false;
  /** null when no usable HTTP response arrived (network error, aborted body). */
  status: number | null;
  /** The server's or network's own explanation, when there is one. */
  message: string | null;
}

export type ApiResult<T> = { ok: true; data: T } | ApiFailure;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isArticle = (value: unknown): value is Article =>
  isRecord(value) &&
  [
    value.id,
    value.url,
    value.title,
    value.site,
    value.author,
    value.summary,
  ].every((field) => typeof field === "string") &&
  (value.minutes === null || typeof value.minutes === "number") &&
  (value.savedAt === null || typeof value.savedAt === "string") &&
  typeof value.progress === "number";

/**
 * Never rejects: network errors, non-2xx statuses, bodies that aren't JSON (proxy error
 * pages) and JSON that `decode` turns down (by returning undefined) are all ApiFailures.
 */
const request = async <T>(
  url: string,
  init: RequestInit,
  decode: (body: unknown) => T | undefined,
): Promise<ApiResult<T>> => {
  let status: number;
  let ok: boolean;
  let text: string;
  try {
    const response = await fetch(url, init);
    ({ status, ok } = response);
    text = await response.text();
  } catch (error) {
    const message = error instanceof Error ? error.message : null;
    return { ok: false, status: null, message };
  }

  let body: unknown;
  try {
    // An empty body (e.g. 204) is not a parse failure; decode decides if it's acceptable.
    body = text.trim() ? JSON.parse(text) : undefined;
  } catch {
    return { ok: false, status, message: null };
  }

  const data = ok ? decode(body) : undefined;
  if (data !== undefined) return { ok: true, data };
  const message =
    isRecord(body) && typeof body.message === "string" ? body.message : null;
  return { ok: false, status, message };
};

export const fetchInbox = (): Promise<ApiResult<Inbox>> =>
  request("/api/articles", {}, (body) =>
    isRecord(body) &&
    typeof body.count === "number" &&
    Array.isArray(body.articles) &&
    body.articles.every(isArticle)
      ? { articles: body.articles, count: body.count }
      : undefined,
  );

export const moveArticle = (
  id: string,
  location: Destination,
): Promise<ApiResult<null>> =>
  request(
    `/api/articles/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ location }),
    },
    () => null,
  );
