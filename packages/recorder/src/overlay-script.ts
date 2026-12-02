/**
 * Client-side overlay script injected into inspected pages via Playwright.
 * Runs in isolated Shadow DOM to prevent interfering with target application styles or scripts.
 */
export const OVERLAY_CLIENT_SCRIPT = `
(function() {
  let mode = 'inspect';
  let highlightedElement = null;

  function clearHighlight(el) {
    if (!(el instanceof Element) || !el.style) return;
    if (el.dataset && el.dataset.flPrevOutline !== undefined) {
      el.style.outline = el.dataset.flPrevOutline;
      el.style.outlineOffset = el.dataset.flPrevOutlineOffset || '';
      delete el.dataset.flPrevOutline;
      delete el.dataset.flPrevOutlineOffset;
    } else {
      el.style.outline = '';
      el.style.outlineOffset = '';
    }
  }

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

  document.addEventListener('mouseover', (e) => {
    if (mode !== 'inspect') return;
    if (!(e.target instanceof Element)) return;
    const host = document.getElementById('featurelens-overlay-host');
    if (host && host.contains(e.target)) return;

    if (highlightedElement && highlightedElement !== e.target) {
      clearHighlight(highlightedElement);
    }
    highlightedElement = e.target;
    if (highlightedElement.style) {
      if (highlightedElement.dataset && highlightedElement.dataset.flPrevOutline === undefined) {
        highlightedElement.dataset.flPrevOutline = highlightedElement.style.outline || '';
        highlightedElement.dataset.flPrevOutlineOffset = highlightedElement.style.outlineOffset || '';
      }
      highlightedElement.style.outline = '2px solid #1758B6';
      highlightedElement.style.outlineOffset = '-2px';
    }
  }, true);

  document.addEventListener('mouseout', (e) => {
    if (mode !== 'inspect') return;
    if (e.target instanceof Element) {
      clearHighlight(e.target);
    }
  }, true);

  document.addEventListener('click', (e) => {
    if (!(e.target instanceof Element)) return;
    const host = document.getElementById('featurelens-overlay-host');
    if (host && host.contains(e.target)) return;

    const text = typeof e.target.textContent === 'string' ? e.target.textContent.trim().slice(0, 50) : undefined;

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
          tagName: e.target.tagName || 'DIV',
          testId: e.target.getAttribute('data-testid') || undefined,
          role: e.target.getAttribute('role') || undefined,
          text: text || undefined
        });
      }
    } else if (mode === 'record') {
      if (window.__FEATURELENS_ON_ACTION__) {
        window.__FEATURELENS_ON_ACTION__({
          type: 'click',
          tagName: e.target.tagName || 'DIV',
          testId: e.target.getAttribute('data-testid') || undefined,
          role: e.target.getAttribute('role') || undefined,
          text: text || undefined
        });
      }
    }
  }, true);

  document.addEventListener('input', (e) => {
    if (mode !== 'record') return;
    if (!(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement)) return;
    const host = document.getElementById('featurelens-overlay-host');
    if (host && host.contains(e.target)) return;

    const sensitiveHints = [
      e.target.type,
      e.target.name,
      e.target.id,
      e.target.getAttribute('autocomplete'),
      e.target.getAttribute('aria-label'),
      e.target.getAttribute('data-testid')
    ].filter(Boolean).join(' ');

    const isSecret = e.target.type === 'password' || /pass|secret|token|api[-_]?key|cvv|ssn/i.test(sensitiveHints);
    if (window.__FEATURELENS_ON_ACTION__) {
      window.__FEATURELENS_ON_ACTION__({
        type: 'fill',
        tagName: e.target.tagName,
        testId: e.target.getAttribute('data-testid') || undefined,
        name: e.target.name || undefined,
        isSecret: isSecret,
        value: isSecret ? '[VARIABLE:PASSWORD]' : e.target.value
      });
    }
  }, true);

  window.__FEATURELENS_SET_MODE__ = function(nextMode) {
    mode = String(nextMode || 'inspect');
    const host = document.getElementById('featurelens-overlay-host');
    if (host && host.shadowRoot) {
      const badge = host.shadowRoot.getElementById('fl-mode-badge');
      if (badge) badge.innerText = mode.toUpperCase();
    }
    if (highlightedElement) {
      clearHighlight(highlightedElement);
    }
  };
})();
`;
