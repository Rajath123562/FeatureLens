import type { Page } from "playwright";
import { Assertion } from "@featurelens/core";
import {
  resolveLocator,
  buildPlaywrightLocator,
  LocatorNotFoundError,
} from "./locator-resolver.js";

export interface AssertionContext {
  responseLog?: {
    method: string;
    url: string;
    status: number;
    bodyJson?: any;
  }[];
  variables?: Record<string, string>;
  timeoutMs?: number;
}

export interface AssertionEvaluationResult {
  pass: boolean;
  expected: unknown;
  actual: unknown;
  error?: string;
}

function resolveJsonPointer(obj: any, pointer: string): any {
  if (!pointer || pointer === "" || pointer === "/") return obj;
  const parts = pointer
    .replace(/^\//, "")
    .split("/")
    .map((part) => part.replace(/~1/g, "/").replace(/~0/g, "~"));

  let current = obj;
  for (const part of parts) {
    if (current === null || current === undefined) return undefined;
    current = current[part];
  }
  return current;
}

function normalizeText(text: string | null | undefined): string {
  if (!text) return "";
  return text.replace(/\s+/g, " ").trim();
}

function findMatchingResponse(
  log: NonNullable<AssertionContext["responseLog"]>,
  pointer?: string,
  requireJson = false,
) {
  for (let i = log.length - 1; i >= 0; i--) {
    const r = log[i]!;
    if (requireJson && r.bodyJson === undefined) continue;
    if (!pointer) return r;
    const trimmed = pointer.trim();
    if (trimmed.includes(" ")) {
      const [m, p] = trimmed.split(/\s+/);
      if (r.method.toUpperCase() === m!.toUpperCase() && r.url.includes(p!)) {
        return r;
      }
    } else if (trimmed.startsWith("/")) {
      if (r.url.includes(trimmed)) return r;
    } else if (requireJson) {
      return r;
    } else if (r.url.includes(trimmed)) {
      return r;
    }
  }
  return undefined;
}

export async function evaluateAssertion(
  page: Page,
  assertion: Assertion,
  context: AssertionContext = {},
): Promise<AssertionEvaluationResult> {
  const timeoutMs = context.timeoutMs ?? 5000;

  try {
    switch (assertion.type) {
      case "visible": {
        if (!assertion.target)
          throw new Error("Assertion 'visible' requires a target locator");
        const { locator } = await resolveLocator(page, assertion.target, {
          timeoutMs,
        });
        const isVisible = await locator.isVisible();
        return {
          pass: isVisible === true,
          expected: true,
          actual: isVisible,
          error: isVisible
            ? undefined
            : "Element was expected to be visible, but is hidden",
        };
      }

      case "hidden": {
        if (!assertion.target)
          throw new Error("Assertion 'hidden' requires a target locator");
        try {
          const { locator } = await resolveLocator(page, assertion.target, {
            timeoutMs: Math.min(timeoutMs, 1000),
          });
          const isHidden = await locator.isHidden();
          return {
            pass: isHidden === true,
            expected: true,
            actual: isHidden,
            error: isHidden
              ? undefined
              : "Element was expected to be hidden, but is visible",
          };
        } catch (err) {
          if (err instanceof LocatorNotFoundError && !page.isClosed()) {
            return { pass: true, expected: true, actual: true };
          }
          throw err;
        }
      }

      case "text_equals": {
        if (!assertion.target)
          throw new Error("Assertion 'text_equals' requires a target locator");
        const { locator } = await resolveLocator(page, assertion.target, {
          timeoutMs,
        });
        const rawActual = await locator.textContent();
        const actual = normalizeText(rawActual);
        const expected = normalizeText(String(assertion.expected ?? ""));
        const pass = actual === expected;
        return {
          pass,
          expected,
          actual,
          error: pass
            ? undefined
            : `Text mismatch: expected "${expected}", received "${actual}"`,
        };
      }

      case "text_contains": {
        if (!assertion.target)
          throw new Error(
            "Assertion 'text_contains' requires a target locator",
          );
        const { locator } = await resolveLocator(page, assertion.target, {
          timeoutMs,
        });
        const rawActual = await locator.textContent();
        const actual = normalizeText(rawActual);
        const expected = normalizeText(String(assertion.expected ?? ""));
        const pass = actual.includes(expected);
        return {
          pass,
          expected,
          actual,
          error: pass
            ? undefined
            : `Text "${actual}" does not contain expected substring "${expected}"`,
        };
      }

      case "url_path": {
        const currentUrl = new URL(page.url());
        const actual = currentUrl.pathname;
        const expected = String(assertion.expected ?? "");
        const pass = actual === expected;
        return {
          pass,
          expected,
          actual,
          error: pass
            ? undefined
            : `URL path mismatch: expected "${expected}", received "${actual}"`,
        };
      }

      case "value_equals": {
        if (!assertion.target)
          throw new Error("Assertion 'value_equals' requires a target locator");
        const { locator } = await resolveLocator(page, assertion.target, {
          timeoutMs,
        });
        const actual = await locator.inputValue();
        let expected = String(assertion.expected ?? "");
        if (expected.startsWith("$") && context.variables) {
          const varName = expected.slice(1);
          if (context.variables[varName] !== undefined) {
            expected = context.variables[varName]!;
          }
        }
        const pass = actual === expected;
        return {
          pass,
          expected,
          actual,
          error: pass
            ? undefined
            : `Input value mismatch: expected "${expected}", received "${actual}"`,
        };
      }

      case "element_count": {
        if (!assertion.target)
          throw new Error(
            "Assertion 'element_count' requires a target locator",
          );
        const pwLocator = buildPlaywrightLocator(page, assertion.target);
        const count = await pwLocator.count();
        const expected = Number(assertion.expected ?? 0);
        const pass = count === expected;
        return {
          pass,
          expected,
          actual: count,
          error: pass
            ? undefined
            : `Element count mismatch: expected ${expected}, counted ${count}`,
        };
      }

      case "enabled": {
        if (!assertion.target)
          throw new Error("Assertion 'enabled' requires a target locator");
        const { locator } = await resolveLocator(page, assertion.target, {
          timeoutMs,
        });
        const isEnabled = await locator.isEnabled();
        const expected = assertion.expected !== false;
        const pass = isEnabled === expected;
        return {
          pass,
          expected,
          actual: isEnabled,
          error: pass
            ? undefined
            : `Element enabled state mismatch: expected ${expected}, got ${isEnabled}`,
        };
      }

      case "checked": {
        if (!assertion.target)
          throw new Error("Assertion 'checked' requires a target locator");
        const { locator } = await resolveLocator(page, assertion.target, {
          timeoutMs,
        });
        const isChecked = await locator.isChecked();
        const expected = assertion.expected !== false;
        const pass = isChecked === expected;
        return {
          pass,
          expected,
          actual: isChecked,
          error: pass
            ? undefined
            : `Checkbox checked state mismatch: expected ${expected}, got ${isChecked}`,
        };
      }

      case "response_status": {
        const expected = Number(assertion.expected);
        const log = context.responseLog || [];
        const matched = findMatchingResponse(log, assertion.pointer, false);
        const actualStatus = matched ? matched.status : null;
        const pass = actualStatus === expected;
        return {
          pass,
          expected,
          actual: actualStatus,
          error: pass
            ? undefined
            : `Network response status mismatch for ${assertion.pointer || "request"}: expected ${expected}, got ${actualStatus ?? "no matching response"}`,
        };
      }

      case "response_field_equals": {
        const log = context.responseLog || [];
        const pointer = assertion.pointer || "";
        // Support optional "METHOD /route#/json/ptr" or plain "/json/ptr"
        const hashIdx = pointer.indexOf("#");
        const routeFilter =
          hashIdx >= 0 ? pointer.slice(0, hashIdx) : undefined;
        const jsonPtr = hashIdx >= 0 ? pointer.slice(hashIdx + 1) : pointer;

        const targetResponse = findMatchingResponse(log, routeFilter, true);
        if (!targetResponse || targetResponse.bodyJson === undefined) {
          return {
            pass: false,
            expected: assertion.expected,
            actual: null,
            error:
              "No matching response body available for JSON pointer evaluation",
          };
        }
        const actualValue = resolveJsonPointer(
          targetResponse.bodyJson,
          jsonPtr,
        );
        const pass =
          JSON.stringify(actualValue) === JSON.stringify(assertion.expected);
        return {
          pass,
          expected: assertion.expected,
          actual: actualValue,
          error: pass
            ? undefined
            : `Response field at pointer "${jsonPtr}" mismatch: expected ${JSON.stringify(assertion.expected)}, received ${JSON.stringify(actualValue)}`,
        };
      }

      default:
        return {
          pass: false,
          expected: assertion.expected,
          actual: null,
          error: `Unsupported assertion type: ${(assertion as any).type}`,
        };
    }
  } catch (err: any) {
    if (
      err?.name === "TargetClosedError" ||
      /Target closed|browser has been closed/i.test(String(err?.message))
    ) {
      throw err;
    }
    return {
      pass: false,
      expected: assertion.expected,
      actual: null,
      error: err?.message || "Assertion evaluation failed",
    };
  }
}
