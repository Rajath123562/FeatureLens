import { Locator } from "@featurelens/core";

function escapeCssAttrValue(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

function escapeCssId(id: string): string {
  // CSS.escape equivalent for Node without DOM dependency
  return id.replace(/([^\w-])/g, "\\$1").replace(/^(\d)/, "\\3$1 ");
}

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

  if (elementDetails.testId) {
    locators.push({
      kind: "testid",
      value: `[data-testid='${escapeCssAttrValue(elementDetails.testId)}']`,
    });
  }

  if (elementDetails.role && elementDetails.accessibleName) {
    locators.push({
      kind: "role",
      value: elementDetails.role,
      role: elementDetails.role,
      text: elementDetails.accessibleName,
    });
  }

  if (elementDetails.labelText) {
    locators.push({
      kind: "label",
      value: elementDetails.labelText,
      text: elementDetails.labelText,
    });
  }

  if (elementDetails.name) {
    locators.push({
      kind: "attribute",
      value: `[name='${escapeCssAttrValue(elementDetails.name)}']`,
    });
  }
  if (elementDetails.placeholder) {
    locators.push({
      kind: "attribute",
      value: `[placeholder='${escapeCssAttrValue(elementDetails.placeholder)}']`,
    });
  }

  if (elementDetails.id) {
    locators.push({
      kind: "css",
      value: `#${escapeCssId(elementDetails.id)}`,
    });
  } else if (elementDetails.cssSelector) {
    locators.push({
      kind: "css",
      value: elementDetails.cssSelector,
    });
  } else {
    locators.push({
      kind: "css",
      value: (elementDetails.tagName || "div").toLowerCase(),
    });
  }

  return locators;
}
