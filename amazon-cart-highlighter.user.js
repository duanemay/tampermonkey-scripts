// ==UserScript==
// @name        Amazon Cart Highlighter
// @version     1.0.0
// @namespace   duanemay/amazon-cart-highlighter
// @description Outlines products in yellow on search/browse pages when they're already sitting in your Amazon cart.
// @author      Duane May
// @include     http://www.amazon.*/*
// @include     https://www.amazon.*/*
// @include     http://smile.amazon.*/*
// @include     https://smile.amazon.*/*
// @icon        https://www.google.com/s2/favicons?sz=64&domain=amazon.com
// @grant       GM_getValue
// @grant       GM_setValue
// @grant       GM_addStyle
// @run-at      document-idle
// ==/UserScript==

(function () {
  'use strict';

  // Independent of amazon-product-blocker.user.js on purpose — Tampermonkey's
  // own per-script enable/disable toggle lets you run either, both, or neither.

  const CACHE_KEY = 'ach_cart_asins_v1';
  const CACHE_TTL_MS = 3 * 60 * 1000;
  const CARD_SELECTOR = '[data-asin]:not([data-asin=""])';

  function isVariationSwatch(el) {
    return !!(el.closest('[id^="variation_"]') || el.closest('#twister_feature_div'));
  }

  function getPageAsin() {
    const hidden = document.querySelector('input#ASIN');
    if (hidden && hidden.value) return hidden.value;
    const match = window.location.pathname.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})/);
    return match ? match[1] : null;
  }

  // Same reasoning as the reject script: a product detail page's own
  // ratings-popover (or other small widget) can carry the page's own ASIN.
  // Redirect those to the main image so the outline lands on the picture,
  // not on a stray strip of text.
  function getHighlightAnchor(card, asin) {
    if (asin && asin === getPageAsin()) {
      const imgWrapper = document.querySelector('#imgTagWrapperId')
        || document.querySelector('#imageBlock')
        || (document.querySelector('#landingImage') && document.querySelector('#landingImage').parentElement);
      if (imgWrapper) return imgWrapper;
    }
    return card;
  }

  GM_addStyle(`
    .ach-in-cart {
      outline: 3px solid #FFC220;
      outline-offset: -2px;
      border-radius: 6px;
    }
    .ach-badge {
      position: absolute;
      top: 4px;
      left: 4px;
      z-index: 900;
      background: #FFC220;
      color: #111;
      font-size: 11px;
      font-weight: bold;
      padding: 2px 6px;
      border-radius: 4px;
      pointer-events: none;
    }
  `);

  function loadCache() {
    try {
      const raw = GM_getValue(CACHE_KEY, null);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function saveCache(asins) {
    GM_setValue(CACHE_KEY, JSON.stringify({ asins, fetchedAt: Date.now() }));
  }

  let cartAsins = new Set();
  let fetchInFlight = false;

  function primeFromCache() {
    const cached = loadCache();
    if (cached && Array.isArray(cached.asins)) {
      cartAsins = new Set(cached.asins);
    }
    return cached;
  }

  // Parses the cart page's own data-asin markup rather than calling any
  // private Amazon API. If Amazon changes the cart page's markup, this is
  // the one place that needs updating.
  async function fetchCartAsins() {
    const url = window.location.origin + '/gp/cart/view.html';
    const res = await fetch(url, { credentials: 'same-origin' });
    const html = await res.text();
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const asins = new Set();
    doc.querySelectorAll(CARD_SELECTOR).forEach((el) => {
      const asin = el.getAttribute('data-asin');
      if (asin) asins.add(asin);
    });
    return asins;
  }

  async function refreshCart() {
    if (fetchInFlight) return;
    fetchInFlight = true;
    try {
      cartAsins = await fetchCartAsins();
      saveCache(Array.from(cartAsins));
      applyHighlights(document);
    } catch (e) {
      console.error('[Amazon Cart Highlighter] failed to refresh cart contents', e);
    } finally {
      fetchInFlight = false;
    }
  }

  function ensureRelative(el) {
    if (window.getComputedStyle(el).position === 'static') {
      el.style.position = 'relative';
    }
  }

  function applyHighlights(root) {
    const descendants = root.querySelectorAll(CARD_SELECTOR);
    const candidates = root.matches && root.matches(CARD_SELECTOR) ? [root, ...descendants] : descendants;
    candidates.forEach((card) => {
      if (isVariationSwatch(card)) return;
      const asin = card.getAttribute('data-asin');
      if (!asin) return;
      const anchor = getHighlightAnchor(card, asin);
      if (cartAsins.has(asin)) {
        ensureRelative(anchor);
        anchor.classList.add('ach-in-cart');
        if (!anchor.querySelector('.ach-badge')) {
          const badge = document.createElement('div');
          badge.className = 'ach-badge';
          badge.textContent = 'In Cart';
          anchor.appendChild(badge);
        }
      } else {
        anchor.classList.remove('ach-in-cart');
        const badge = anchor.querySelector('.ach-badge');
        if (badge) badge.remove();
      }
    });
  }

  const ACH_OWN_UI_SELECTOR = '.ach-badge';

  function isOwnUiNode(node) {
    return !!(node.matches && (node.matches(ACH_OWN_UI_SELECTOR) || node.closest(ACH_OWN_UI_SELECTOR)));
  }

  // Scoped to whatever a mutation actually added, same reasoning as the
  // reject script: a full-page requery on every DOM change is the thing
  // that makes pages feel sluggish.
  function startObserver() {
    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        mutation.addedNodes.forEach((node) => {
          if (node.nodeType !== Node.ELEMENT_NODE) return;
          if (isOwnUiNode(node)) return;
          applyHighlights(node);
        });
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  function init() {
    if (/\/gp\/cart\//.test(window.location.pathname)) return; // nothing to flag on the cart page itself
    const cached = primeFromCache();
    applyHighlights(document);
    const isStale = !cached || Date.now() - cached.fetchedAt > CACHE_TTL_MS;
    if (isStale) refreshCart();
    startObserver();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
