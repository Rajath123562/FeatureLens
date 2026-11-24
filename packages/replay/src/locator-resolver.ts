import type { Page, Locator as PlaywrightLocator } from "playwright";
import { Locator } from "@featurelens/core";

export class AmbiguousLocatorError extends Error {
  constructor(public readonly count: number, public readonly locator: Locator) {
    super(`Ambiguous locator matched ${count} elements (spec forbids clicking first match): ${JSON.stringify(locator)}`);
    this.name = "AmbiguousLocatorError";
  }
}

export class LocatorNotFoundError extends Error {
  constructor(public readonly locator: Locator | Locator[]) {
    super(`Element not found for locator candidates: ${JSON.stringify(locator)}`);
    this.name = "LocatorNotFoundError";
  }
}

export interface ResolvedLocator {
  locator: PlaywrightLocator;
  candidateUsed: Locator;
  fallbackUsed: boolean;
}

/**
 * Resolves a locator candidate or ordered candidates list:
 * - testid -> [data-testid="..."]
 * - role -> getByRole(...)
 * - label -> getByLabel(...)
 * - attribute -> [name="..."], [placeholder="..."]
 * - css -> scoped selector
 * 
 * Enforces strict uniqueness: count() must equal 1.
 * If count > 1 -> throws AmbiguousLocatorError.
 * If count === 0 -> tries fallback candidates in order.
 */
export async function resolveLocator(
  page: Page,
  candidateOrCandidates: Locator | Locator[],
  options?: { timeoutMs?: number }
): Promise<ResolvedLocator> {
  const candidates = Array.isArray(candidateOrCandidates)
    ? candidateOrCandidates
    : [candidateOrCandidates];

  const timeoutMs = options?.timeoutMs ?? 5000;
  let firstAmbiguous: AmbiguousLocatorError | null = null;

  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i]!;
    let pwLocator: PlaywrightLocator;

    switch (candidate.kind) {
      case "testid":
        pwLocator = page.locator(`[data-testid="${candidate.value}"]`);
        break;
      case "role":
        pwLocator = page.getByRole((candidate.role || candidate.value) as any, {
          name: candidate.text || undefined,
        });
        break;
      case "label":
        pwLocator = page.getByLabel(candidate.value);
        break;
      case "attribute":
        pwLocator = page.locator(candidate.value);
        break;
      case "css":
        pwLocator = page.locator(candidate.value);
        break;
      default:
        pwLocator = page.locator(candidate.value);
    }

    try {
      // Wait for locator count with bounded timeout
      await pwLocator.first().waitFor({ state: "attached", timeout: Math.min(timeoutMs, 2000) }).catch(() => {});
      const count = await pwLocator.count();

      if (count === 1) {
        return {
          locator: pwLocator,
          candidateUsed: candidate,
          fallbackUsed: i > 0,
        };
      } else if (count > 1) {
        firstAmbiguous = new AmbiguousLocatorError(count, candidate);
        // Do not use ambiguous match; continue or throw
      }
    } catch {
      // Continue to next candidate
    }
  }

  if (firstAmbiguous) {
    throw firstAmbiguous;
  }

  throw new LocatorNotFoundError(candidates);
}
