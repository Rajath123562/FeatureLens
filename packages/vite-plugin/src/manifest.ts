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
  private idsByFile: Map<string, { fileHash: string; ids: string[] }> =
    new Map();

  public register(
    file: string,
    line: number,
    column: number,
    fileHash: string,
  ): string {
    const existing = this.idsByFile.get(file);
    if (existing && existing.fileHash !== fileHash) {
      for (const oldId of existing.ids) {
        this.entries.delete(oldId);
      }
      this.idsByFile.set(file, { fileHash, ids: [] });
    } else if (!existing) {
      this.idsByFile.set(file, { fileHash, ids: [] });
    }

    const raw = `${file}:${line}:${column}:${fileHash}`;
    const id = crypto
      .createHash("sha256")
      .update(raw)
      .digest("hex")
      .slice(0, 24);
    const loc: SourceLocation = { id, file, line, column, fileHash };
    this.entries.set(id, loc);
    this.idsByFile.get(file)!.ids.push(id);
    return id;
  }

  public resolve(id: string): SourceLocation | null {
    return this.entries.get(id) ?? null;
  }

  public clear(): void {
    this.entries.clear();
    this.idsByFile.clear();
  }

  public size(): number {
    return this.entries.size;
  }
}

export const globalSourceManifest = new SourceManifest();
