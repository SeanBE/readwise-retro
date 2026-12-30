import { act, fireEvent } from "@testing-library/react";

/**
 * How the tests read and operate the UI. When the UI changes (other wording, other ways to
 * open or refresh), adapt this file; the tests that use it state what must stay true.
 */
export const ui = {
  status: (): "loading" | "error" | "ready" => {
    if (ui.has("fetching inbox")) return "loading";
    return buttons(/retry/).length ? "error" : "ready";
  },

  has: (text: string) => document.body.textContent?.includes(text) ?? false,

  /** Oldest last, like the fake Readwise's own order. */
  titles: () => links().map((link) => link.textContent ?? ""),

  /** The number of articles the header claims, or null if it doesn't. */
  count: () => {
    const count = document.body.textContent?.match(/INBOX (\d+)/)?.[1];
    return count === undefined ? null : Number(count);
  },

  saysEmpty: () => ui.has("INBOX ZERO"),

  open: (title: string) => {
    const link = links().find((l) => l.textContent === title);
    if (!link) throw new Error(`"${title}" isn't on screen`);
    click(link);
  },

  /** Every way the UI currently offers to load the inbox again. */
  refreshers: () => buttons(/refresh|retry/).map((b) => () => click(b)),

  /** Undoes the last archive, or null if the UI says there is none. */
  undo: () => {
    const [button] = buttons(/undo/);
    return button ? () => click(button) : null;
  },
};

const click = (element: Element) => act(() => void fireEvent.click(element));
const links = () => [...document.querySelectorAll("li a")];
const buttons = (label: RegExp) =>
  [...document.querySelectorAll("button")].filter(
    (button) => label.test(button.textContent ?? "") && !button.disabled,
  );
