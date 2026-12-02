import { Plugin } from "vite";
import { globalSourceManifest } from "./manifest.js";
import { transformJsxSource } from "./transform.js";

export interface FeatureLensPluginOptions {
  enabled?: boolean;
}

export function featureLensVitePlugin(
  options: FeatureLensPluginOptions = {},
): Plugin {
  let isDev = false;

  return {
    name: "featurelens-vite-plugin",
    enforce: "pre",

    configResolved(config) {
      // Strictly inactive during production build
      isDev = config.command === "serve";
    },

    configureServer(server) {
      if (options.enabled === false) {
        return;
      }
      server.middlewares.use("/__featurelens/source", (req, res) => {
        res.setHeader("Content-Type", "application/json");
        try {
          const url = new URL(req.url || "/", "http://localhost");
          const id = url.searchParams.get("id");
          if (id) {
            const loc = globalSourceManifest.resolve(id);
            if (loc) {
              res.end(JSON.stringify({ status: "ok", data: loc }));
              return;
            }
          }
          res.statusCode = 404;
          res.end(
            JSON.stringify({
              status: "error",
              message: "Source location not found",
            }),
          );
        } catch {
          res.statusCode = 400;
          res.end(
            JSON.stringify({
              status: "error",
              message: "Malformed source lookup URL",
            }),
          );
        }
      });
    },

    transform(code, id) {
      if (!isDev || options.enabled === false) {
        return null;
      }

      const result = transformJsxSource(code, id, globalSourceManifest);
      if (result.transformed) {
        return {
          code: result.code,
          map: null,
        };
      }
      return null;
    },
  };
}

export * from "./manifest.js";
export * from "./transform.js";
