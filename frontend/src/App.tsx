import React, { useEffect, useReducer, useRef, useState } from "react";

import { ApiFailure, fetchInbox, moveArticle } from "./api";
import { ArticleRow } from "./components/articles";
import {
  Empty,
  ErrorScreen,
  Header,
  Help,
  Key,
  Loading,
  StatusBar,
} from "./components/screens";
import { duration } from "./format";
import { openInNewTab } from "./open";
import { inbox, initialState, reducer } from "./state";

const NOTICE_MS = 6000;
const SORT_KEY = "readwise-retro:sort";
/** Keys that keep acting while held down. */
const REPEATING_KEYS = new Set(["j", "k", "ArrowDown", "ArrowUp"]);

const savedSort = () =>
  localStorage.getItem(SORT_KEY) === "oldest" ? "oldest" : "newest";

const explain = ({ status, message }: ApiFailure) =>
  message ||
  (status
    ? `Request failed with status ${status}.`
    : "Could not reach the server. Is it running?");

const App: React.FC = () => {
  const [state, dispatch] = useReducer(reducer, null, () =>
    initialState(savedSort()),
  );
  const [help, setHelp] = useState(false);
  const { view, loadId, loading, moves, sort, notice } = state;

  // Runs once per loadId: on mount and after each refresh.
  useEffect(() => {
    fetchInbox().then((result) =>
      dispatch(
        result.ok
          ? { type: "load-ok", loadId, inbox: result.data, at: Date.now() }
          : { type: "load-fail", loadId, message: explain(result) },
      ),
    );
  }, [loadId]);

  // Send the requests the reducer has asked for, each once.
  const lastSent = useRef(0);
  useEffect(() => {
    const sent = lastSent.current;
    for (const { article, request } of moves.values()) {
      if (!request || request.id <= sent) continue;
      lastSent.current = Math.max(lastSent.current, request.id);
      const { id } = article;
      moveArticle(id, request.to).then((result) =>
        dispatch(
          result.ok
            ? { type: "move-ok", id }
            : { type: "move-fail", id, message: explain(result) },
        ),
      );
    }
  }, [moves]);

  useEffect(() => localStorage.setItem(SORT_KEY, sort), [sort]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(
      () => dispatch({ type: "dismiss", noticeId: notice.id }),
      NOTICE_MS,
    );
    return () => window.clearTimeout(timer);
  }, [notice]);

  const { articles = [], count = null } = inbox(state) ?? {};
  const selected = articles.at(state.cursor);
  const last = articles.length - 1;

  const select = (index: number) => dispatch({ type: "select", index });
  const refresh = () => dispatch({ type: "refresh" });
  const undo = () => dispatch({ type: "undo" });
  const toggleSort = () =>
    dispatch({ type: "sort", sort: sort === "newest" ? "oldest" : "newest" });
  const archive = () => {
    if (selected) dispatch({ type: "archive", id: selected.id });
  };
  const open = () => {
    if (!selected) return;
    openInNewTab(selected.url);
    archive();
  };
  const down = () => select(state.cursor + 1);
  const up = () => select(state.cursor - 1);
  const first = () => select(0);
  const bottom = () => select(last);

  const keys: Key[] = [
    {
      keys: "o",
      label: "open in new tab + archive (or ↵)",
      short: "open",
      run: open,
      hint: true,
      disabled: !selected,
    },
    {
      keys: "e",
      label: "archive without opening",
      short: "archive",
      run: archive,
      hint: true,
      disabled: !selected,
    },
    {
      keys: "u",
      label: "undo last archive",
      short: "undo",
      run: undo,
      hint: true,
      disabled: state.undo.length === 0,
    },
    { keys: "j k", label: "down / up (or ↓ ↑)" },
    { keys: "g G", label: "first / last" },
    { keys: "s", label: "sort newest / oldest first" },
    { keys: "r", label: "refresh", run: refresh, hint: true },
    { keys: "?", label: "help", run: () => setHelp((h) => !h), hint: true },
  ];

  // Re-subscribes after every render, so the handler always sees the current state.
  useEffect(() => {
    const actions = new Map([
      ["j", down],
      ["ArrowDown", down],
      ["k", up],
      ["ArrowUp", up],
      ["g", first],
      ["Home", first],
      ["G", bottom],
      ["End", bottom],
      ["o", open],
      ["Enter", open],
      ["e", archive],
      ["u", undo],
      ["r", refresh],
      ["s", toggleSort],
      ["?", () => setHelp(true)],
    ]);
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      // Holding a key a moment too long mustn't archive one article after another. Cancelled
      // too, or the browser would keep pressing a focused button or link while ↵ is held.
      if (e.repeat && actions.has(e.key) && !REPEATING_KEYS.has(e.key)) {
        e.preventDefault();
        return;
      }
      if (help) {
        if (e.key === "Escape" || e.key === "?") setHelp(false);
        return;
      }
      // Let a focused button handle its own activation keys.
      if (
        (e.key === "Enter" || e.key === " ") &&
        e.target instanceof Element &&
        e.target.closest("button")
      ) {
        return;
      }
      const action = actions.get(e.key);
      if (!action) return;
      e.preventDefault();
      action();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const minutes = articles.reduce((sum, a) => sum + (a.minutes ?? 0), 0);
  const summary = [
    loading && view.status === "ready" && "refreshing…",
    count !== null &&
      count > articles.length &&
      `showing ${articles.length} of ${count}`,
    articles.length > 0 &&
      `${articles.length} ${articles.length === 1 ? "item" : "items"} · ~${duration(minutes)}`,
  ]
    .filter(Boolean)
    .join(" · ");

  const body = () => {
    switch (view.status) {
      case "loading":
        return <Loading />;
      case "error":
        return <ErrorScreen message={view.message} onRetry={refresh} />;
      case "ready":
        if (!articles.length) return <Empty checkedAt={view.checkedAt} />;
        return (
          <ul className="py-1">
            {articles.map((article, i) => (
              <ArticleRow
                key={article.id}
                article={article}
                index={i}
                selected={article === selected}
                onSelect={() => select(i)}
                onOpen={() => dispatch({ type: "archive", id: article.id })}
              />
            ))}
          </ul>
        );
    }
  };

  return (
    <div className="flex h-screen justify-center p-2 font-mono sm:p-4">
      <div className="relative flex w-full max-w-4xl flex-col border-2 border-double border-phosphor">
        <Header
          count={count}
          sortLabel={sort === "newest" ? "newest first" : "oldest first"}
          onSort={toggleSort}
        />
        <main className="min-h-0 flex-1 overflow-y-auto">{body()}</main>
        <StatusBar keys={keys} notice={notice} summary={summary} />
        {help && <Help keys={keys} onClose={() => setHelp(false)} />}
      </div>
    </div>
  );
};

export default App;
