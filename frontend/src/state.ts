import type { Article, Destination, Inbox } from "./api";
import { truncate } from "./format";

const UNDO_LIMIT = 50;

/** What fills the screen. Only `ready` has articles, so an error can't replace a list. */
export type View =
  | { status: "loading" }
  | { status: "error"; message: string }
  /** The inbox as last loaded; `inbox()` applies the moves made since. */
  | { status: "ready"; loaded: Inbox; checkedAt: number };

/**
 * An article the user has moved. `want` is where they last put it and `server` where Readwise
 * last confirmed it to be. While those differ one request is on its way, never two, so
 * archiving and quickly undoing can't reach Readwise in the wrong order.
 */
export interface Move {
  article: Article;
  want: Destination;
  server: Destination;
  request: { id: number; to: Destination } | null;
}

export interface Notice {
  id: number;
  text: string;
  error: boolean;
}

export type Sort = "newest" | "oldest";

export interface State {
  view: View;
  /** The load whose result we want; results of any other load are stale. */
  loadId: number;
  loading: boolean;
  moves: ReadonlyMap<string, Move>;
  /** Archived articles, the next one to undo last. */
  undo: readonly Article[];
  sort: Sort;
  /** Index of the selected article in `inbox().articles`. */
  cursor: number;
  notice: Notice | null;
  /** The last id given to a move request or notice. */
  lastId: number;
}

export type Action =
  | { type: "refresh" }
  | { type: "load-ok"; loadId: number; inbox: Inbox; at: number }
  | { type: "load-fail"; loadId: number; message: string }
  | { type: "archive"; id: string }
  | { type: "undo" }
  | { type: "move-ok"; id: string }
  | { type: "move-fail"; id: string; message: string }
  | { type: "select"; index: number }
  | { type: "sort"; sort: Sort }
  | { type: "dismiss"; noticeId: number };

export const initialState = (sort: Sort): State => ({
  view: { status: "loading" },
  loadId: 1,
  loading: true,
  moves: new Map(),
  undo: [],
  sort,
  cursor: 0,
  notice: null,
  lastId: 0,
});

const applyMoves = (loaded: Inbox, moves: Iterable<Move>): Inbox => {
  let { articles, count } = loaded;
  for (const { article, want } of moves) {
    const others = articles.filter((a) => a.id !== article.id);
    const present = others.length < articles.length;
    if (want === "archive" && present) {
      articles = others;
      count -= 1;
    } else if (want === "new" && !present) {
      articles = [...articles, article];
      count += 1;
    }
  }
  return { articles, count };
};

const savedTime = (a: Article) => (a.savedAt && Date.parse(a.savedAt)) || 0;

/** The inbox as the user sees it, or null while there is no list. */
export const inbox = ({ view, moves, sort }: State): Inbox | null => {
  if (view.status !== "ready") return null;
  const { articles, count } = applyMoves(view.loaded, moves.values());
  const newestFirst = (a: Article, b: Article) => savedTime(b) - savedTime(a);
  return {
    articles: articles.toSorted(
      sort === "newest" ? newestFirst : (a, b) => newestFirst(b, a),
    ),
    count,
  };
};

const clampCursor = (state: State): State => {
  const last = (inbox(state)?.articles.length ?? 0) - 1;
  const cursor = Math.max(0, Math.min(state.cursor, last));
  return cursor === state.cursor ? state : { ...state, cursor };
};

const notify = (state: State, text: string, error = false): State => {
  const id = state.lastId + 1;
  return { ...state, lastId: id, notice: { id, text, error } };
};

/** Store a move, starting a request if one is needed and none is under way. */
const putMove = (state: State, move: Move): State => {
  const start = !move.request && move.want !== move.server;
  const id = state.lastId + 1;
  const request = start ? { id, to: move.want } : move.request;
  return {
    ...state,
    lastId: start ? id : state.lastId,
    moves: new Map(state.moves).set(move.article.id, { ...move, request }),
  };
};

const undoable = (state: State, article: Article): State => ({
  ...state,
  undo: [...state.undo.filter((a) => a.id !== article.id), article].slice(
    -UNDO_LIMIT,
  ),
});

const reduce = (state: State, action: Action): State => {
  switch (action.type) {
    case "refresh": {
      // The new load starts after finished moves, so its answer on those is final. Until it
      // arrives they become part of the list it will replace.
      const moves = [...state.moves.values()];
      const { view } = state;
      return {
        ...state,
        loadId: state.loadId + 1,
        loading: true,
        moves: new Map(
          moves.filter((m) => m.request).map((m) => [m.article.id, m]),
        ),
        view:
          view.status === "ready"
            ? {
                ...view,
                loaded: applyMoves(
                  view.loaded,
                  moves.filter((m) => !m.request),
                ),
              }
            : { status: "loading" },
      };
    }

    case "load-ok":
      if (action.loadId !== state.loadId || !state.loading) return state;
      return {
        ...state,
        loading: false,
        view: { status: "ready", loaded: action.inbox, checkedAt: action.at },
      };

    case "load-fail": {
      if (action.loadId !== state.loadId || !state.loading) return state;
      const next = { ...state, loading: false };
      // With a list on screen a failed refresh is a message, not a takeover.
      return state.view.status === "ready"
        ? notify(next, `couldn't refresh: ${action.message}`, true)
        : { ...next, view: { status: "error", message: action.message } };
    }

    case "archive": {
      const article = inbox(state)?.articles.find((a) => a.id === action.id);
      if (!article) return state; // e.g. a second click before the first re-render
      const move = state.moves.get(article.id) ?? {
        article,
        server: "new",
        request: null,
      };
      return notify(
        undoable(putMove(state, { ...move, want: "archive" }), article),
        `archived: ${truncate(article.title, 48)} · [u] undo`,
      );
    }

    case "undo": {
      const article = state.undo.at(-1);
      if (!article) return notify(state, "nothing to undo");
      const move = state.moves.get(article.id) ?? {
        article,
        server: "archive",
        request: null,
      };
      const next = putMove(
        { ...state, undo: state.undo.slice(0, -1) },
        { ...move, want: "new" },
      );
      const cursor = inbox(next)?.articles.findIndex(
        (a) => a.id === article.id,
      );
      return notify(
        { ...next, cursor: cursor ?? 0 },
        `restored: ${truncate(article.title, 48)}`,
      );
    }

    case "move-ok": {
      const move = state.moves.get(action.id);
      if (!move?.request) return state;
      return putMove(state, {
        ...move,
        server: move.request.to,
        request: null,
      });
    }

    case "move-fail": {
      const move = state.moves.get(action.id);
      if (!move?.request) return state;
      const { article, want, server, request } = move;
      const next = putMove(state, { ...move, want: server, request: null });
      // The user has changed their mind since, so this is where they want it anyway.
      if (want !== request.to) return next;
      return request.to === "archive"
        ? notify(
            { ...next, undo: next.undo.filter((a) => a.id !== article.id) },
            `couldn't archive: ${action.message}`,
            true,
          )
        : notify(
            undoable(next, article),
            `couldn't restore: ${action.message}`,
            true,
          );
    }

    case "select":
      return { ...state, cursor: action.index };

    case "sort":
      return { ...state, sort: action.sort };

    case "dismiss":
      return state.notice?.id === action.noticeId
        ? { ...state, notice: null }
        : state;
  }
};

export const reducer = (state: State, action: Action): State =>
  clampCursor(reduce(state, action));
