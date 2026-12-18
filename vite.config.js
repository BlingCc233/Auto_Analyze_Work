import { defineConfig } from "vite";

export default defineConfig({
  server: {
    watch: {
      ignored: [
        "**/.chrome-*/**",
        "**/.ui-electron-session/**",
        "**/data/**",
        "**/daily/**",
      ],
    },
  },
  build: {
    target: "chrome108",
  },
});
