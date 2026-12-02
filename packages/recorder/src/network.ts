import { Page, Request, Response, Route } from "playwright";
import { sanitizeUrl } from "@featurelens/core";
import crypto from "node:crypto";

export interface NetworkObservation {
  id: string;
  requestId: string;
  method: string;
  url: string;
  status?: number;
  origin: string;
  blocked: boolean;
  durationMs?: number;
  stepId?: string;
  timestamp: string;
  isDuplicate: boolean;
}

export class NetworkCollector {
  private page: Page;
  private allowedOrigins: Set<string>;
  private observations: NetworkObservation[] = [];
  private activeRequests = new WeakMap<
    Request,
    { startTime: number; observation: NetworkObservation }
  >();
  private seenRequests: Map<string, number> = new Map();
  private attached = false;
  private routeHandler?: (route: Route) => Promise<void>;
  private requestHandler?: (req: Request) => void;
  private responseHandler?: (res: Response) => void;
  private failedHandler?: (req: Request) => void;

  constructor(page: Page, allowedOrigins: string[]) {
    this.page = page;
    const validOrigins: string[] = [];
    for (const o of allowedOrigins) {
      try {
        validOrigins.push(new URL(o).origin);
      } catch {
        throw new Error(`Invalid allowedOrigin URL: ${o}`);
      }
    }
    this.allowedOrigins = new Set(validOrigins);
  }

  public attach(stepIdProvider?: () => string | undefined): void {
    if (this.attached) return;
    this.attached = true;

    this.routeHandler = async (route: Route) => {
      const request = route.request();
      let reqOrigin = "";
      try {
        reqOrigin = new URL(request.url()).origin;
      } catch {
        await route.abort("blockedbyclient").catch(() => {});
        return;
      }

      if (this.allowedOrigins.size > 0 && !this.allowedOrigins.has(reqOrigin)) {
        await route.abort("blockedbyclient").catch(() => {});
        return;
      }

      await route.continue().catch(() => {});
    };

    this.requestHandler = (req: Request) => {
      this.handleRequest(req, stepIdProvider?.());
    };
    this.responseHandler = (res: Response) => {
      this.handleResponse(res);
    };
    this.failedHandler = (req: Request) => {
      this.handleRequestFailed(req);
    };

    void this.page.route("**/*", this.routeHandler).catch(() => {});
    this.page.on("request", this.requestHandler);
    this.page.on("response", this.responseHandler);
    this.page.on("requestfailed", this.failedHandler);
  }

  public async detach(): Promise<void> {
    if (!this.attached) return;
    this.attached = false;
    if (this.requestHandler) this.page.off("request", this.requestHandler);
    if (this.responseHandler) this.page.off("response", this.responseHandler);
    if (this.failedHandler) this.page.off("requestfailed", this.failedHandler);
    if (this.routeHandler && !this.page.isClosed()) {
      await this.page.unroute("**/*", this.routeHandler).catch(() => {});
    }
  }

  private handleRequest(req: Request, stepId?: string): void {
    const rawUrl = req.url();
    const cleanUrl = sanitizeUrl(rawUrl);
    const method = req.method();
    let origin = "";
    try {
      origin = new URL(rawUrl).origin;
    } catch {
      origin = "unknown";
    }

    const dedupeKey = `${method} ${cleanUrl}`;
    const currentCount = (this.seenRequests.get(dedupeKey) || 0) + 1;
    this.seenRequests.set(dedupeKey, currentCount);

    const isAllowed =
      this.allowedOrigins.size === 0 || this.allowedOrigins.has(origin);
    const id = crypto.randomUUID();
    const requestId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    const obs: NetworkObservation = {
      id,
      requestId,
      method,
      url: cleanUrl,
      origin,
      blocked: !isAllowed,
      status: !isAllowed ? 0 : undefined,
      stepId,
      timestamp: new Date().toISOString(),
      isDuplicate: currentCount > 1,
    };

    this.observations.push(obs);
    this.activeRequests.set(req, {
      startTime: Date.now(),
      observation: obs,
    });
  }

  private handleResponse(res: Response): void {
    const req = res.request();
    const active = this.activeRequests.get(req);
    if (active) {
      active.observation.status = res.status();
      active.observation.durationMs = Date.now() - active.startTime;
      this.activeRequests.delete(req);
    }
  }

  private handleRequestFailed(req: Request): void {
    const active = this.activeRequests.get(req);
    if (active) {
      active.observation.status = 0;
      active.observation.durationMs = Date.now() - active.startTime;
      this.activeRequests.delete(req);
    }
  }

  public getObservations(): NetworkObservation[] {
    return [...this.observations];
  }
}
