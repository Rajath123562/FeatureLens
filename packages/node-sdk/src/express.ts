import { extractTraceContext, createTraceContext, formatTraceParent } from "./trace-context.js";
import { runInTraceContext, BackendSpanPayload } from "./annotation.js";
import { globalCollectorClient, CollectorClient } from "./collector-client.js";

export interface ExpressRequestLike {
  headers: Record<string, string | string[] | undefined>;
  method: string;
  url: string;
  route?: { path: string };
  originalUrl?: string;
  featurelens?: any;
}

export interface ExpressResponseLike {
  statusCode: number;
  setHeader?: (name: string, value: string) => void;
  getHeader?: (name: string) => any;
  on(event: string, listener: (...args: any[]) => void): void;
}

export interface MiddlewareOptions {
  client?: CollectorClient;
}

/**
 * Dev-only Express middleware for FeatureLens backend correlation.
 * Extracts W3C traceparent, tracks request span, records resolved route template,
 * and strictly omits query params, bodies, and auth tokens.
 */
export function createFeatureLensMiddleware(options?: MiddlewareOptions) {
  const isProduction = process.env.NODE_ENV === "production" && !process.env.FEATURELENS_DEV;
  const client = options?.client || globalCollectorClient;

  return function featureLensMiddleware(
    req: ExpressRequestLike,
    res: ExpressResponseLike,
    next: () => void
  ) {
    if (isProduction) {
      return next();
    }

    const parentContext = extractTraceContext(req.headers);
    const traceContext = createTraceContext(parentContext);

    // Attach to request for developer access
    req.featurelens = traceContext;

    // Inject traceparent response header
    if (typeof res.setHeader === "function") {
      res.setHeader("traceparent", formatTraceParent(traceContext));
    }

    const startTime = Date.now();

    res.on("finish", () => {
      const endTime = Date.now();
      const rawPath = req.route?.path || req.originalUrl?.split("?")[0] || req.url.split("?")[0] || "/";
      const sanitizedRoute = rawPath.replace(/[?#].*$/, "");

      const span: BackendSpanPayload = {
        traceId: traceContext.traceId,
        spanId: traceContext.spanId,
        parentSpanId: parentContext?.spanId,
        name: `${req.method} ${sanitizedRoute}`,
        kind: "HTTP",
        route: sanitizedRoute,
        method: req.method,
        status: res.statusCode,
        startTimeMs: startTime,
        durationMs: endTime - startTime,
        attributes: {
          "http.method": req.method,
          "http.route": sanitizedRoute,
          "http.status_code": res.statusCode,
        },
      };

      client.enqueue(span);
    });

    // Run downstream middleware inside trace context
    runInTraceContext(traceContext, () => {
      next();
    });
  };
}
