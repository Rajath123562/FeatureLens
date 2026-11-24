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
    this.projectRoot = projectRoot;
  }

  public async start(): Promise<void> {
    if (this.isCollecting) return;
    this.isCollecting = true;
    await this.page.coverage.startJSCoverage({
      resetOnNavigation: false
    });
  }

  public async stop(): Promise<FileCoverageRecord[]> {
    if (!this.isCollecting) return [];
    this.isCollecting = false;

    const entries = await this.page.coverage.stopJSCoverage();
    const records: FileCoverageRecord[] = [];

    for (const entry of entries) {
      const url = entry.url;
      // Filter internal browser schemes or data URLs
      if (!url.startsWith("http://") && !url.startsWith("https://")) {
        continue;
      }

      const isVendor = url.includes("node_modules") || url.includes("/@vite/") || url.includes("/@react-refresh");
      let relativePath = url;
      try {
        const parsed = new URL(url);
        relativePath = parsed.pathname.replace(/^\/+/, "");
      } catch {
        // Keep raw url
      }

      // Map executed ranges
      const ranges = entry.functions.flatMap((fn) =>
        fn.ranges.map((r) => ({
          start: r.startOffset,
          end: r.endOffset,
          count: r.count
        }))
      );

      records.push({
        url,
        relativePath,
        ranges,
        isVendor,
        completeness: ranges.length > 0 ? "COMPLETE" : "PARTIAL"
      });
    }

    return records;
  }
}
