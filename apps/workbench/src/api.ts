const TOKEN_STORAGE_KEY = "fl_token";

export function extractSessionToken(): string {
  if (
    typeof window !== "undefined" &&
    window.location.hash.includes("token=")
  ) {
    const match = window.location.hash.match(/token=([a-zA-Z0-9._-]+)/);
    if (match && match[1]) {
      window.sessionStorage.setItem(TOKEN_STORAGE_KEY, match[1]);
      window.history.replaceState(
        null,
        "",
        window.location.pathname + window.location.search,
      );
      return match[1];
    }
  }
  if (typeof window !== "undefined") {
    return window.sessionStorage.getItem(TOKEN_STORAGE_KEY) || "";
  }
  return "";
}

export interface ApiResponse<T> {
  ok: boolean;
  status: number;
  data?: T;
  error?: { code: string; message: string };
}

export async function apiFetch<T = any>(
  endpoint: string,
  options: RequestInit = {},
): Promise<ApiResponse<T>> {
  const token = extractSessionToken();
  const headers = new Headers(options.headers || {});
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  if (options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  try {
    const res = await fetch(endpoint, { ...options, headers });
    const parsed = await res.json().catch(() => null);
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: parsed?.error || {
          code: `HTTP_${res.status}`,
          message: res.statusText || "Request failed",
        },
      };
    }
    return { ok: true, status: res.status, data: parsed?.data ?? parsed };
  } catch (err: any) {
    if (err?.name === "AbortError") {
      return {
        ok: false,
        status: 0,
        error: { code: "ABORTED", message: "Request cancelled" },
      };
    }
    return {
      ok: false,
      status: 0,
      error: {
        code: "NETWORK_ERROR",
        message: err?.message || "LocalServer unavailable",
      },
    };
  }
}

export function subscribeEventsStream(
  onEvent: (eventName: string, payload: any) => void,
): () => void {
  if (typeof window === "undefined" || typeof EventSource === "undefined") {
    return () => {};
  }
  const token = extractSessionToken();
  if (!token) return () => {};

  let source: EventSource | null = null;
  let closed = false;
  const events = [
    "connected",
    "run_started",
    "run_progress",
    "run_completed",
    "job_queued",
    "job_updated",
    "job_cancelling",
    "watch_stabilized",
    "watch_changed",
    "collector_spans",
    "dropped",
  ];

  const attach = (url: string) => {
    if (closed) return;
    source = new EventSource(url);
    for (const ev of events) {
      source.addEventListener(ev, (e: MessageEvent) => {
        try {
          onEvent(ev, e.data ? JSON.parse(e.data) : {});
        } catch {
          onEvent(ev, {});
        }
      });
    }
  };

  // Prefer single-use SSE ticket (P1-4) so long-lived bearer token stays out of URLs
  apiFetch<{ ticket: string }>("/api/v2/events/ticket", { method: "POST" })
    .then((res) => {
      if (closed) return;
      if (res.ok && res.data?.ticket) {
        attach(`/api/v1/events?ticket=${encodeURIComponent(res.data.ticket)}`);
      } else {
        attach(`/api/v1/events?token=${encodeURIComponent(token)}`);
      }
    })
    .catch(() => {
      if (!closed) {
        attach(`/api/v1/events?token=${encodeURIComponent(token)}`);
      }
    });

  return () => {
    closed = true;
    source?.close();
  };
}
