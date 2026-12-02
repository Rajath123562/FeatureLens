import path from "node:path";
import { Page } from "playwright";

export interface FileCoverageRecord {
  url: string;
  relativePath: string;
  ranges: Array<{ start: number; end: number; count: number }>;
  isVendor: boolean;
  completeness: "COMPLETE" | "PARTIAL" | "UNKNOWN";
}

export class CoverageCollector {
  private page: Page;
  private projectRoot: string;
  private isCollecting = false;

  constructor(page: Page, projectRoot: string) {
    this.page = page;
    this.projectRoot = path.resolve(projectRoot);
  }

  public async start(): Promise<void> {
    if (this.isCollecting) return;
    await this.page.coverage.startJSCoverage({
      resetOnNavigation: false,
    });
    this.isCollecting = true;
  }

  public async stop(): Promise<FileCoverageRecord[]> {
    if (!this.isCollecting) return [];

    let entries;
    try {
      entries = await this.page.coverage.stopJSCoverage();
    } finally {
      this.isCollecting = false;
    }
    const records: FileCoverageRecord[] = [];

    for (const entry of entries) {
      const url = entry.url;
      if (!url.startsWith("http://") && !url.startsWith("https://")) {
        continue;
      }

      const isVendor =
        url.includes("node_modules") ||
        url.includes("/@vite/") ||
        url.includes("/@react-refresh");
      let relativePath = url;
      try {
        const parsed = new URL(url);
        const cleanPathname = parsed.pathname.replace(/^\/+/, "");
        if (cleanPathname.startsWith("@fs/")) {
          const fsPath = decodeURIComponent(cleanPathname.slice(4));
          const relFromRoot = path.relative(this.projectRoot, fsPath);
          relativePath =
            !relFromRoot.startsWith("..") && !path.isAbsolute(relFromRoot)
              ? relFromRoot.replace(/\\/g, "/")
              : cleanPathname;
        } else {
          relativePath = cleanPathname;
        }
      } catch {
        // Keep raw sanitized string when URL parse fails
      }

      const ranges = entry.functions.flatMap((fn) =>
        fn.ranges.map((r) => ({
          start: r.startOffset,
          end: r.endOffset,
          count: r.count,
        })),
      );

      records.push({
        url,
        relativePath,
        ranges,
        isVendor,
        // V8 JS coverage only tracks loaded scripts; mark PARTIAL honestly when no ranges or runtime subset
        completeness: ranges.length > 0 ? "COMPLETE" : "PARTIAL",
      });
    }

    return records;
  }
}
