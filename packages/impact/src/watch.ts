import fs from "node:fs";
import path from "node:path";
import { EventEmitter } from "node:events";

export interface WatchOptions {
  projectRoot: string;
  debounceMs?: number;
  maxWaitMs?: number;
  ignorePatterns?: RegExp[];
  analysisOnly?: boolean;
}

export type WatchState =
  "IDLE" | "DEBOUNCING" | "RUNNING" | "PAUSED" | "STOPPED";

export class WatchEngine extends EventEmitter {
  private state: WatchState = "IDLE";
  private watchers: fs.FSWatcher[] = [];
  private pendingChanges = new Set<string>();
  private debounceTimer: NodeJS.Timeout | null = null;
  private maxWaitTimer: NodeJS.Timeout | null = null;
  private firstChangeTime: number | null = null;

  public readonly debounceMs: number;
  public readonly maxWaitMs: number;
  private defaultIgnore = [
    /[\\/]\.git([\\/]|$)/,
    /[\\/]node_modules([\\/]|$)/,
    /[\\/]dist([\\/]|$)/,
    /[\\/]\.featurelens([\\/]|$)/,
    /[\\/]release-evidence([\\/]|$)/,
    /\.(tmp|log|swp)$/,
  ];

  constructor(public readonly options: WatchOptions) {
    super();
    this.debounceMs = options.debounceMs ?? 800;
    this.maxWaitMs = options.maxWaitMs ?? 5000;
  }

  public getState(): WatchState {
    return this.state;
  }

  public getPendingCount(): number {
    return this.pendingChanges.size;
  }

  public isIgnored(filePath: string): boolean {
    const custom = this.options.ignorePatterns || [];
    const all = [...this.defaultIgnore, ...custom];
    return all.some((pattern) => pattern.test(filePath));
  }

  public start(): void {
    if (this.watchers.length > 0 && this.state !== "STOPPED") {
      if (this.state === "PAUSED") {
        this.resume();
      }
      return;
    }
    this.state = "IDLE";

    try {
      const watcher = fs.watch(
        this.options.projectRoot,
        { recursive: true },
        (_eventType, filename) => {
          if (!filename) return;
          const fullPath = path.resolve(this.options.projectRoot, filename);
          if (this.isIgnored(fullPath)) return;

          this.handleFileChange(filename);
        },
      );
      this.watchers.push(watcher);
      this.emit("started");
    } catch (err) {
      this.emit("error", err);
    }
  }

  public handleFileChange(relPath: string): void {
    if (this.state === "PAUSED" || this.state === "STOPPED") return;

    this.pendingChanges.add(relPath.replace(/\\/g, "/"));
    this.state = "DEBOUNCING";
    const now = Date.now();

    if (!this.firstChangeTime) {
      this.firstChangeTime = now;
      this.maxWaitTimer = setTimeout(() => {
        this.flushChanges("max_wait_exceeded");
      }, this.maxWaitMs);
    }

    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }

    this.debounceTimer = setTimeout(() => {
      this.flushChanges("debounce_stabilized");
    }, this.debounceMs);
  }

  private clearTimers(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.maxWaitTimer) {
      clearTimeout(this.maxWaitTimer);
      this.maxWaitTimer = null;
    }
    this.firstChangeTime = null;
  }

  private flushChanges(reason: string): void {
    this.clearTimers();

    const changedFiles = Array.from(this.pendingChanges);
    this.pendingChanges.clear();

    if (changedFiles.length === 0) {
      this.state = "IDLE";
      return;
    }

    this.state = "RUNNING";
    const markComplete = () => {
      if (this.state === "RUNNING") {
        this.state = "IDLE";
      }
    };
    this.emit("stabilized", { changedFiles, reason, done: markComplete });
    if (this.state === "RUNNING" && this.listenerCount("stabilized") === 0) {
      this.state = "IDLE";
    } else if (this.state === "RUNNING") {
      // If listeners execute synchronously without calling done, preserve transition safely
      queueMicrotask(() => {
        if (this.state === "RUNNING" && !this.hasAsyncListeners) {
          this.state = "IDLE";
        }
      });
    }
  }

  private hasAsyncListeners = false;

  public setAsyncCompletionMode(enabled: boolean): void {
    this.hasAsyncListeners = enabled;
  }

  public markRunComplete(): void {
    if (this.state === "RUNNING") {
      this.state = "IDLE";
    }
  }

  public pause(): void {
    this.state = "PAUSED";
    this.clearTimers();
    this.emit("paused");
  }

  public resume(): void {
    if (this.state === "PAUSED") {
      this.state = "IDLE";
      this.emit("resumed");
      if (this.pendingChanges.size > 0) {
        this.flushChanges("resumed_flush");
      }
    }
  }

  public stop(): void {
    this.state = "STOPPED";
    this.clearTimers();
    for (const w of this.watchers) {
      try {
        w.close();
      } catch (err) {
        this.emit("error", err);
      }
    }
    this.watchers = [];
    this.pendingChanges.clear();
    this.emit("stopped");
  }
}
