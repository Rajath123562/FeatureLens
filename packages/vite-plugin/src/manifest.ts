import crypto from "node:crypto";

export interface SourceLocation {
  id: string;
  file: string;
  line: number;
  column: number;
  fileHash: string;
}

export class SourceManifest {
  private entries: Map<string, SourceLocation> = new Map();

  public register(file: string, line: number, column: number, fileHash: string): string {
    const raw = `${file}:${line}:${column}:${fileHash}`;
    const id = crypto.createHash("sha256").update(raw).digest("hex").slice(0, 16);
    const loc: SourceLocation = { id, file, line, column, fileHash };
    this.entries.set(id, loc);
    return id;
  }

  public resolve(id: string): SourceLocation | null {
    return this.entries.get(id) ?? null;
  }

  public clear(): void {
    this.entries.clear();
  }

  public size(): number {
    return this.entries.size;
  }
}

export const globalSourceManifest = new SourceManifest();
