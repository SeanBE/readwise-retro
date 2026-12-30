import React, { useEffect, useRef } from "react";

import { Article } from "../api";
import { age } from "../format";

interface ArticleRowProps {
  article: Article;
  index: number;
  selected: boolean;
  onSelect: () => void;
  /** Called when the link is clicked; the browser opens it itself. */
  onOpen: () => void;
}

const Progress = ({ value }: { value: number }) => {
  const pct = Math.round(Math.min(1, Math.max(0, value)) * 100);
  const filled = Math.round(pct / 12.5);
  return (
    <span aria-label={`${pct}% read`}>
      {"█".repeat(filled)}
      <span className="opacity-40">{"░".repeat(8 - filled)}</span> {pct}%
    </span>
  );
};

export const ArticleRow = ({
  article,
  index,
  selected,
  onSelect,
  onOpen,
}: ArticleRowProps) => {
  const ref = useRef<HTMLLIElement>(null);

  useEffect(() => {
    if (selected) ref.current?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  // The browser opens the link however it was clicked (cmd-click for a background tab);
  // any way of opening it also archives it.
  const onClick = () => onOpen();
  const onAuxClick = (e: React.MouseEvent) => {
    if (e.button === 1) onOpen();
  };

  const meta = [
    article.site,
    article.minutes ? `${article.minutes} min` : "",
    article.savedAt ? `${age(article.savedAt)} ago` : "",
    article.author,
  ].filter(Boolean);

  return (
    <li
      ref={ref}
      aria-current={selected || undefined}
      onClick={onSelect}
      className={`flex gap-3 px-2 py-1.5 ${
        selected ? "bg-phosphor text-black" : "hover:bg-phosphor/10"
      }`}
    >
      <span
        aria-hidden
        className={`w-6 shrink-0 text-right tabular-nums ${selected ? "" : "text-phosphor-dim"}`}
      >
        {selected ? "▸" : String(index + 1).padStart(2, "0")}
      </span>
      <div className="min-w-0 flex-1">
        <a
          href={article.url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={onClick}
          onAuxClick={onAuxClick}
          onFocus={onSelect}
          className="block break-words font-bold focus:outline-none hover:underline"
        >
          {article.title}
        </a>
        <div
          className={`text-sm ${selected ? "text-black/70" : "text-phosphor-dim"}`}
        >
          {meta.join(" · ")}
          {article.progress > 0 && (
            <>
              {" · "}
              <Progress value={article.progress} />
            </>
          )}
        </div>
        {selected && article.summary && (
          <p className="clamp-3 mt-1 text-sm text-black/80">
            {article.summary}
          </p>
        )}
      </div>
    </li>
  );
};
