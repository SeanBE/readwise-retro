import React, { useState, useEffect, useCallback } from "react";

import { Article, ArticleItem } from "./components/articles";

interface ApiBody {
  message?: string;
  articles?: Article[];
}

interface ApiResponse {
  status: number;
  ok: boolean;
  data: ApiBody;
}

interface ApiError {
  ok: false;
  status: number | null;
  message?: string;
}

const parseJSON = (response: Response): Promise<ApiResponse> =>
  response.text().then((text: string) => {
    // Empty bodies (e.g. 204) are fine; non-JSON bodies (proxy error pages,
    // HTML 5xx) are treated as failures instead of leaving the promise hanging.
    let data: ApiBody = {};
    let parsed = true;
    if (text.trim()) {
      try {
        data = JSON.parse(text);
      } catch {
        parsed = false;
      }
    }
    return {
      status: response.status,
      ok: response.ok && parsed,
      data: data ?? {},
    };
  });

const request = (url: string, options: RequestInit) => {
  //https://github.com/github/fetch/issues/203#issuecomment-266034180
  return new Promise<ApiResponse>((resolve, reject) => {
    return fetch(url, options)
      .then(parseJSON)
      .then((res) => {
        if (res.ok) {
          return resolve(res);
        }
        const err: ApiError = {
          ok: false,
          status: res.status,
          message: res.data.message,
        };
        return reject(err);
      })
      .catch((error: Error) => {
        const err: ApiError = {
          ok: false,
          status: null,
          message: error.message,
        };
        reject(err);
      });
  });
};

const App: React.FC = () => {
  const [allArticles, setArticles] = useState<Article[]>([]);
  // Starts true so the first paint shows "Loading..." rather than an empty inbox.
  const [isFetching, setIsFetching] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string>("");
  const [isError, setIsError] = useState(false);

  const setError = useCallback((msg: string) => {
    setErrorMessage(msg);
    setIsError(true);
  }, []);
  const clearError = useCallback(() => {
    setErrorMessage("");
    setIsError(false);
  }, []);

  const fetchArticles = useCallback(() => {
    clearError();
    setIsFetching(true);
    return request("/api/articles", {})
      .then((res) => {
        setArticles(res.data.articles ?? []);
      })
      .catch((error: ApiError | undefined) => {
        const { status, message } = error || {};
        const effectiveMessage =
          message ||
          (status
            ? `Request failed with status ${status}.`
            : "Request failed. Please try again.");
        setError(effectiveMessage);
      })
      .then(() => setIsFetching(false));
  }, [clearError, setError]);

  useEffect(() => {
    fetchArticles();
  }, [fetchArticles]);

  const handleClick = (id: string) => {
    const article = allArticles.find((a) => a.id === id);
    setArticles((existing: Article[]) => existing.filter((a) => a.id !== id));
    request(`/api/articles/${id}`, { method: "DELETE" }).catch(
      (error: ApiError | undefined) => {
        const { status, message } = error || {};
        const effectiveMessage =
          message ||
          (status
            ? `Failed to archive article (status ${status}).`
            : "Failed to archive article. Check API.");
        if (article) {
          setArticles((existing: Article[]) => [article, ...existing]);
        }
        setError(effectiveMessage);
      },
    );
  };

  const handleRetry = () => {
    fetchArticles();
  };

  return (
    <div className="h-screen flex items-center flex-col font-mono p-1">
      <div className="flex-grow-0 sm:w-2/3 md:w-1/2 text-center bg-orange-500 uppercase font-bold mt-4">
        $ WELCOME TO READWISE RETRO
      </div>
      <div className="flex-grow flex-shrink-0 flex flex-col sm:w-2/3 md:w-1/2 border-orange-500 mt-4 p-2 border-2 mb-4">
        {isError ? (
          <div className="text-orange-500 flex flex-col items-center justify-center h-full">
            <div className="font-thin mb-3">{errorMessage}</div>
            <button
              onClick={handleRetry}
              type="button"
              className="border border-orange-500 px-3 py-1 uppercase font-bold tracking-wide hover:bg-orange-500 hover:text-black"
            >
              Retry
            </button>
          </div>
        ) : isFetching ? (
          <div className="text-orange-500 font-thin">Loading...</div>
        ) : (
          <>
            {allArticles.map((article: Article) => (
              <ArticleItem
                key={article.id}
                article={article}
                handleClick={handleClick}
              />
            ))}
            {/* Derived from state, not set in handleClick: two clicks in one tick
                both see the same render's list, so neither would see it empty. */}
            {allArticles.length === 0 && (
              <div className="text-orange-500 font-thin">No more articles.</div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export default App;
