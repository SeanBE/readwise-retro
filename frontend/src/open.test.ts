import { afterEach, describe, expect, it, vi } from "vitest";

import { openInNewTab } from "./open";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("openInNewTab", () => {
  it("opens the URL in a new tab without giving it a handle on this one", () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);

    openInNewTab("https://example.test/a");

    expect(open).toHaveBeenCalledWith(
      "https://example.test/a",
      "_blank",
      "noopener,noreferrer",
    );
  });
});
