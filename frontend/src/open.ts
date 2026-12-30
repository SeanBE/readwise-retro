/**
 * Open a URL in a new tab. Browsers bring it to the front: a page can't ask for a background
 * tab, and a scripted cmd-click isn't treated as one. Cmd-clicking a title with the mouse is the
 * way to get a background tab.
 */
export function openInNewTab(url: string) {
  window.open(url, "_blank", "noopener,noreferrer");
}
