/**
 * Client-side overlay script injected into inspected pages via Playwright.
 * Runs in isolated Shadow DOM to prevent interfering with target application styles or scripts.
 */
export const OVERLAY_CLIENT_SCRIPT = `
(function() {
  let mode = 'inspect';
  let highlightedElement = null;

  function setupDock() {
    if (document.getElementById('featurelens-overlay-host')) return;
    const parent = document.body || document.documentElement;
    if (!parent) return;

    const host = document.createElement('div');
    host.id = 'featurelens-overlay-host';
    host.style.position = 'fixed';
    host.style.zIndex = '2147483647';
    host.style.top = '12px';
    host.style.right = '12px';
    host.style.pointerEvents = 'none';
    parent.appendChild(host);

    const shadow = host.attachShadow({ mode: 'open' });
    const dock = document.createElement('div');
    dock.id = 'fl-dock';
    dock.style.pointerEvents = 'auto';
    dock.style.background = '#171E27';
    dock.style.color = '#E8EDF4';
    dock.style.fontFamily = '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    dock.style.fontSize = '12px';
    dock.style.padding = '8px 12px';
    dock.style.borderRadius = '6px';
    dock.style.border = '1px solid #343E4B';
    dock.style.boxShadow = '0 4px 12px rgba(0,0,0,0.2)';
    dock.style.display = 'flex';
    dock.style.alignItems = 'center';
    dock.style.gap = '8px';

    dock.innerHTML = \`
      <span style="font-weight:600;">FeatureLens</span>
      <span id="fl-mode-badge" style="background:#243A59;color:#81ADFF;padding:2px 6px;border-radius:4px;font-size:11px;">INSPECT</span>
    \`;
    shadow.appendChild(dock);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', setupDock);
  } else {
    setupDock();
  }

  // Outline element during inspect
  document.addEventListener('mouseover', (e) => {
    if (mode !== 'inspect') return;
    const host = document.getElementById('featurelens-overlay-host');
    if (host && host.contains(e.target)) return;

    if (highlightedElement && highlightedElement !== e.target) {
      highlightedElement.style.outline = '';
    }
    highlightedElement = e.target;
    if (highlightedElement && highlightedElement.style) {
      highlightedElement.style.outline = '2px solid #1758B6';
      highlightedElement.style.outlineOffset = '-2px';
    }
  }, true);

  document.addEventListener('mouseout', (e) => {
    if (mode !== 'inspect') return;
    if (e.target && e.target.style) {
      e.target.style.outline = '';
    }
  }, true);

  // Click-to-Code in inspect mode / Record click
  document.addEventListener('click', (e) => {
    const host = document.getElementById('featurelens-overlay-host');
    if (host && host.contains(e.target)) return;

    if (mode === 'inspect') {
      e.preventDefault();
      e.stopPropagation();

      let target = e.target;
      let flId = null;
      let isAncestor = false;

      while (target && target !== document.body && target !== document.documentElement) {
        if (target.getAttribute && target.getAttribute('data-fl-id')) {
          flId = target.getAttribute('data-fl-id');
          break;
        }
        target = target.parentElement;
        isAncestor = true;
      }

      if (window.__FEATURELENS_ON_INSPECT__) {
        window.__FEATURELENS_ON_INSPECT__({
          flId: flId,
          isAncestor: isAncestor && flId !== null,
          tagName: e.target.tagName,
          testId: e.target.getAttribute('data-testid') || undefined,
          role: e.target.getAttribute('role') || undefined,
          text: e.target.innerText ? e.target.innerText.slice(0, 50) : undefined
        });
      }
    } else if (mode === 'record') {
      if (window.__FEATURELENS_ON_ACTION__) {
        window.__FEATURELENS_ON_ACTION__({
          type: 'click',
          tagName: e.target.tagName,
          testId: e.target.getAttribute('data-testid') || undefined,
          role: e.target.getAttribute('role') || undefined,
          text: e.target.innerText ? e.target.innerText.slice(0, 50) : undefined
        });
      }
    }
  }, true);

  // Record input / fill
  document.addEventListener('input', (e) => {
    if (mode !== 'record') return;
    const host = document.getElementById('featurelens-overlay-host');
    if (host && host.contains(e.target)) return;

    const isPassword = e.target.type === 'password' || /pass|secret|token/i.test(e.target.name || '');
    if (window.__FEATURELENS_ON_ACTION__) {
      window.__FEATURELENS_ON_ACTION__({
        type: 'fill',
        tagName: e.target.tagName,
        testId: e.target.getAttribute('data-testid') || undefined,
        name: e.target.name || undefined,
        isSecret: isPassword,
        value: isPassword ? '[VARIABLE:PASSWORD]' : e.target.value
      });
    }
  }, true);

  window.__FEATURELENS_SET_MODE__ = function(nextMode) {
    mode = nextMode;
    const host = document.getElementById('featurelens-overlay-host');
    if (host && host.shadowRoot) {
      const badge = host.shadowRoot.getElementById('fl-mode-badge');
      if (badge) badge.innerText = nextMode.toUpperCase();
    }
    if (highlightedElement && highlightedElement.style) {
      highlightedElement.style.outline = '';
    }
  };
})();
`;
