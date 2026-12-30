import React from "react";

import type { Notice } from "../state";

export interface Key {
  keys: string;
  label: string;
  /** Status-bar label, when `label` is too long for it. */
  short?: string;
  /** What its status-bar button does. */
  run?: () => void;
  /** Shown in the status bar; everything is listed in help. */
  hint?: boolean;
  disabled?: boolean;
}

// Mouse clicks shouldn't leave focus on a button, or the next Enter would re-press it
// instead of opening the selected article.
const keepFocus = (e: React.MouseEvent) => e.preventDefault();

export const Header = ({
  count,
  sortLabel,
  onSort,
}: {
  count: number | null;
  sortLabel: string;
  onSort: () => void;
}) => (
  <header className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-phosphor-faint px-2 py-1.5">
    <h1 className="bg-phosphor px-1.5 font-bold text-black">READWISE RETRO</h1>
    <span className="font-bold">
      INBOX{count !== null && <span className="tabular-nums"> {count}</span>}
    </span>
    <button
      type="button"
      onMouseDown={keepFocus}
      onClick={onSort}
      className="ml-auto text-phosphor-dim hover:text-phosphor"
      title="Toggle sort order (s)"
    >
      {sortLabel} <span className="opacity-70">[s]</span>
    </button>
  </header>
);

export const StatusBar = ({
  keys,
  notice,
  summary,
}: {
  keys: Key[];
  notice: Notice | null;
  summary: string;
}) => (
  <footer className="border-t border-phosphor-faint px-2 py-1.5 text-sm">
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      {keys
        .filter((k) => k.hint)
        .map((k) => (
          <button
            key={k.keys}
            type="button"
            onMouseDown={keepFocus}
            onClick={k.run}
            disabled={k.disabled}
            className="disabled:opacity-40 hover:enabled:underline"
          >
            <span className="bg-phosphor-faint px-1">{k.keys}</span>{" "}
            {k.short ?? k.label}
          </button>
        ))}
      <span className="ml-auto tabular-nums text-phosphor-dim">{summary}</span>
    </div>
    {/* Its own line, like vim's message line, so the buttons above never disappear under it. */}
    {notice && (
      <p
        role="status"
        className={`mt-1 truncate ${notice.error ? "bg-phosphor px-1 text-black" : ""}`}
      >
        {notice.text}
      </p>
    )}
  </footer>
);

export const Help = ({
  keys,
  onClose,
}: {
  keys: Key[];
  onClose: () => void;
}) => (
  <div
    className="absolute inset-0 z-10 flex items-center justify-center bg-black/80"
    onClick={onClose}
  >
    <div
      role="dialog"
      aria-label="Keyboard shortcuts"
      className="border-2 border-double border-phosphor bg-black px-6 py-4"
      onClick={(e) => e.stopPropagation()}
    >
      <h2 className="mb-3 font-bold">KEYS</h2>
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1">
        {keys.map((k) => (
          <React.Fragment key={k.keys}>
            <dt className="text-right">
              <span className="bg-phosphor-faint px-1">{k.keys}</span>
            </dt>
            <dd className="text-phosphor-dim">{k.label}</dd>
          </React.Fragment>
        ))}
      </dl>
      <p className="mt-4 text-sm text-phosphor-dim">
        Clicking a title opens and archives it too; cmd-click opens it in the
        background. <span className="opacity-70">[esc]</span>
      </p>
    </div>
  </div>
);

const Center = ({ children }: { children: React.ReactNode }) => (
  <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
    {children}
  </div>
);

export const Loading = () => (
  <Center>
    <p className="cursor text-phosphor-dim">fetching inbox</p>
  </Center>
);

export const ErrorScreen = ({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) => (
  <Center>
    <p className="font-bold">! {message}</p>
    <button
      type="button"
      onClick={onRetry}
      className="mt-2 border border-phosphor px-3 py-1 hover:bg-phosphor hover:text-black"
    >
      [r] retry
    </button>
  </Center>
);

export const Empty = ({ checkedAt }: { checkedAt: number }) => (
  <Center>
    <h2 className="border-4 border-double border-phosphor px-6 py-3 text-2xl font-bold tracking-[0.3em] sm:text-4xl">
      INBOX ZERO
    </h2>
    <p className="cursor mt-3 text-phosphor-dim">nothing left to triage</p>
    <p className="text-sm text-phosphor-dim">
      checked{" "}
      {new Date(checkedAt).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      })}{" "}
      · [r] refresh
    </p>
  </Center>
);
