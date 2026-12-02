import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import ts from "typescript";
import { isPathInsideRoot } from "@featurelens/core";

export interface ModuleNode {
  filePath: string;
  imports: string[];
  hasDynamicImport: boolean;
  contentHash?: string;
}

export class StaticDependencyGraph {
  private nodes = new Map<string, ModuleNode>();
  private reverseIndex = new Map<string, Set<string>>();
  private tsCompilerOptions: ts.CompilerOptions = {};

  constructor(public readonly projectRoot: string) {
    this.loadTsConfig();
  }

  private loadTsConfig(): void {
    const cfgPath = path.join(this.projectRoot, "tsconfig.json");
    if (!fs.existsSync(cfgPath)) return;
    try {
      const read = ts.readConfigFile(cfgPath, (p) =>
        fs.readFileSync(p, "utf8"),
      );
      if (!read.error && read.config) {
        const parsed = ts.parseJsonConfigFileContent(
          read.config,
          ts.sys,
          this.projectRoot,
        );
        this.tsCompilerOptions = parsed.options || {};
      }
    } catch {
      // ignore invalid tsconfig and use relative resolution
    }
  }

  private normalize(filePath: string): string {
    return filePath.replace(/\\/g, "/").replace(/^\.\//, "");
  }

  private probeModuleCandidates(targetBase: string): string | null {
    const extStripped = targetBase.replace(/\.(?:js|jsx|mjs|cjs)$/i, "");
    const bases =
      extStripped !== targetBase ? [extStripped, targetBase] : [targetBase];
    const exts = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"];
    const candidates: string[] = [];

    for (const base of bases) {
      candidates.push(base);
      for (const ext of exts) {
        candidates.push(`${base}${ext}`);
      }
      for (const ext of [".ts", ".tsx", ".js", ".jsx"]) {
        candidates.push(path.join(base, `index${ext}`));
      }
    }

    for (const candidate of candidates) {
      if (!isPathInsideRoot(this.projectRoot, candidate)) {
        continue;
      }
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        const rel = path.relative(this.projectRoot, candidate);
        return this.normalize(rel);
      }
    }
    return null;
  }

  public resolveModulePath(fromFile: string, specifier: string): string | null {
    if (specifier.startsWith(".")) {
      const fromDir = path.dirname(path.resolve(this.projectRoot, fromFile));
      return this.probeModuleCandidates(path.resolve(fromDir, specifier));
    }

    const baseUrl = this.tsCompilerOptions.baseUrl
      ? path.resolve(this.projectRoot, this.tsCompilerOptions.baseUrl)
      : this.projectRoot;

    const pathsMap = this.tsCompilerOptions.paths;
    if (pathsMap) {
      for (const [pattern, targets] of Object.entries(pathsMap)) {
        const starIdx = pattern.indexOf("*");
        if (starIdx === -1) {
          if (specifier === pattern) {
            for (const t of targets) {
              const found = this.probeModuleCandidates(
                path.resolve(baseUrl, t),
              );
              if (found) return found;
            }
          }
        } else {
          const prefix = pattern.slice(0, starIdx);
          const suffix = pattern.slice(starIdx + 1);
          if (specifier.startsWith(prefix) && specifier.endsWith(suffix)) {
            const matched = specifier.slice(
              prefix.length,
              specifier.length - suffix.length,
            );
            for (const t of targets) {
              const replaced = t.replace("*", matched);
              const found = this.probeModuleCandidates(
                path.resolve(baseUrl, replaced),
              );
              if (found) return found;
            }
          }
        }
      }
    }

    if (this.tsCompilerOptions.baseUrl) {
      const found = this.probeModuleCandidates(
        path.resolve(baseUrl, specifier),
      );
      if (found) return found;
    }

    return null;
  }

  public invalidateFile(relPath: string): void {
    const normalized = this.normalize(relPath);
    const prev = this.nodes.get(normalized);
    if (prev) {
      for (const imp of prev.imports) {
        this.reverseIndex.get(imp)?.delete(normalized);
      }
      this.nodes.delete(normalized);
    }
  }

