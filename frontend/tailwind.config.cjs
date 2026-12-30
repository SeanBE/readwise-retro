/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        // P3 amber phosphor. `dim` keeps ~6:1 contrast on black for secondary text.
        phosphor: { DEFAULT: "#ffb000", dim: "#b88000", faint: "#5c4000" },
      },
      fontFamily: {
        mono: [
          '"Berkeley Mono"',
          '"JetBrains Mono"',
          "ui-monospace",
          "SFMono-Regular",
          "Menlo",
          "monospace",
        ],
      },
    },
  },
  plugins: [],
};
