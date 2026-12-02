import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

export interface ModuleNode {
  filePath: string; // normalized relative to project root
  imports: string[]; // relative paths of directly imported local modules
  hasDynamicImport: boolean;
}

export class StaticDependencyGraph {
  private nodes = new Map<string, ModuleNode>();
  private reverseIndex = new Map<string, Set<string>>(); // targetFile -> Set of files that import it

  constructor(public readonly projectRoot: string) {}

  private normalize(filePath: string): string {
    return filePath.replace(/\\/g, "/").replace(/^\.\//, "");
  }

  /**
   * Resolves a module specifier (e.g. "./Button", "../utils") relative to importing file.
   */
  public resolveModulePath(fromFile: string, specifier: string): string | null {
    if (!specifier.startsWith(".")) {
      // External package dependency (e.g. "react", "express")
      return null;
    }

    const fromDir = path.dirname(path.resolve(this.projectRoot, fromFile));
    const targetBase = path.resolve(fromDir, specifier);

    const candidates = [
      targetBase,
      `${targetBase}.ts`,
      `${targetBase}.tsx`,
      `${targetBase}.js`,
      `${targetBase}.jsx`,
      path.join(targetBase, "index.ts"),
      path.join(targetBase, "index.tsx"),
      path.join(targetBase, "index.js"),
      path.join(targetBase, "index.jsx"),
    ];

    for (const candidate of candidates) {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        const rel = path.relative(this.projectRoot, candidate);
        return this.normalize(rel);
      }
    }

    return null;
  }

  /**
   * Parses a single TypeScript/JavaScript source file and extracts its import dependencies using TypeScript AST.
   */
  public addFile(relPath: string, content?: string): ModuleNode {
    const normalized = this.normalize(relPath);
    if (this.nodes.has(normalized)) {
      return this.nodes.get(normalized)!;
    }

    const fullPath = path.resolve(this.projectRoot, normalized);
    const sourceText = content ?? (fs.existsSync(fullPath) ? fs.readFileSync(fullPath, "utf8") : "");

    const sourceFile = ts.createSourceFile(
      normalized,
      sourceText,
      ts.ScriptTarget.Latest,
      true
    );

    const imports: string[] = [];
    let hasDynamicImport = false;

    const visit = (node: ts.Node) => {
      // 1. Static import: import ... from "..."
      if (ts.isImportDeclaration(node)) {
        if (ts.isStringLiteral(node.moduleSpecifier)) {
          const spec = node.moduleSpecifier.text;
          const resolved = this.resolveModulePath(normalized, spec);
          if (resolved) {
            imports.push(resolved);
          }
        }
      }
      // 2. Export declaration: export ... from "..."
      else if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
        if (ts.isStringLiteral(node.moduleSpecifier)) {
          const spec = node.moduleSpecifier.text;
          const resolved = this.resolveModulePath(normalized, spec);
          if (resolved) {
            imports.push(resolved);
          }
        }
      }
      // 3. Dynamic import: import(...) or require(...)
      else if (ts.isCallExpression(node)) {
        if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
          const arg = node.arguments[0];
          if (arg && ts.isStringLiteral(arg)) {
            const resolved = this.resolveModulePath(normalized, arg.text);
            if (resolved) {
              imports.push(resolved);
            } else {
              hasDynamicImport = true;
            }
          } else {
            // Dynamic variable inside import(...) -> cannot resolve statically
            hasDynamicImport = true;
          }
        } else if (ts.isIdentifier(node.expression) && node.expression.text === "require") {
          const arg = node.arguments[0];
          if (arg && ts.isStringLiteral(arg)) {
            const resolved = this.resolveModulePath(normalized, arg.text);
            if (resolved) imports.push(resolved);
          }
        }
      }

      ts.forEachChild(node, visit);
    };

    visit(sourceFile);

    const moduleNode: ModuleNode = {
      filePath: normalized,
      imports,
      hasDynamicImport,
    };

    this.nodes.set(normalized, moduleNode);

    // Update reverse dependency index
    for (const imp of imports) {
      if (!this.reverseIndex.has(imp)) {
        this.reverseIndex.set(imp, new Set());
      }
      this.reverseIndex.get(imp)!.add(normalized);
    }

    return moduleNode;
  }

  /**
   * Finds all modules that directly or transitively import targetFile.
   */
  public getTransitiveImporters(targetFile: string, maxDepth = 20): Set<string> {
    const normalized = this.normalize(targetFile);
    const result = new Set<string>();
    const queue: { file: string; depth: number }[] = [{ file: normalized, depth: 0 }];

    while (queue.length > 0) {
      const { file, depth } = queue.shift()!;
      if (depth >= maxDepth) continue;

      const importers = this.reverseIndex.get(file);
      if (importers) {
        for (const imp of importers) {
          if (!result.has(imp)) {
            result.add(imp);
            queue.push({ file: imp, depth: depth + 1 });
          }
        }
      }
    }

    return result;
  }

  /**
   * Checks if targetFile is directly or transitively imported by importingFile.
   */
  public isImportedBy(targetFile: string, importingFile: string): boolean {
    return this.getTransitiveImporters(targetFile).has(this.normalize(importingFile));
  }

  public getNode(filePath: string): ModuleNode | undefined {
    return this.nodes.get(this.normalize(filePath));
  }

  /**
   * Programmatically registers a direct dependency between two local modules.
   */
  public addDependency(fromFile: string, importedFile: string): void {
    const fromNorm = this.normalize(fromFile);
    const impNorm = this.normalize(importedFile);

    if (!this.nodes.has(fromNorm)) {
      this.nodes.set(fromNorm, { filePath: fromNorm, imports: [], hasDynamicImport: false });
    }
    this.nodes.get(fromNorm)!.imports.push(impNorm);

    if (!this.reverseIndex.has(impNorm)) {
      this.reverseIndex.set(impNorm, new Set());
    }
    this.reverseIndex.get(impNorm)!.add(fromNorm);
  }
}
