import type { Article } from "./components/articles";

/** What is on screen. Only `ready` has articles, so an error can't be shown over a list. */
export type View =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; articles: Article[] };

export interface State {
  view: View;
  /** The load whose result we want; results of any other load are stale. */
  loadId: number;
  /**
   * Articles that must stay hidden even if a load returns them, because that load may have
   * read the inbox before the archive took effect.
   */
  archives: ReadonlyMap<string, "pending" | "done">;
}

export type Action =
  | { type: "load-ok"; loadId: number; articles: Article[] }
  | { type: "load-fail"; loadId: number; message: string }
  | { type: "click"; id: string }
  | { type: "archive-ok"; id: string }
  | { type: "archive-fail"; id: string; message: string }
  | { type: "retry" };

export const initialState: State = {
  view: { status: "loading" },
  loadId: 1,
  archives: new Map(),
};

/** Record an archive and take the article off the screen if it's there. */
const hide = (state: State, id: string, archive: "pending" | "done"): State => {
  const { view } = state;
  return {
    ...state,
    archives: new Map(state.archives).set(id, archive),
    view:
      view.status === "ready"
        ? { ...view, articles: view.articles.filter((a) => a.id !== id) }
        : view,
  };
};

export const reducer = (state: State, action: Action): State => {
  const awaiting = (loadId: number) =>
    state.view.status === "loading" && state.loadId === loadId;

  switch (action.type) {
    case "load-ok": {
      if (!awaiting(action.loadId)) return state;
      const articles = action.articles.filter((a) => !state.archives.has(a.id));
      return { ...state, view: { status: "ready", articles } };
    }
    case "load-fail":
      if (!awaiting(action.loadId)) return state;
      return { ...state, view: { status: "error", message: action.message } };
    case "click":
      return hide(state, action.id, "pending");
    case "archive-ok":
      return hide(state, action.id, "done");
    case "archive-fail": {
      // A double click sends two requests; once one has succeeded the other can't un-archive.
      if (state.archives.get(action.id) === "done") return state;
      // The error replaces the list. Unhiding the article is what restores it: Retry
      // reloads the inbox, which still has it.
      const archives = new Map(state.archives);
      archives.delete(action.id);
      return {
        ...state,
        archives,
        view: { status: "error", message: action.message },
      };
    }
    case "retry":
      return {
        view: { status: "loading" },
        loadId: state.loadId + 1,
        // The new load starts after finished archives, so the server's word on those is final.
        archives: new Map([...state.archives].filter(([, a]) => a !== "done")),
      };
  }
};
