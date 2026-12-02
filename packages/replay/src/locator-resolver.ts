import type { Page, Locator as PlaywrightLocator } from "playwright";
import { Locator } from "@featurelens/core";

export class AmbiguousLocatorError extends Error {
  constructor(
    public readonly count: number,
    public readonly locator: Locator,
  ) {
    super(
      `Ambiguous locator matched ${count} elements (spec forbids clicking first match): ${JSON.stringify(locator)}`,
    );
    this.name = "AmbiguousLocatorError";
  }
}

export class LocatorNotFoundError extends Error {
  constructor(public readonly locator: Locator | Locator[]) {
    super(
      `Element not found for locator candidates: ${JSON.stringify(locator)}`,
    );
    this.name = "LocatorNotFoundError";
  }
}

export interface ResolvedLocator {
  locator: PlaywrightLocator;
  candidateUsed: Locator;
  fallbackUsed: boolean;
}

function escapeAttr(val: string): string {
  return val.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

export function buildPlaywrightLocator(
  page: Page,
  candidate: Locator,
): PlaywrightLocator {
  switch (candidate.kind) {
    case "testid":
      return candidate.value.startsWith("[data-testid=")
        ? page.locator(candidate.value)
        : page.locator(`[data-testid="${escapeAttr(candidate.value)}"]`);
    case "role":
      return page.getByRole((candidate.role || candidate.value) as any, {
        name: candidate.text || undefined,
      });
    case "label":
      return page.getByLabel(candidate.value);
    case "attribute":
    case "css":
    default:
      return page.locator(candidate.value);
  }
}

/**
 * Resolves a locator candidate or ordered candidates list enforcing strict uniqueness (count === 1).
 */
export async function resolveLocator(
  page: Page,
  candidateOrCandidates: Locator | Locator[],
  options?: { timeoutMs?: number },
): Promise<ResolvedLocator> {
  const candidates = Array.isArray(candidateOrCandidates)
    ? candidateOrCandidates
    : [candidateOrCandidates];

  const timeoutMs = options?.timeoutMs ?? 5000;
  let firstAmbiguous: AmbiguousLocatorError | null = null;

  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i]!;
    const pwLocator = buildPlaywrightLocator(page, candidate);

    try {
      await pwLocator
        .first()
        .waitFor({ state: "attached", timeout: timeoutMs })
        .catch(() => {});
      const count = await pwLocator.count();

      if (count === 1) {
        return {
          locator: pwLocator,
          candidateUsed: candidate,
          fallbackUsed: i > 0,
        };
      } else if (count > 1) {
        firstAmbiguous = new AmbiguousLocatorError(count, candidate);
      }
    } catch (err: any) {
      if (
        err?.name === "TargetClosedError" ||
        /Target closed|browser has been closed/i.test(String(err?.message))
      ) {
        throw err;
      }
    }
  }

  if (firstAmbiguous) {
    throw firstAmbiguous;
  }

  throw new LocatorNotFoundError(candidates);
}
