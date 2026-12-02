/**
 * Strictly escapes HTML characters to prevent XSS and DOM injection attacks (FL-23, Spec 08).
 */
export function escapeHtml(str: unknown): string {
  if (str === null || str === undefined) return "";
  const s = String(str);
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Escapes characters that could be interpreted as prompt injection or markdown code fence break
 * in agent prompt generation (FIX_PROMPT.md).
 */
export function escapePromptText(str: unknown): string {
  if (str === null || str === undefined) return "";
  const s = String(str);
  return s
    .replace(/```/g, "'''")
    .replace(
      /<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi,
      "[REDACTED_SCRIPT]",
    )
    .replace(/system:/gi, "system_note:")
    .replace(/assistant:/gi, "assistant_note:");
}
