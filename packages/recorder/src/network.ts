import { Page, Request, Response } from "playwright";
import { sanitizeUrl, redactHeaders, Observation } from "@featurelens/core";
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
  private activeRequests: Map<string, { startTime: number; observation: NetworkObservation }> = new Map();
  private seenUrls: Map<string, number> = new Map();

  constructor(page: Page, allowedOrigins: string[]) {
    this.page = page;
    this.allowedOrigins = new Set(allowedOrigins.map((o) => new URL(o).origin));
  }

  public attach(stepIdProvider?: () => string | undefined): void {
    // Intercept routes to block unapproved external origins
    this.page.route("**/*", (route) => {
      const request = route.request();
      let reqOrigin = "";
      try {
        reqOrigin = new URL(request.url()).origin;
      } catch {
        route.abort("blockedbyclient");
        return;
      }

      // If origin is not allowed, block request
      if (this.allowedOrigins.size > 0 && !this.allowedOrigins.has(reqOrigin)) {
        route.abort("blockedbyclient");
        return;
      }

      route.continue();
    });

    this.page.on("request", (req: Request) => {
      this.handleRequest(req, stepIdProvider?.());
    });

    this.page.on("response", (res: Response) => {
      this.handleResponse(res);
    });

    this.page.on("requestfailed", (req: Request) => {
      this.handleRequestFailed(req);
    });
  }

  private handleRequest(req: Request, stepId?: string): void {
    const rawUrl = req.url();
    const cleanUrl = sanitizeUrl(rawUrl);
    let origin = "";
    try {
      origin = new URL(rawUrl).origin;
    } catch {
      origin = "unknown";
    }

    const currentCount = (this.seenUrls.get(cleanUrl) || 0) + 1;
    this.seenUrls.set(cleanUrl, currentCount);

    const isAllowed = this.allowedOrigins.size === 0 || this.allowedOrigins.has(origin);
    const id = crypto.randomUUID();
    const requestId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    const obs: NetworkObservation = {
      id,
      requestId,
      method: req.method(),
      url: cleanUrl,
      origin,
      blocked: !isAllowed,
      status: !isAllowed ? 0 : undefined,
      stepId,
      timestamp: new Date().toISOString(),
      isDuplicate: currentCount > 1
    };

    this.observations.push(obs);
    this.activeRequests.set(rawUrl, {
      startTime: Date.now(),
      observation: obs
    });
  }

  private handleResponse(res: Response): void {
    const rawUrl = res.url();
    const active = this.activeRequests.get(rawUrl);
    if (active) {
      active.observation.status = res.status();
      active.observation.durationMs = Date.now() - active.startTime;
      this.activeRequests.delete(rawUrl);
    }
  }

  private handleRequestFailed(req: Request): void {
    const rawUrl = req.url();
    const active = this.activeRequests.get(rawUrl);
    if (active) {
      active.observation.status = 0; // Network failure
      active.observation.durationMs = Date.now() - active.startTime;
      this.activeRequests.delete(rawUrl);
    }
  }

  private recordBlockedRequest(req: Request, origin: string, stepId?: string): void {
    const id = crypto.randomUUID();
    const cleanUrl = sanitizeUrl(req.url());

    this.observations.push({
      id,
      requestId: `req-blocked-${Date.now()}`,
      method: req.method(),
      url: cleanUrl,
      origin,
      blocked: true,
      status: 0,
      stepId,
      timestamp: new Date().toISOString(),
      isDuplicate: false
    });
  }

  public getObservations(): NetworkObservation[] {
    return [...this.observations];
  }
}
