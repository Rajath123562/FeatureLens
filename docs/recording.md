# Recording & Assertions

FeatureLens provides deterministic browser workflow recording and verification.

## Ranked Locator Strategy

When recording user actions, FeatureLens generates ranked candidate locators in order of robustness:

1. `data-testid` / `data-test` attributes (most resilient to styling changes)
2. Semantic ARIA roles (`role="button"[name="Submit"]`)
3. Accessible text content (`text="Checkout"`)
4. Scoped CSS hierarchy

During replay, the resolver attempts candidates in order. If multiple elements match a locator, FeatureLens raises an `AmbiguousLocatorError` rather than guessing.

---

## Supported Assertion Types

FeatureLens supports 11 deterministic assertion types:

1. `visible`: Target element must be visible in the active viewport.
2. `hidden`: Target element must be absent or hidden (`display: none`, `visibility: hidden`).
3. `text_equals`: Normalized inner text of target element must match expected string exactly.
4. `text_contains`: Normalized inner text must contain expected substring.
5. `url_path`: Browser URL pathname must match expected path.
6. `value_equals`: Form input value must match expected value.
7. `element_count`: Matching element count in DOM must match expected integer.
8. `enabled`: Target control must not be disabled.
9. `checked`: Checkbox or radio input must be in checked state.
10. `response_status`: Intercepted API response status code must match expected status (e.g. 200).
11. `response_field_equals`: JSON field resolved via RFC 6901 pointer must equal expected value.

---

## Anti-Flakiness Rules

- Zero arbitrary fixed sleeps (`sleep(1000)`).
- Assertions automatically wait for DOM stability up to configured timeout (default: 5000ms).
- Zero automatic retries that conceal intermittent race conditions.
