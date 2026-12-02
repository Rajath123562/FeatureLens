import http from "node:http";
import https from "node:https";
import { BackendSpanPayload } from "./annotation.js";

export interface CollectorConfig {
  endpoint?: string;
  collectorUrl?: string;
  collectorToken?: string;
  batchSize?: number;
  flushIntervalMs?: number;
}

export class CollectorClient {
  private queue: BackendSpanPayload[] = [];
  private config: CollectorConfig | null = null;
  private timer: NodeJS.Timeout | null = null;
  private activeFlush: Promise<void> | null = null;
  private activeRequests = new Set<http.ClientRequest>();
  private destroyed = false;
  public lastError: string | null = null;

  constructor(config?: CollectorConfig) {
    if (config) {
      this.configure(config);
    }
  }

  public configure(config: CollectorConfig): void {
    this.destroyed = false;
    this.config = {
      ...config,
      endpoint: config.collectorUrl || config.endpoint || "",
      collectorUrl: config.collectorUrl || config.endpoint || "",
      batchSize: config.batchSize ?? 10,
      flushIntervalMs: config.flushIntervalMs ?? 100,
    };

    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }

    if (this.config.flushIntervalMs && this.config.flushIntervalMs > 0) {
      this.timer = setInterval(() => {
        this.flush().catch((err) => {
          this.lastError = err instanceof Error ? err.message : String(err);
        });
      }, this.config.flushIntervalMs);
      if (this.timer.unref) this.timer.unref();
    }
  }

  public enqueue(span: BackendSpanPayload): void {
    this.enqueueSpan(span);
  }

  public enqueueSpan(span: BackendSpanPayload): void {
    if (this.destroyed) return;
    if (process.env.NODE_ENV === "production" && !process.env.FEATURELENS_DEV) {
      return;
    }
    this.queue.push(span);
    const threshold = this.config?.batchSize ?? 10;
    if (this.queue.length >= threshold) {
      this.flush().catch((err) => {
        this.lastError = err instanceof Error ? err.message : String(err);
      });
    }
  }

  public async flush(): Promise<void> {
    while (this.activeFlush) {
      await this.activeFlush;
    }

    if (this.queue.length === 0) return;
    const targetUrl = this.config?.endpoint || this.config?.collectorUrl;
    if (!targetUrl) return;

    const batch = this.queue.splice(0, this.queue.length);

    this.activeFlush = (async () => {
      try {
        const url = new URL(targetUrl);
        if (url.protocol !== "http:" && url.protocol !== "https:") {
          this.lastError = `Unsupported collector protocol: ${url.protocol}`;
          return;
        }
        const postData = JSON.stringify(batch);
        const requester =
          url.protocol === "https:" ? https.request : http.request;

        await new Promise<void>((resolve) => {
          const req = requester(
            url,
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "Content-Length": Buffer.byteLength(postData),
                ...(this.config?.collectorToken
                  ? { Authorization: `Bearer ${this.config.collectorToken}` }
                  : {}),
              },
              timeout: 2000,
            },
            (res) => {
              if (res.statusCode && res.statusCode >= 400) {
                this.lastError = `Collector HTTP ${res.statusCode}`;
              } else {
                this.lastError = null;
              }
              res.resume();
              resolve();
            },
          );

          this.activeRequests.add(req);
          req.on("close", () => {
            this.activeRequests.delete(req);
          });
          req.on("error", (err) => {
            this.lastError = err.message;
            this.activeRequests.delete(req);
            resolve();
          });
          req.on("timeout", () => {
            this.lastError = "Collector request timed out";
            req.destroy();
            this.activeRequests.delete(req);
            resolve();
          });

          req.write(postData);
          req.end();
        });
      } catch (err) {
        this.lastError = err instanceof Error ? err.message : String(err);
      }
    })();

    try {
      await this.activeFlush;
    } finally {
      this.activeFlush = null;
    }
  }

  public destroy(): void {
    this.destroyed = true;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    for (const req of this.activeRequests) {
      req.destroy();
    }
    this.activeRequests.clear();
    this.queue = [];
  }

  public getQueue(): BackendSpanPayload[] {
    return [...this.queue];
  }
}

export const globalCollectorClient = new CollectorClient();