  public addFile(relPath: string, content?: string): ModuleNode {
    const normalized = this.normalize(relPath);
    const fullPath = path.resolve(this.projectRoot, normalized);
    if (!isPathInsideRoot(this.projectRoot, normalized)) {
      throw new Error(`StaticDependencyGraph path escapes root: ${relPath}`);
    }

    const sourceText =
      content ??
      (fs.existsSync(fullPath) ? fs.readFileSync(fullPath, "utf8") : "");
    const contentHash = crypto
      .createHash("sha256")
      .update(sourceText)
      .digest("hex");

    const cached = this.nodes.get(normalized);
    if (cached && cached.contentHash === contentHash) {
      return cached;
    }
    if (cached) {
      this.invalidateFile(normalized);
    }

    const sourceFile = ts.createSourceFile(
      normalized,
      sourceText,
      ts.ScriptTarget.Latest,
      true,
    );

    const imports: string[] = [];
    let hasDynamicImport = false;

    const visit = (node: ts.Node) => {
      if (
        ts.isImportDeclaration(node) &&
        ts.isStringLiteral(node.moduleSpecifier)
      ) {
        if (!node.importClause?.isTypeOnly) {
          const resolved = this.resolveModulePath(
            normalized,
            node.moduleSpecifier.text,
          );
          if (resolved) imports.push(resolved);
        }
      } else if (
        ts.isExportDeclaration(node) &&
        node.moduleSpecifier &&
        ts.isStringLiteral(node.moduleSpecifier)
      ) {
        if (!node.isTypeOnly) {
          const resolved = this.resolveModulePath(
            normalized,
            node.moduleSpecifier.text,
          );
          if (resolved) imports.push(resolved);
        }
      } else if (ts.isCallExpression(node)) {
        if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
          const arg = node.arguments[0];
          if (arg && ts.isStringLiteral(arg)) {
            const resolved = this.resolveModulePath(normalized, arg.text);
            if (resolved) imports.push(resolved);
            else hasDynamicImport = true;
          } else {
            hasDynamicImport = true;
          }
        } else if (
          ts.isIdentifier(node.expression) &&
          node.expression.text === "require"
        ) {
          const arg = node.arguments[0];
          if (arg && ts.isStringLiteral(arg)) {
            const resolved = this.resolveModulePath(normalized, arg.text);
            if (resolved) imports.push(resolved);
          } else {
            hasDynamicImport = true;
          }
        }
      }

      ts.forEachChild(node, visit);
    };

    visit(sourceFile);

    const moduleNode: ModuleNode = {
      filePath: normalized,
      imports: Array.from(new Set(imports)),
      hasDynamicImport,
      contentHash,
    };

    this.nodes.set(normalized, moduleNode);
    for (const imp of moduleNode.imports) {
      if (!this.reverseIndex.has(imp)) {
        this.reverseIndex.set(imp, new Set());
      }
      this.reverseIndex.get(imp)!.add(normalized);
    }

    return moduleNode;
  }

  public getTransitiveImportersWithBudget(
    targetFile: string,
    maxDepth = 20,
    maxNodes = 5000,
  ): { importers: Set<string>; partial: boolean } {
    const normalized = this.normalize(targetFile);
    const result = new Set<string>();
    const queue: { file: string; depth: number }[] = [
      { file: normalized, depth: 0 },
    ];
    const visited = new Set<string>([normalized]);
    let partial = false;

    while (queue.length > 0) {
      const current = queue.shift()!;
      if (current.depth >= maxDepth) {
        partial = true;
        continue;
      }

      const directImporters = this.reverseIndex.get(current.file);
      if (directImporters) {
        for (const importer of directImporters) {
          if (!visited.has(importer)) {
            if (result.size >= maxNodes) {
              partial = true;
              break;
            }
            visited.add(importer);
            result.add(importer);
            queue.push({ file: importer, depth: current.depth + 1 });
          }
        }
      }
    }

    return { importers: result, partial };
  }

  public getTransitiveImporters(
    targetFile: string,
    maxDepth = 20,
  ): Set<string> {
    return this.getTransitiveImportersWithBudget(targetFile, maxDepth)
      .importers;
  }

  public isImportedBy(dependencyFile: string, consumerFile: string): boolean {
    const depNorm = this.normalize(dependencyFile);
    const consumerNorm = this.normalize(consumerFile);
    if (depNorm === consumerNorm) return true;
    return this.getTransitiveImporters(depNorm).has(consumerNorm);
  }

  public getNode(filePath: string): ModuleNode | undefined {
    return this.nodes.get(this.normalize(filePath));
  }

  public getAllNodes(): ModuleNode[] {
    return Array.from(this.nodes.values());
  }

  /**
   * Programmatically registers a dependency edge between two workspace-relative files.
   */
  public addDependency(fromFile: string, toFile: string): void {
    const fromNorm = this.normalize(fromFile);
    const toNorm = this.normalize(toFile);

    let fromNode = this.nodes.get(fromNorm);
    if (!fromNode) {
      fromNode = { filePath: fromNorm, imports: [], hasDynamicImport: false };
      this.nodes.set(fromNorm, fromNode);
    }
    if (!fromNode.imports.includes(toNorm)) {
      fromNode.imports.push(toNorm);
    }

    if (!this.nodes.has(toNorm)) {
      this.nodes.set(toNorm, {
        filePath: toNorm,
        imports: [],
        hasDynamicImport: false,
      });
    }
    let revSet = this.reverseIndex.get(toNorm);
    if (!revSet) {
      revSet = new Set();
      this.reverseIndex.set(toNorm, revSet);
    }
    revSet.add(fromNorm);
  }
}
