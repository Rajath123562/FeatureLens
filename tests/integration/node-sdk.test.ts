import { describe, it, expect, beforeEach, afterEach } from "vitest";
import http from "node:http";
import { DatabaseSync } from "node:sqlite";
import {
  parseTraceParent,
  formatTraceParent,
  extractTraceContext,
  withFeatureSpan,
  getCurrentSpanContext,
  createFeatureLensMiddleware,
  wrapSqliteDatabase,
  CollectorClient,
  type BackendSpanPayload,
} from "../../packages/node-sdk/src/index.js";

describe("Backend SDK & OpenTelemetry Context (FL-14, FL-15)", () => {
  let collectorServer: http.Server;
  let collectorPort: number;
  let receivedSpans: BackendSpanPayload[] = [];

  beforeEach(async () => {
    receivedSpans = [];
    collectorServer = http.createServer((req, res) => {
      if (req.method === "POST" && req.url === "/api/collector/spans") {
        let body = "";
        req.on("data", (chunk) => {
          body += chunk;
        });
        req.on("end", () => {
          try {
            const parsed = JSON.parse(body);
            if (Array.isArray(parsed)) {
              receivedSpans.push(...parsed);
            } else {
              receivedSpans.push(parsed);
            }
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ received: true }));
          } catch {
            res.writeHead(400);
            res.end("Bad Request");
          }
        });
      } else {
        res.writeHead(404);
        res.end();
      }
    });

    await new Promise<void>((resolve) => {
      collectorServer.listen(0, "127.0.0.1", () => {
        collectorPort = (collectorServer.address() as any).port;
        resolve();
      });
    });
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => {
      collectorServer.close(() => resolve());
    });
  });

  describe("W3C Trace Context (FL-14)", () => {
    it("parses valid W3C traceparent headers and rejects malformed ones", () => {
      const validHeader =
        "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01";
      const parsed = parseTraceParent(validHeader);
      expect(parsed).not.toBeNull();
      expect(parsed?.version).toBe("00");
      expect(parsed?.traceId).toBe("4bf92f3577b34da6a3ce929d0e0e4736");
      expect(parsed?.spanId).toBe("00f067aa0ba902b7");
      expect(parsed?.traceFlags).toBe("01");

      expect(parseTraceParent("invalid")).toBeNull();
      expect(parseTraceParent("00-short-short-01")).toBeNull();
      expect(
        parseTraceParent(
          "00-00000000000000000000000000000000-00f067aa0ba902b7-01",
        ),
      ).toBeNull(); // all zeros traceId invalid
      expect(
        parseTraceParent(
          "00-4bf92f3577b34da6a3ce929d0e0e4736-0000000000000000-01",
        ),
      ).toBeNull(); // all zeros spanId invalid
    });

    it("formats traceparent strings correctly", () => {
      const formatted = formatTraceParent({
        traceId: "4bf92f3577b34da6a3ce929d0e0e4736",
        spanId: "00f067aa0ba902b7",
        traceFlags: "01",
      });
      expect(formatted).toBe(
        "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01",
      );
    });

    it("extracts trace context from generic request headers", () => {
      const headers = {
        traceparent: "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01",
      };
      const ctx = extractTraceContext(headers);
      expect(ctx).not.toBeNull();
      expect(ctx?.traceId).toBe("4bf92f3577b34da6a3ce929d0e0e4736");
    });
  });

  describe("Collector Client & Span Batching", () => {
    it("enqueues and flushes spans to collector endpoint", async () => {
      const client = new CollectorClient({
        collectorUrl: `http://127.0.0.1:${collectorPort}/api/collector/spans`,
        batchSize: 2,
        flushIntervalMs: 50,
      });

      const span1: BackendSpanPayload = {
        traceId: "4bf92f3577b34da6a3ce929d0e0e4736",
        spanId: "00f067aa0ba902b7",
        name: "test-span-1",
        kind: "SERVER",
        startTimeMs: Date.now(),
        durationMs: 10,
        attributes: { "http.method": "GET" },
      };

      const span2: BackendSpanPayload = {
        ...span1,
        spanId: "11f067aa0ba902b8",
        name: "test-span-2",
      };

      client.enqueue(span1);
      client.enqueue(span2);

      await client.flush();

      expect(receivedSpans.length).toBe(2);
      expect(receivedSpans[0].name).toBe("test-span-1");
      expect(receivedSpans[1].name).toBe("test-span-2");

      client.destroy();
    });

    it("survives collector failure gracefully without throwing to caller", async () => {
      const client = new CollectorClient({
        collectorUrl: "http://127.0.0.1:1/unreachable",
        batchSize: 1,
        flushIntervalMs: 10,
      });

      const span: BackendSpanPayload = {
        traceId: "4bf92f3577b34da6a3ce929d0e0e4736",
        spanId: "00f067aa0ba902b7",
        name: "silent-span",
        kind: "INTERNAL",
        startTimeMs: Date.now(),
        durationMs: 5,
        attributes: {},
      };

      // Should not throw
      client.enqueue(span);
      await expect(client.flush()).resolves.not.toThrow();
      client.destroy();
    });
  });

  describe("Async Context Propagation with withFeatureSpan (FL-14)", () => {
    it("propagates span context across nested async operations", async () => {
      const client = new CollectorClient({
        collectorUrl: `http://127.0.0.1:${collectorPort}/api/collector/spans`,
        batchSize: 10,
      });

      let parentCtx: any;
      let childCtx: any;

      await withFeatureSpan("root-operation", { client }, async () => {
        parentCtx = getCurrentSpanContext();

        await withFeatureSpan("child-operation", { client }, async () => {
          childCtx = getCurrentSpanContext();
          expect(childCtx.traceId).toBe(parentCtx.traceId);
          expect(childCtx.parentSpanId).toBe(parentCtx.spanId);
          expect(childCtx.spanId).not.toBe(parentCtx.spanId);
        });
      });

      await client.flush();
      expect(receivedSpans.length).toBe(2);
      const childSpan = receivedSpans.find((s) => s.name === "child-operation");
      const rootSpan = receivedSpans.find((s) => s.name === "root-operation");

      expect(childSpan?.parentSpanId).toBe(rootSpan?.spanId);
      expect(childSpan?.traceId).toBe(rootSpan?.traceId);

      client.destroy();
    });
  });

  describe("Express Middleware (FL-14)", () => {
    it("intercepts incoming HTTP requests and instruments responses", async () => {
      const client = new CollectorClient({
        collectorUrl: `http://127.0.0.1:${collectorPort}/api/collector/spans`,
        batchSize: 1,
      });

      const middleware = createFeatureLensMiddleware({ client });

      const incomingTraceId = "4bf92f3577b34da6a3ce929d0e0e4736";
      const incomingSpanId = "00f067aa0ba902b7";

      // Simulate Express request / response
      const req: any = {
        method: "GET",
        url: "/api/users?query=alice",
        headers: {
          traceparent: `00-${incomingTraceId}-${incomingSpanId}-01`,
        },
      };

      const responseHeaders: Record<string, string> = {};
      let finishedListener: () => void = () => {};

      const res: any = {
        statusCode: 200,
        setHeader: (k: string, v: string) => {
          responseHeaders[k.toLowerCase()] = v;
        },
        getHeader: (k: string) => responseHeaders[k.toLowerCase()],
        on: (event: string, cb: () => void) => {
          if (event === "finish") finishedListener = cb;
        },
      };

      let nextCalled = false;
      middleware(req, res, () => {
        nextCalled = true;
        expect(req.featurelens).toBeDefined();
        expect(req.featurelens.traceId).toBe(incomingTraceId);
      });

      expect(nextCalled).toBe(true);
      expect(responseHeaders["traceparent"]).toBeDefined();
      expect(responseHeaders["traceparent"]).toContain(incomingTraceId);

      // Simulate response finish
      finishedListener();

      await client.flush();
      expect(receivedSpans.length).toBe(1);
      const span = receivedSpans[0];
      expect(span.name).toBe("GET /api/users");
      expect(span.traceId).toBe(incomingTraceId);
      expect(span.parentSpanId).toBe(incomingSpanId);
      expect(span.attributes["http.method"]).toBe("GET");
      expect(span.attributes["http.status_code"]).toBe(200);

      client.destroy();
    });
  });

  describe("Database Instrumentation (FL-15)", () => {
    it("wraps SQLite and captures operations/tables WITHOUT logging raw queries or parameters", async () => {
      const client = new CollectorClient({
        collectorUrl: `http://127.0.0.1:${collectorPort}/api/collector/spans`,
        batchSize: 10,
      });

      const rawDb = new DatabaseSync(":memory:");
      const db = wrapSqliteDatabase(rawDb, { client });

      // Run DDL
      db.exec(
        "CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, secret_token TEXT)",
      );

      // Run insert
      const insertStmt = db.prepare(
        "INSERT INTO users (name, secret_token) VALUES (?, ?)",
      );
      insertStmt.run("Alice", "super-secret-password-12345");

      // Run select
      const selectStmt = db.prepare("SELECT id, name FROM users WHERE id = ?");
      const rows = selectStmt.all(1);
      expect(rows.length).toBe(1);

      await client.flush();

      // Check spans
      expect(receivedSpans.length).toBeGreaterThanOrEqual(3);

      for (const span of receivedSpans) {
        expect(span.attributes["db.system"]).toBe("sqlite");
        expect(span.attributes["db.operation"]).toBeDefined();
        expect(span.attributes["db.table"]).toBeDefined();

        // STRICT REQUIREMENT (FL-15, Spec 20):
        // NO raw query strings, NO parameters, NO secret values in attributes or name!
        const attributesJson = JSON.stringify(span.attributes);
        expect(attributesJson).not.toContain("super-secret-password-12345");
        expect(attributesJson).not.toContain("WHERE id = ?");
        expect(attributesJson).not.toContain("VALUES (?, ?)");
        expect(span.name).not.toContain("super-secret");
      }

      const createSpan = receivedSpans.find(
        (s) => s.attributes["db.operation"] === "CREATE",
      );
      expect(createSpan?.attributes["db.table"]).toBe("users");

      const insertSpan = receivedSpans.find(
        (s) => s.attributes["db.operation"] === "INSERT",
      );
      expect(insertSpan?.attributes["db.table"]).toBe("users");

      const selectSpan = receivedSpans.find(
        (s) => s.attributes["db.operation"] === "SELECT",
      );
      expect(selectSpan?.attributes["db.table"]).toBe("users");

      client.destroy();
      rawDb.close();
    });
  });
});
