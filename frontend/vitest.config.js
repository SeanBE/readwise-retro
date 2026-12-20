import { defineConfig } from "vitest/config";

// No @vitejs/plugin-react here: its Fast Refresh preamble breaks under vitest, and
// esbuild's automatic JSX runtime matches tsconfig's "jsx": "react-jsx".
export default defineConfig({
  esbuild: { jsx: "automatic" },
  test: { environment: "jsdom" },
});
