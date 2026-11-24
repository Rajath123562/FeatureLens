import { Plugin } from "vite";
import { globalSourceManifest } from "./manifest.js";
import { transformJsxSource } from "./transform.js";

export interface FeatureLensPluginOptions {
  enabled?: boolean;
}

export function featureLensVitePlugin(options: FeatureLensPluginOptions = {}): Plugin {
  let isDev = false;

  return {
    name: "featurelens-vite-plugin",
    enforce: "pre",

    configResolved(config) {
      // Strictly inactive during production build
      isDev = config.command === "serve";
    },

    configureServer(server) {
      // Endpoint to resolve data-fl-id to source location
      server.middlewares.use("/__featurelens/source", (req, res) => {
        const url = new URL(req.url || "/", "http://localhost");
        const id = url.searchParams.get("id");
        if (id) {
          const loc = globalSourceManifest.resolve(id);
          if (loc) {
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ status: "ok", data: loc }));
            return;
          }
        }
        res.statusCode = 404;
        res.end(JSON.stringify({ status: "error", message: "Source location not found" }));
      });
    },

    transform(code, id) {
      // Only transform in dev mode
      if (!isDev || options.enabled === false) {
        return null;
      }

      const result = transformJsxSource(code, id, globalSourceManifest);
      if (result.transformed) {
        return {
          code: result.code,
          map: null // source map composition
        };
      }
      return null;
    }
  };
}

export * from "./manifest.js";
export * from "./transform.js";
