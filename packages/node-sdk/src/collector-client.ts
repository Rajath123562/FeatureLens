import http from "node:http";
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
  private isProduction = process.env.NODE_ENV === "production";
  private activeFlush: Promise<void> | null = null;

  constructor(config?: CollectorConfig) {
    if (config) {
      this.configure(config);
    }
  }

  public configure(config: CollectorConfig): void {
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
        this.flush().catch(() => {});
      }, this.config.flushIntervalMs);
      if (this.timer.unref) this.timer.unref();
    }
  }

  public enqueue(span: BackendSpanPayload): void {
    this.enqueueSpan(span);
  }

  public enqueueSpan(span: BackendSpanPayload): void {
    if (this.isProduction && !process.env.FEATURELENS_DEV) {
      // In strict production, drop spans by default
      return;
    }
    this.queue.push(span);
    const threshold = this.config?.batchSize ?? 10;
    if (this.queue.length >= threshold) {
      this.flush().catch(() => {});
    }
  }

  public async flush(): Promise<void> {
    if (this.activeFlush) {
      await this.activeFlush;
    }

    if (this.queue.length === 0) return;
    const batch = this.queue.splice(0, this.queue.length);
    const targetUrl = this.config?.endpoint || this.config?.collectorUrl;
    if (!targetUrl) return;

    this.activeFlush = (async () => {
      try {
        const url = new URL(targetUrl);
        const postData = JSON.stringify(batch);

        await new Promise<void>((resolve) => {
          const req = http.request(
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
              res.resume(); // drain response
              resolve();
            }
          );

          req.on("error", () => {
            resolve();
          });

          req.on("timeout", () => {
            req.destroy();
            resolve();
          });

          req.write(postData);
          req.end();
        });
      } catch {
        // Safe offline discard
      }
    })();

    try {
      await this.activeFlush;
    } finally {
      this.activeFlush = null;
    }
  }

  public destroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.queue = [];
  }

  public getQueue(): BackendSpanPayload[] {
    return [...this.queue];
  }
}

export const globalCollectorClient = new CollectorClient();
