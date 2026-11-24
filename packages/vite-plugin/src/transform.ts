import crypto from "node:crypto";
import { SourceManifest } from "./manifest.js";

/**
 * Transforms JSX/TSX source code in development mode to attach opaque
 * data-fl-id attributes to host elements (div, button, a, input, form, etc.).
 * Strictly avoids third-party node_modules or production builds.
 */
export function transformJsxSource(
  code: string,
  filePath: string,
  manifest: SourceManifest
): { code: string; transformed: boolean } {
  // Only instrument project-owned source files
  if (filePath.includes("node_modules") || filePath.includes(".vite") || (!filePath.endsWith(".tsx") && !filePath.endsWith(".jsx"))) {
    return { code, transformed: false };
  }

  const fileHash = crypto.createHash("sha256").update(code).digest("hex").slice(0, 16);
  let transformed = false;

  // Regex matching JSX opening tags of standard HTML host elements (lowercased)
  // E.g. <button, <div, <a, <input, <span, <section, <header, <footer, <form
  const hostElementRegex = /<([a-z][a-z0-9]*)(\s+[^>]*)?(\/?>)/g;

  const lines = code.split("\n");
  const transformedLines = lines.map((lineText, lineIdx) => {
    const lineNum = lineIdx + 1;
    return lineText.replace(hostElementRegex, (match, tag, existingAttrs = "", closeBracket, offset) => {
      // Don't duplicate if already present
      if (existingAttrs.includes("data-fl-id=")) {
        return match;
      }

      const colNum = offset + 1;
      const markerId = manifest.register(filePath, lineNum, colNum, fileHash);
      transformed = true;
      return `<${tag} data-fl-id="${markerId}"${existingAttrs}${closeBracket}`;
    });
  });

  return {
    code: transformedLines.join("\n"),
    transformed
  };
}
