import dns from "node:dns";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// https://github.com/vitejs/vite/discussions/7620#discussioncomment-3166670
// https://github.com/nodejs/node/issues/40537#issuecomment-1237194449
// node no longer resorts IP address lookups and takes OS preference
dns.setDefaultResultOrder("ipv4first");

export default defineConfig({
  server: {
    proxy: {
      // `just dev` sets API_PORT so parallel worktrees don't proxy to each other's API.
      "/api": `http://localhost:${process.env.API_PORT ?? "8080"}`,
    },
  },
  plugins: [react()],
});
