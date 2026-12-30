import { act, fireEvent } from "@testing-library/react";

/**
 * How the tests read and operate the UI. When the UI changes (other wording, other ways to
 * open or refresh), adapt this file; the tests that use it state what must stay true.
 */
export const ui = {
  status: (): "loading" | "error" | "ready" => {
    if (ui.has("Loading...")) return "loading";
    return ui.refreshers().length ? "error" : "ready";
  },

  has: (text: string) => document.body.textContent?.includes(text) ?? false,

  titles: () => links().map((link) => link.textContent ?? ""),

  saysEmpty: () => ui.has("No more articles."),

  open: (title: string) => {
    const link = links().find((l) => l.textContent === title);
    if (!link) throw new Error(`"${title}" isn't on screen`);
    act(() => void fireEvent.click(link));
  },

  /** Every way the UI currently offers to load the inbox again. */
  refreshers: (): (() => void)[] =>
    [...document.querySelectorAll("button")]
      .filter((button) => button.textContent === "Retry")
      .map((button) => () => act(() => void fireEvent.click(button))),
};

const links = () => [...document.querySelectorAll("a")];
