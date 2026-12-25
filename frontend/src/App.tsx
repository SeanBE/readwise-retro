import React, { useEffect, useReducer } from "react";

import { ApiFailure, archiveArticle, fetchArticles } from "./api";
import { ArticleItem } from "./components/articles";
import { View, initialState, reducer } from "./state";

const loadErrorMessage = ({ status, message }: ApiFailure) =>
  message ||
  (status
    ? `Request failed with status ${status}.`
    : "Request failed. Please try again.");

const archiveErrorMessage = ({ status, message }: ApiFailure) =>
  message ||
  (status
    ? `Failed to archive article (status ${status}).`
    : "Failed to archive article. Check API.");

interface ScreenProps {
  view: View;
  onArticleClick: (id: string) => void;
  onRetry: () => void;
}

const ScreenBody = ({ view, onArticleClick, onRetry }: ScreenProps) => {
  switch (view.status) {
    case "loading":
      return <div className="text-orange-500 font-thin">Loading...</div>;
    case "error":
      return (
        <div className="text-orange-500 flex flex-col items-center justify-center h-full">
          <div className="font-thin mb-3">{view.message}</div>
          <button
            onClick={onRetry}
            type="button"
            className="border border-orange-500 px-3 py-1 uppercase font-bold tracking-wide hover:bg-orange-500 hover:text-black"
          >
            Retry
          </button>
        </div>
      );
    case "ready":
      if (view.articles.length === 0) {
        return (
          <div className="text-orange-500 font-thin">No more articles.</div>
        );
      }
      return view.articles.map((article) => (
        <ArticleItem
          key={article.id}
          article={article}
          handleClick={onArticleClick}
        />
      ));
  }
};

export const Screen = (props: ScreenProps) => (
  <div className="h-screen flex items-center flex-col font-mono p-1">
    <div className="flex-grow-0 sm:w-2/3 md:w-1/2 text-center bg-orange-500 uppercase font-bold mt-4">
      $ WELCOME TO READWISE RETRO
    </div>
    <div className="flex-grow flex-shrink-0 flex flex-col sm:w-2/3 md:w-1/2 border-orange-500 mt-4 p-2 border-2 mb-4">
      <ScreenBody {...props} />
    </div>
  </div>
);

const App: React.FC = () => {
  const [{ view, loadId }, dispatch] = useReducer(reducer, initialState);

  // Runs once per loadId: on mount and after each retry.
  useEffect(() => {
    fetchArticles().then((result) =>
      dispatch(
        result.ok
          ? { type: "load-ok", loadId, articles: result.data }
          : {
              type: "load-fail",
              loadId,
              message: loadErrorMessage(result),
            },
      ),
    );
  }, [loadId]);

  const handleClick = (id: string) => {
    dispatch({ type: "click", id });
    archiveArticle(id).then((result) =>
      dispatch(
        result.ok
          ? { type: "archive-ok", id }
          : { type: "archive-fail", id, message: archiveErrorMessage(result) },
      ),
    );
  };

  return (
    <Screen
      view={view}
      onArticleClick={handleClick}
      onRetry={() => dispatch({ type: "retry" })}
    />
  );
};

export default App;
