import crypto from "node:crypto";
import ts from "typescript";
import { SourceManifest } from "./manifest.js";

/**
 * Transforms JSX/TSX source code in development mode using TypeScript AST to attach
 * opaque data-fl-id attributes to lowercase host elements (div, button, a, input, etc.).
 * Strips Vite HMR query suffixes (?t=...) cleanly, handles multi-line JSX tags, arrow
 * callbacks, and TypeScript generic typeArguments while excluding node_modules/.vite caches.
 */
export function transformJsxSource(
  code: string,
  filePath: string,
  manifest: SourceManifest,
): { code: string; transformed: boolean } {
  const cleanPath = filePath.split("?")[0]!.split("#")[0]!;
  if (
    /(?:^|[\\/])node_modules(?:[\\/]|$)/.test(cleanPath) ||
    /(?:^|[\\/])\.vite(?:[\\/]|$)/.test(cleanPath) ||
    (!cleanPath.endsWith(".tsx") && !cleanPath.endsWith(".jsx"))
  ) {
    return { code, transformed: false };
  }

  const fileHash = crypto
    .createHash("sha256")
    .update(code)
    .digest("hex")
    .slice(0, 16);
  const scriptKind = cleanPath.endsWith(".tsx")
    ? ts.ScriptKind.TSX
    : ts.ScriptKind.JSX;
  const sourceFile = ts.createSourceFile(
    cleanPath,
    code,
    ts.ScriptTarget.Latest,
    true,
    scriptKind,
  );

  const edits: Array<{ pos: number; text: string }> = [];

  const visit = (node: ts.Node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tagName = node.tagName;
      if (
        ts.isIdentifier(tagName) &&
        /^[a-z][a-zA-Z0-9-]*$/.test(tagName.text)
      ) {
        const hasFlId = node.attributes.properties.some(
          (prop) =>
            ts.isJsxAttribute(prop) &&
            ts.isIdentifier(prop.name) &&
            prop.name.text === "data-fl-id",
        );
        if (!hasFlId) {
          const { line, character } = sourceFile.getLineAndCharacterOfPosition(
            node.getStart(sourceFile),
          );
          const markerId = manifest.register(
            cleanPath,
            line + 1,
            character + 1,
            fileHash,
          );
          // node.attributes.pos is immediately after tagName (and any typeArguments)
          edits.push({
            pos: node.attributes.pos,
            text: ` data-fl-id="${markerId}"`,
          });
        }
      }
    }
    ts.forEachChild(node, visit);
  };

  visit(sourceFile);

  if (edits.length === 0) {
    return { code, transformed: false };
  }

  edits.sort((a, b) => b.pos - a.pos);
  let output = code;
  for (const edit of edits) {
    output = output.slice(0, edit.pos) + edit.text + output.slice(edit.pos);
  }

  return {
    code: output,
    transformed: true,
  };
}
