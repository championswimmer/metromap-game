import { defineConfig } from "vite";
import { resolve } from "path";

import { assetpackPlugin } from "./scripts/assetpack-vite-plugin";

// https://vite.dev/config/
export default defineConfig({
  base: "./",
  plugins: [
    assetpackPlugin(),
    {
      name: "v2-entry-redirect",
      configureServer(server) {
        server.middlewares.use((request, response, next) => {
          const url = new URL(request.url ?? "/", "http://localhost");

          if (url.pathname === "/v2") {
            response.statusCode = 302;
            response.setHeader("Location", `/v2/${url.search}`);
            response.end();
            return;
          }

          next();
        });
      },
    },
  ],
  resolve: {
    alias: {
      "@core": resolve(__dirname, "src/core"),
      "@rendering": resolve(__dirname, "src/rendering"),
      "@engine": resolve(__dirname, "src/engine"),
      "@app": resolve(__dirname, "src/app"),
    },
  },
  server: {
    port: 8080,
    open: true,
  },
  define: {
    APP_VERSION: JSON.stringify(process.env.npm_package_version),
  },
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, "index.html"),
        v2: resolve(__dirname, "v2/index.html"),
      },
    },
  },
});
