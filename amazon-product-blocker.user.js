// ==UserScript==
// @name        Amazon Product Blocker
// @version     1.4.0
// @namespace   duanemay/amazon-product-blocker
// @description Mark unwanted Amazon products so a big X covers them everywhere they reappear, until you restore them. Organize rejections into categories (e.g. "desk") from a side panel.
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

  const STORAGE_KEY = 'apb_categories_v1';
  const LAST_CATEGORY_KEY = 'apb_last_category_v1';
  // Shape: { [categoryName]: { createdAt: number, items: { [asin]: { title, image, note, addedAt } } } }

  // ---------- storage ----------

  function loadData() {
    try {
      const raw = GM_getValue(STORAGE_KEY, null);
      return raw ? JSON.parse(raw) : {};
    } catch (e) {
      console.error('[Amazon Product Blocker] failed to parse storage, resetting', e);
      return {};
    }
  }

  function saveData(data) {
    GM_setValue(STORAGE_KEY, JSON.stringify(data));
  }

  function loadLastCategory() {
    return GM_getValue(LAST_CATEGORY_KEY, '');
  }

  function saveLastCategory(name) {
    GM_setValue(LAST_CATEGORY_KEY, name);
  }

  let data = loadData();

  function rebuildIndex() {
    const index = new Map(); // asin -> { category, title, image, note, addedAt }
    for (const [category, cat] of Object.entries(data)) {
      for (const [asin, item] of Object.entries(cat.items || {})) {
        index.set(asin, { category, ...item });
      }
    }
    return index;
  }

  let rejectedIndex = rebuildIndex();

  function persist() {
    saveData(data);
    rejectedIndex = rebuildIndex();
  }

  function addCategory(name) {
    name = name.trim();
    if (!name) return null;
    const key = name.toLowerCase();
    if (!data[key]) {
      data[key] = { createdAt: Date.now(), items: {} };
      persist();
    }
    return key;
  }

  function rejectItem(category, asin, title, image, note) {
    category = category.trim().toLowerCase();
    if (!category || !asin) return;
    if (!data[category]) data[category] = { createdAt: Date.now(), items: {} };
    data[category].items[asin] = { title, image, note: note || '', addedAt: Date.now() };
    persist();
  }

  function unrejectItem(category, asin) {
    if (data[category] && data[category].items[asin]) {
      delete data[category].items[asin];
      persist();
    }
  }

  function deleteCategory(category) {
    if (data[category]) {
      delete data[category];
      persist();
    }
  }

  // Restores every rejected ASIN that appears anywhere on the current page —
  // covers the main product plus every color/size swatch variant, so testing
  // across a product's options doesn't leave a pile of one-off rejections behind.
  function clearRejectionsForCurrentPage() {
    const asinsOnPage = new Set();
    document.querySelectorAll('[data-asin]:not([data-asin=""])').forEach((el) => {
      asinsOnPage.add(el.getAttribute('data-asin'));
    });
    let changed = false;
    for (const cat of Object.values(data)) {
      for (const asin of asinsOnPage) {
        if (cat.items && cat.items[asin]) {
          delete cat.items[asin];
          changed = true;
        }
      }
    }
    if (changed) persist();
    return changed;
  }

  // ---------- styles ----------

  GM_addStyle(`
    .apb-overlay {
      position: absolute;
      inset: 0;
      background: rgba(20, 20, 20, 0.72);
      z-index: 999;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      color: #fff;
      text-align: center;
      cursor: default;
      border-radius: 6px;
    }
    .apb-overlay .apb-x {
      font-size: 64px;
      line-height: 1;
      color: #ff4d4d;
      font-weight: bold;
      text-shadow: 0 0 6px rgba(0,0,0,0.8);
      pointer-events: none;
    }
    .apb-overlay .apb-label {
      margin-top: 8px;
      font-size: 12px;
      max-width: 85%;
      color: #eee;
      pointer-events: none;
    }
    .apb-overlay .apb-undo {
      margin-top: 10px;
      pointer-events: auto;
      background: #fff;
      color: #111;
      border: none;
      border-radius: 4px;
      padding: 4px 10px;
      font-size: 12px;
      cursor: pointer;
    }
    .apb-overlay .apb-undo:hover { background: #ddd; }

    .apb-reject-btn {
      position: absolute;
      top: 4px;
      right: 4px;
      z-index: 998;
      background: rgba(255,255,255,0.92);
      border: 1px solid #ccc;
      border-radius: 50%;
      width: 26px;
      height: 26px;
      font-size: 14px;
      line-height: 1;
      color: #b30000;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .apb-reject-btn:hover { background: #fff; border-color: #b30000; }

    .apb-toggle {
      position: fixed;
      top: 140px;
      right: 0;
      z-index: 100000;
      background: #232f3e;
      color: #fff;
      border: none;
      border-radius: 6px 0 0 6px;
      padding: 10px 8px;
      font-size: 13px;
      cursor: pointer;
      writing-mode: vertical-rl;
      text-orientation: mixed;
      box-shadow: -2px 0 6px rgba(0,0,0,0.3);
    }
    .apb-panel {
      position: fixed;
      top: 0;
      right: -340px;
      width: 340px;
      height: 100%;
      background: #fff;
      z-index: 100001;
      box-shadow: -3px 0 12px rgba(0,0,0,0.3);
      transition: right 0.2s ease;
      display: flex;
      flex-direction: column;
      font-family: Arial, sans-serif;
      font-size: 13px;
      color: #111;
    }
    .apb-panel.apb-open { right: 0; }
    .apb-panel-header {
      background: #232f3e;
      color: #fff;
      padding: 12px 14px;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .apb-panel-header h2 { font-size: 15px; margin: 0; }
    .apb-panel-close {
      background: none;
      border: none;
      color: #fff;
      font-size: 18px;
      cursor: pointer;
    }
    .apb-panel-body {
      flex: 1;
      overflow-y: auto;
      padding: 12px 14px;
    }
    .apb-add-row {
      display: flex;
      gap: 6px;
      margin-bottom: 14px;
    }
    .apb-add-row input {
      flex: 1;
      padding: 6px 8px;
      border: 1px solid #ccc;
      border-radius: 4px;
    }
    .apb-add-row button {
      background: #febd69;
      border: 1px solid #a88734;
      border-radius: 4px;
      padding: 6px 10px;
      cursor: pointer;
      font-weight: bold;
    }
    .apb-add-row button:hover { background: #f3a847; }
    .apb-clear-page-btn {
      display: block;
      width: 100%;
      background: #eee;
      border: 1px solid #ccc;
      border-radius: 4px;
      padding: 6px 8px;
      margin-bottom: 14px;
      cursor: pointer;
      font-size: 12px;
    }
    .apb-clear-page-btn:hover { background: #ddd; }
    .apb-category {
      border: 1px solid #e0e0e0;
      border-radius: 6px;
      margin-bottom: 10px;
      overflow: hidden;
    }
    .apb-category-head {
      background: #f2f2f2;
      padding: 8px 10px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      cursor: pointer;
    }
    .apb-category-head strong { text-transform: capitalize; }
    .apb-category-head .apb-count { color: #666; font-weight: normal; font-size: 12px; margin-left: 4px; }
    .apb-category-actions button {
      background: none;
      border: none;
      cursor: pointer;
      font-size: 13px;
      margin-left: 6px;
      color: #b30000;
    }
    .apb-category-items { padding: 6px 10px; display: none; }
    .apb-category.apb-expanded .apb-category-items { display: block; }
    .apb-item-row {
      display: flex;
      gap: 8px;
      align-items: center;
      padding: 6px 0;
      border-bottom: 1px solid #f0f0f0;
    }
    .apb-item-row:last-child { border-bottom: none; }
    .apb-item-row img {
      width: 34px;
      height: 34px;
      object-fit: contain;
      flex-shrink: 0;
    }
    .apb-item-row .apb-item-title {
      flex: 1;
      font-size: 12px;
      line-height: 1.3;
      max-height: 2.6em;
      overflow: hidden;
    }
    .apb-item-row button {
      background: #eee;
      border: 1px solid #ccc;
      border-radius: 4px;
      padding: 3px 6px;
      font-size: 11px;
      cursor: pointer;
      flex-shrink: 0;
    }
    .apb-item-row button:hover { background: #ddd; }
    .apb-empty {
      color: #888;
      font-style: italic;
      padding: 8px 0;
    }

    .apb-modal-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(0,0,0,0.4);
      z-index: 100002;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .apb-modal {
      background: #fff;
      border-radius: 8px;
      padding: 18px;
      width: 320px;
      font-family: Arial, sans-serif;
      font-size: 13px;
    }
    .apb-modal h3 { margin: 0 0 10px; font-size: 15px; }
    .apb-modal label { display: block; margin: 10px 0 4px; font-weight: bold; }
    .apb-modal input, .apb-modal select, .apb-modal textarea {
      width: 100%;
      padding: 6px 8px;
      border: 1px solid #ccc;
      border-radius: 4px;
      box-sizing: border-box;
      font-size: 13px;
    }
    .apb-modal textarea { resize: vertical; min-height: 40px; }
    .apb-modal-actions {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
      margin-top: 14px;
    }
    .apb-modal-actions button {
      padding: 6px 12px;
      border-radius: 4px;
      cursor: pointer;
      border: 1px solid #ccc;
    }
    .apb-modal-actions .apb-confirm {
      background: #febd69;
      border-color: #a88734;
      font-weight: bold;
    }
  `);

  // ---------- product card scanning ----------

  // Selectors covering standard search result cards and grid/carousel cards that expose data-asin.
  const CARD_SELECTOR = '[data-asin]:not([data-asin=""])';

  // Color/size swatches on a product detail page each carry their own
  // data-asin (one per variant) but are selector controls for the product
  // you're already viewing, not separate product cards — they shouldn't get
  // a reject button or an X overlay, which would bury the swatch's label.
  function isVariationSwatch(el) {
    return !!(el.closest('[id^="variation_"]') || el.closest('#twister_feature_div'));
  }

  // Scoped to `root` so incremental updates (new nodes a mutation just added)
  // only query that small subtree instead of re-walking the entire page.
  function getCardsOnPage(root) {
    const cards = [];
    const descendants = root.querySelectorAll(CARD_SELECTOR);
    const candidates = root.matches && root.matches(CARD_SELECTOR) ? [root, ...descendants] : descendants;
    candidates.forEach((el) => {
      if (el.dataset.apbScanned === '1') return;
      el.dataset.apbScanned = '1';
      if (isVariationSwatch(el)) return;
      cards.push(el);
    });
    return cards;
  }

  // The canonical ASIN of the product detail page itself (if we're on one),
  // independent of which small widget's data-asin attribute we happened to match.
  function getPageAsin() {
    const hidden = document.querySelector('input#ASIN');
    if (hidden && hidden.value) return hidden.value;
    const match = window.location.pathname.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})/);
    return match ? match[1] : null;
  }

  function extractTitle(card, asin) {
    if (asin && asin === getPageAsin()) {
      const pdpTitle = document.querySelector('#productTitle');
      if (pdpTitle) return pdpTitle.textContent.trim();
    }
    const titleEl = card.querySelector('h2 span, h2 a span, .s-title-instructions-style span, img[alt]');
    if (titleEl) {
      if (titleEl.tagName === 'IMG') return titleEl.getAttribute('alt') || '';
      return titleEl.textContent.trim();
    }
    return '';
  }

  function extractImage(card, asin) {
    if (asin && asin === getPageAsin()) {
      const pdpImg = document.querySelector('#landingImage');
      if (pdpImg) return pdpImg.src;
    }
    const img = card.querySelector('img.s-image, img');
    return img ? img.src : '';
  }

  // On a product detail page, several small widgets (the ratings popover, the
  // hidden ASIN field, etc.) carry the same data-asin as the page's own
  // product — whichever one CARD_SELECTOR happens to match, redirect the
  // button/overlay to the main image so it never lands somewhere arbitrary
  // like next to the review count. Carousel items for OTHER products (whose
  // asin differs from the page's own) are left anchored to their own card.
  function getRejectAnchor(card, asin) {
    if (asin && asin === getPageAsin()) {
      const imgWrapper = document.querySelector('#imgTagWrapperId')
        || document.querySelector('#imageBlock')
        || (document.querySelector('#landingImage') && document.querySelector('#landingImage').parentElement);
      if (imgWrapper) return imgWrapper;
    }
    return card;
  }

  function ensureOverlayStyleTarget(card) {
    const style = window.getComputedStyle(card);
    if (style.position === 'static') {
      card.style.position = 'relative';
    }
  }

  function applyRejectionOverlay(card, asin, entry) {
    const anchor = getRejectAnchor(card, asin);
    if (anchor.querySelector('.apb-overlay')) return;
    ensureOverlayStyleTarget(anchor);
    const overlay = document.createElement('div');
    overlay.className = 'apb-overlay';
    overlay.innerHTML = `
      <div class="apb-x">&#10005;</div>
      <div class="apb-label">Rejected — ${escapeHtml(entry.category)}${entry.note ? ': ' + escapeHtml(entry.note) : ''}</div>
      <button type="button" class="apb-undo">Undo</button>
    `;
    overlay.querySelector('.apb-undo').addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      unrejectItem(entry.category, asin);
      overlay.remove();
      addRejectButton(card, asin);
    });
    overlay.addEventListener('click', (e) => e.stopPropagation());
    anchor.appendChild(overlay);
    const existingBtn = anchor.querySelector('.apb-reject-btn');
    if (existingBtn) existingBtn.remove();
  }

  function addRejectButton(card, asin) {
    const anchor = getRejectAnchor(card, asin);
    if (anchor.querySelector('.apb-reject-btn')) return;
    ensureOverlayStyleTarget(anchor);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'apb-reject-btn';
    btn.title = 'Mark as not wanted';
    btn.textContent = '✕';
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openRejectModal(card, asin);
    });
    anchor.appendChild(btn);
  }

  function scanCards(root) {
    getCardsOnPage(root || document).forEach((card) => {
      const asin = card.getAttribute('data-asin');
      if (rejectedIndex.has(asin)) {
        applyRejectionOverlay(card, asin, rejectedIndex.get(asin));
      } else {
        addRejectButton(card, asin);
      }
    });
  }

  function rescanRejectedOnly() {
    document.querySelectorAll(CARD_SELECTOR).forEach((card) => {
      if (isVariationSwatch(card)) return;
      const asin = card.getAttribute('data-asin');
      if (!asin) return;
      if (rejectedIndex.has(asin)) {
        applyRejectionOverlay(card, asin, rejectedIndex.get(asin));
      } else {
        const overlay = card.querySelector('.apb-overlay');
        if (overlay) overlay.remove();
        addRejectButton(card, asin);
      }
    });
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str || '';
    return div.innerHTML;
  }

  // ---------- reject modal ----------

  function currentSearchTerm() {
    const params = new URLSearchParams(window.location.search);
    return params.get('k') || '';
  }

  function openRejectModal(card, asin) {
    const title = extractTitle(card, asin);
    const image = extractImage(card, asin);
    const suggested = currentSearchTerm();
    const categories = Object.keys(data);

    const backdrop = document.createElement('div');
    backdrop.className = 'apb-modal-backdrop';
    backdrop.innerHTML = `
      <div class="apb-modal">
        <h3>Mark as not wanted</h3>
        <div style="font-size:12px;color:#555;max-height:3em;overflow:hidden;">${escapeHtml(title) || '(untitled product)'}</div>
        <label for="apb-cat-select">Category</label>
        <select id="apb-cat-select">
          ${categories.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('')}
          <option value="__new__">+ New category...</option>
        </select>
        <input id="apb-cat-new" type="text" placeholder="e.g. desk" value="${escapeHtml(suggested)}" style="margin-top:6px; display:${categories.length ? 'none' : 'block'};" />
        <label for="apb-note">Reason (optional)</label>
        <textarea id="apb-note" placeholder="e.g. seam in the middle"></textarea>
        <div class="apb-modal-actions">
          <button type="button" class="apb-cancel">Cancel</button>
          <button type="button" class="apb-confirm">Reject</button>
        </div>
      </div>
    `;
    document.body.appendChild(backdrop);

    const select = backdrop.querySelector('#apb-cat-select');
    const newInput = backdrop.querySelector('#apb-cat-new');
    if (categories.length === 0) {
      select.style.display = 'none';
    }
    select.addEventListener('change', () => {
      newInput.style.display = select.value === '__new__' ? 'block' : 'none';
    });
    // Default to the last category you rejected something into (most likely to
    // apply again if you're rejecting several results in a row); fall back to
    // matching the current search term, then to prompting for a new category.
    const lastCategory = loadLastCategory();
    if (categories.length && lastCategory && categories.includes(lastCategory)) {
      select.value = lastCategory;
    } else if (categories.length && suggested && categories.includes(suggested.toLowerCase())) {
      select.value = suggested.toLowerCase();
    } else if (categories.length) {
      select.value = '__new__';
      newInput.style.display = 'block';
    }

    function close() {
      backdrop.remove();
    }

    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) close();
    });
    backdrop.querySelector('.apb-cancel').addEventListener('click', close);
    backdrop.querySelector('.apb-confirm').addEventListener('click', () => {
      let category;
      if (categories.length === 0 || select.value === '__new__') {
        category = newInput.value.trim();
      } else {
        category = select.value;
      }
      if (!category) {
        newInput.style.display = 'block';
        newInput.focus();
        return;
      }
      const note = backdrop.querySelector('#apb-note').value.trim();
      addCategory(category);
      rejectItem(category, asin, title, image, note);
      saveLastCategory(category.toLowerCase());
      applyRejectionOverlay(card, asin, { category: category.toLowerCase(), note });
      close();
      renderPanel();
    });

    newInput.focus();
  }

  // ---------- side panel ----------

  let panelEl, toggleEl;

  function buildPanelShell() {
    toggleEl = document.createElement('button');
    toggleEl.type = 'button';
    toggleEl.className = 'apb-toggle';
    toggleEl.textContent = 'Rejected Products';
    toggleEl.addEventListener('click', () => {
      panelEl.classList.toggle('apb-open');
      if (panelEl.classList.contains('apb-open')) renderPanel();
    });
    document.body.appendChild(toggleEl);

    panelEl = document.createElement('div');
    panelEl.className = 'apb-panel';
    panelEl.innerHTML = `
      <div class="apb-panel-header">
        <h2>Rejected Products</h2>
        <button type="button" class="apb-panel-close">&times;</button>
      </div>
      <div class="apb-panel-body">
        <div class="apb-add-row">
          <input type="text" id="apb-new-cat-input" placeholder="Add category, e.g. desk" />
          <button type="button" id="apb-add-cat-btn">Add</button>
        </div>
        <button type="button" id="apb-clear-page-btn" class="apb-clear-page-btn">Clear rejections on this page</button>
        <div id="apb-category-list"></div>
      </div>
    `;
    document.body.appendChild(panelEl);

    panelEl.querySelector('.apb-panel-close').addEventListener('click', () => {
      panelEl.classList.remove('apb-open');
    });
    panelEl.querySelector('#apb-clear-page-btn').addEventListener('click', () => {
      if (confirm('Restore every rejected product/variant that appears on this page (all colors/sizes included)?')) {
        const changed = clearRejectionsForCurrentPage();
        renderPanel();
        rescanRejectedOnly();
        if (!changed) alert('Nothing on this page was rejected.');
      }
    });
    panelEl.querySelector('#apb-add-cat-btn').addEventListener('click', () => {
      const input = panelEl.querySelector('#apb-new-cat-input');
      if (addCategory(input.value)) {
        input.value = '';
        renderPanel();
      }
    });
    panelEl.querySelector('#apb-new-cat-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        panelEl.querySelector('#apb-add-cat-btn').click();
      }
    });
  }

  function renderPanel() {
    const list = panelEl.querySelector('#apb-category-list');
    const categories = Object.entries(data).sort((a, b) => b[1].createdAt - a[1].createdAt);
    if (categories.length === 0) {
      list.innerHTML = '<div class="apb-empty">No categories yet. Add one above, or use the ✕ button on any product.</div>';
      return;
    }
    list.innerHTML = categories.map(([name, cat]) => {
      const items = Object.entries(cat.items || {});
      return `
        <div class="apb-category" data-category="${escapeHtml(name)}">
          <div class="apb-category-head">
            <div><strong>${escapeHtml(name)}</strong><span class="apb-count">(${items.length})</span></div>
            <div class="apb-category-actions">
              <button type="button" class="apb-delete-cat" title="Delete category and all its rejections">Delete</button>
            </div>
          </div>
          <div class="apb-category-items">
            ${items.length === 0
              ? '<div class="apb-empty">No products rejected yet.</div>'
              : items.map(([asin, item]) => `
                <div class="apb-item-row" data-asin="${escapeHtml(asin)}">
                  ${item.image ? `<img src="${escapeHtml(item.image)}" alt="" />` : ''}
                  <div class="apb-item-title" title="${escapeHtml(item.title)}">${escapeHtml(item.title) || asin}${item.note ? '<br><em>' + escapeHtml(item.note) + '</em>' : ''}</div>
                  <button type="button" class="apb-remove-item">Restore</button>
                </div>
              `).join('')}
          </div>
        </div>
      `;
    }).join('');

    list.querySelectorAll('.apb-category-head').forEach((head) => {
      head.addEventListener('click', () => {
        head.closest('.apb-category').classList.toggle('apb-expanded');
      });
    });
    list.querySelectorAll('.apb-delete-cat').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const catEl = btn.closest('.apb-category');
        const name = catEl.getAttribute('data-category');
        if (confirm(`Delete category "${name}" and restore all its rejected products?`)) {
          deleteCategory(name);
          renderPanel();
          rescanRejectedOnly();
        }
      });
    });
    list.querySelectorAll('.apb-remove-item').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const row = btn.closest('.apb-item-row');
        const catEl = btn.closest('.apb-category');
        const category = catEl.getAttribute('data-category');
        const asin = row.getAttribute('data-asin');
        unrejectItem(category, asin);
        renderPanel();
        rescanRejectedOnly();
      });
    });
  }

  // ---------- observe DOM for dynamically loaded cards ----------

  // The button/overlay/modal/panel elements this script itself adds and removes
  // are DOM mutations too — without this filter, every reject click would
  // trigger a rescan of nodes we just created ourselves.
  const APB_OWN_UI_SELECTOR = '.apb-overlay, .apb-reject-btn, .apb-modal-backdrop, .apb-panel, .apb-toggle';

  function isOwnUiNode(node) {
    return !!(node.matches && (node.matches(APB_OWN_UI_SELECTOR) || node.closest(APB_OWN_UI_SELECTOR)));
  }

  // Scans only the nodes each mutation actually added, instead of re-querying
  // the whole document on every DOM change — Amazon's pages mutate constantly
  // (ads, lazy-loaded widgets, our own UI), and a full-page querySelectorAll
  // on each one was the main source of lag.
  function startObserver() {
    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        mutation.addedNodes.forEach((node) => {
          if (node.nodeType !== Node.ELEMENT_NODE) return;
          if (isOwnUiNode(node)) return;
          scanCards(node);
        });
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  // ---------- init ----------

  function init() {
    buildPanelShell();
    scanCards();
    startObserver();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
