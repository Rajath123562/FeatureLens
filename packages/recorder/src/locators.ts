import { Locator } from "@featurelens/core";

export function generateLocators(elementDetails: {
  tagName: string;
  testId?: string;
  role?: string;
  accessibleName?: string;
  labelText?: string;
  id?: string;
  name?: string;
  placeholder?: string;
  cssSelector?: string;
}): Locator[] {
  const locators: Locator[] = [];

  // 1. Explicit data-testid (highest confidence)
  if (elementDetails.testId) {
    locators.push({
      kind: "testid",
      value: `[data-testid='${elementDetails.testId}']`
    });
  }

  // 2. Semantic role + name
  if (elementDetails.role && elementDetails.accessibleName) {
    locators.push({
      kind: "role",
      value: elementDetails.role,
      role: elementDetails.role,
      text: elementDetails.accessibleName
    });
  }

  // 3. Associated label or aria-label
  if (elementDetails.labelText) {
    locators.push({
      kind: "label",
      value: elementDetails.labelText,
      text: elementDetails.labelText
    });
  }

  // 4. Stable DOM attributes (name, placeholder)
  if (elementDetails.name) {
    locators.push({
      kind: "attribute",
      value: `[name='${elementDetails.name}']`
    });
  }
  if (elementDetails.placeholder) {
    locators.push({
      kind: "attribute",
      value: `[placeholder='${elementDetails.placeholder}']`
    });
  }

  // 5. Scoped CSS selector (last resort)
  if (elementDetails.id) {
    locators.push({
      kind: "css",
      value: `#${elementDetails.id}`
    });
  } else if (elementDetails.cssSelector) {
    locators.push({
      kind: "css",
      value: elementDetails.cssSelector
    });
  } else {
    locators.push({
      kind: "css",
      value: elementDetails.tagName.toLowerCase()
    });
  }

  return locators;
}
