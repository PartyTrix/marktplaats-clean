// ==UserScript==
// @name         Marktplaats Clean
// @namespace    https://github.com/PartyTrix/marktplaats-clean
// @version      0.1.0
// @description  Verbergt bedrijven, Topadvertenties, Dagtoppers, banners en geblokkeerde verkopers op Marktplaats.
// @author       PartyTrix
// @homepageURL  https://github.com/PartyTrix/marktplaats-clean
// @updateURL    https://raw.githubusercontent.com/PartyTrix/marktplaats-clean/main/marktplaats-clean.user.js
// @downloadURL  https://raw.githubusercontent.com/PartyTrix/marktplaats-clean/main/marktplaats-clean.user.js
// @match        https://www.marktplaats.nl/*
// @match        https://marktplaats.nl/*
// @run-at       document-start
// @grant        GM.getValue
// @grant        GM.setValue
// @noframes
// ==/UserScript==

/*
 * How it works
 * - Every search result (<li class="hz-Listing">) links to its advert, and the
 *   link holds the item id: /v/.../m2027145110-titel (m = normal advert,
 *   a = Admarkt "Topadvertentie", always a business).
 * - Seller data per item comes from the page's own JSON: __NEXT_DATA__ on page
 *   load, and the /lrp/api/ responses when you filter, sort or page (a small
 *   hook in the page reads them). When neither has the item, the visible HTML
 *   is used (labels, website link, verified tick, seller name).
 * - Some results have no link (the site opens them from a click handler):
 *   those are matched to the data by their title.
 * - A hidden result gets a data-mpc-hide="reason" attribute; a fixed
 *   stylesheet hides it. React leaves attributes it does not manage alone, so
 *   this survives re-renders. The small "hide seller" buttons are only added
 *   after the page has loaded (React has taken over the HTML by then).
 */
(function () {
  'use strict';

  const VERSION = '0.1.0';
  const KEY = 'mpc-settings-v1';
  const REPO = 'https://github.com/PartyTrix/marktplaats-clean';

  const DEFAULTS = {
    hideAdmarkt: true,    // Topadvertenties (Admarkt): always businesses
    hideDagtopper: true,  // paid "Dagtopper" promotion (also bought by private sellers)
    hideBusiness: true,   // website link or business-only features
    hideVerified: true,   // "geverifieerde verkoper" tick: in practice businesses
    hideBanners: true,    // banner + Google ads
    showHidden: false,    // show hidden listings dimmed, with the reason
    keywords: [],         // hide when title/description contains one of these
    blocked: [],          // [{ id: sellerId|null, name }]
  };

  // traits Marktplaats only gives to business accounts (seen on the site, Dec 2026)
  const BUSINESS_TRAITS = new Set([
    'URL', 'SHOPPING_CART', 'CUSTOMER_SUPPORT_BUSINESS_LINE', 'FINANCE_AVAILABLE',
    'CONTACT_SALES_REPRESENTATIVES', 'BRAND_DEALER_INDICATION', 'DEALER_ACCESS',
    'DEALER_HIGHLIGHTS', 'COMPANY_PHOTO_AND_LOGO', 'EXTERNAL_REVIEWS', 'ETALAGE',
    'WARRANTY_LABEL', 'SELLER_PROFILE_URL', 'ADMARKT_CONSOLE', 'UNIQUE_SELLING_POINTS',
    'VERIFIED_SELLER', 'WORKSHOP_SERVICES', 'CALL_TRACKING', 'PROFILE_OPENING_HOURS',
    'PREMIUM_FRANCHISE_CAROUSEL',
  ]);

  // seller names that read as a company: legal form, web address, "Shop | City",
  // or a trade word (a private seller rarely calls themself "... Tweewielers")
  const BUSINESS_NAME = new RegExp([
    '\\b(b\\.?\\s?v\\.?|v\\.?o\\.?f\\.?)(\\b|$)', 'www\\.', '\\.(nl|com|be|eu|shop)\\b', '\\s\\|\\s',
    '\\b(holding|handel|handelsonderneming|groothandel|webshop|shop|store|outlet|importeur|showroom|verhuur|veiling|auctions?)\\b',
    '(fietsen|tweewielers|rijwiel|fietsenhal|fietshuis|meubel|meubelen|autobedrijf|occasions|witgoed|electronics?)', '\\bgarage\\b',
  ].join('|'), 'i');

  // ---------------------------------------------------------------- storage
  const hasGM = typeof GM !== 'undefined' && GM && typeof GM.getValue === 'function';
  async function loadSettings() {
    let raw = null;
    try { raw = hasGM ? await GM.getValue(KEY, null) : localStorage.getItem(KEY); } catch (e) { /* ignore */ }
    if (raw == null) { try { raw = localStorage.getItem(KEY); } catch (e) { /* ignore */ } }
    let s = {};
    try { s = raw ? JSON.parse(raw) : {}; } catch (e) { s = {}; }
    return Object.assign({}, DEFAULTS, s);
  }
  async function saveSettings() {
    const raw = JSON.stringify(S);
    try { if (hasGM) await GM.setValue(KEY, raw); } catch (e) { /* ignore */ }
    try { localStorage.setItem(KEY, raw); } catch (e) { /* ignore */ }
  }

  let S = Object.assign({}, DEFAULTS);

  // ---------------------------------------------------------------- item data
  const data = new Map(); // itemId -> { sellerId, sellerName, priority, web, verified, traits, text }
  const byTitle = new Map(); // normalised title -> itemId (for results without a link)
  const norm = (t) => String(t || '').replace(/\s+/g, ' ').trim().toLowerCase();

  function ingestListing(l) {
    const si = l.sellerInformation || {};
    data.set(l.itemId, {
      sellerId: si.sellerId != null ? String(si.sellerId) : null,
      sellerName: si.sellerName || '',
      priority: l.priorityProduct || 'NONE',
      web: !!si.showWebsiteUrl,
      verified: !!si.isVerified,
      traits: Array.isArray(l.traits) ? l.traits : [],
      text: ((l.title || '') + ' ' + (l.description || '')).toLowerCase(),
    });
    if (l.title) byTitle.set(norm(l.title), l.itemId);
  }

  // walk any JSON and take every object that looks like a listing
  function ingestJson(obj, depth) {
    depth = depth || 0;
    if (!obj || typeof obj !== 'object' || depth > 12) return;
    if (Array.isArray(obj)) { for (const v of obj) ingestJson(v, depth + 1); return; }
    if (typeof obj.itemId === 'string' && /^[a-z]\d+$/.test(obj.itemId) && obj.sellerInformation) {
      ingestListing(obj);
    }
    for (const k in obj) {
      const v = obj[k];
      if (v && typeof v === 'object') ingestJson(v, depth + 1);
    }
  }

  function ingestNextData() {
    const el = document.getElementById('__NEXT_DATA__');
    if (!el || el.dataset.mpcRead) return;
    el.dataset.mpcRead = '1';
    try { ingestJson(JSON.parse(el.textContent)); } catch (e) { /* ignore */ }
  }

  // page-world hook: copy the site's own search responses to us
  function injectHook() {
    const code = '(' + function () {
      if (window.__mpcHooked) return;
      window.__mpcHooked = true;
      var want = function (u) { return /\/lrp\/api\//.test(String(u || '')); };
      var send = function (txt) {
        try { document.dispatchEvent(new CustomEvent('mpc-data', { detail: String(txt) })); } catch (e) { /* ignore */ }
      };
      var of = window.fetch;
      if (of) {
        window.fetch = function (input) {
          var p = of.apply(this, arguments);
          try {
            var u = typeof input === 'string' ? input : (input && input.url);
            if (want(u)) p.then(function (r) { return r.clone().text(); }).then(send, function () {});
          } catch (e) { /* ignore */ }
          return p;
        };
      }
      var oo = XMLHttpRequest.prototype.open;
      XMLHttpRequest.prototype.open = function (m, u) {
        try {
          if (want(u)) this.addEventListener('load', function () {
            try { if (!this.responseType || this.responseType === 'text') send(this.responseText); } catch (e) { /* ignore */ }
          });
        } catch (e) { /* ignore */ }
        return oo.apply(this, arguments);
      };
    } + ')();';
    const s = document.createElement('script');
    s.textContent = code;
    (document.head || document.documentElement).appendChild(s);
    s.remove();
  }
  document.addEventListener('mpc-data', (ev) => {
    try { ingestJson(JSON.parse(ev.detail)); schedule(); } catch (e) { /* not JSON */ }
  });

  // ---------------------------------------------------------------- reading the page
  const ID_RE = /\/([am]\d{5,})(?:[-/?#]|$)/;

  function itemIdOf(li) {
    for (const a of li.querySelectorAll('a[href]')) {
      const m = ID_RE.exec(a.getAttribute('href'));
      if (m) return m[1];
    }
    return null;
  }

  function domInfo(li) {
    const q = (sel) => li.querySelector(sel);
    const name = (q('.hz-Listing-seller-name-new') || q('[class*="seller-name"]') || {}).textContent || '';
    const prio = Array.from(li.querySelectorAll('[class*="Listing-priority"]')).map((e) => e.textContent).join(' ');
    const ext = q('.hz-Listing-seller-external-link');
    const title = (q('[class*="ListingTitle_"]') || q('[class*="Listing-title-new"]') || {}).textContent || '';
    const titleKey = norm(title);
    const desc = (q('[class*="ListingDescription_"]') || q('[class*="Listing-description"]') || {}).textContent || '';
    return {
      sellerName: name.trim(),
      prioText: prio.toLowerCase(),
      web: !!(ext && ext.querySelector('a, [href]')),
      verified: !!q('.hz-Listing-sellerInfo .hz-SvgIconCheckmarkCircle'),
      text: (title + ' ' + desc).toLowerCase(),
      titleKey,
    };
  }

  function isBlocked(sellerId, sellerName) {
    const n = (sellerName || '').trim().toLowerCase();
    return S.blocked.some((b) => (b.id && sellerId && b.id === sellerId) || (!b.id && n && b.name.toLowerCase() === n));
  }

  function reasonsFor(id, d, dom) {
    const r = [];
    const prio = d ? d.priority : 'NONE';
    const isAdmarkt = (id || '')[0] === 'a' || prio === 'TOPADVERTENTIE' || dom.prioText.includes('topadvertentie');
    const isDagtopper = !isAdmarkt && ((prio && prio !== 'NONE') || dom.prioText.includes('dagtopper'));
    const web = d ? d.web : dom.web;
    const traits = d ? d.traits : [];
    const sellerName = (d && d.sellerName) || dom.sellerName;
    const biz = web || traits.some((t) => BUSINESS_TRAITS.has(t)) || BUSINESS_NAME.test(sellerName);
    const verified = d ? d.verified : dom.verified;
    const text = (d && d.text.trim()) ? d.text : dom.text;

    if (S.hideAdmarkt && isAdmarkt) r.push('Topadvertentie');
    if (S.hideDagtopper && isDagtopper) r.push('Dagtopper');
    if (S.hideBusiness && biz) r.push('Bedrijf');
    if (S.hideVerified && verified) r.push('Geverifieerd');
    if (isBlocked(d && d.sellerId, sellerName)) r.push('Geblokkeerd');
    const kw = S.keywords.find((k) => k && text.includes(k.toLowerCase()));
    if (kw) r.push('"' + kw + '"');
    return r;
  }

  // ---------------------------------------------------------------- styles
  const BASE_CSS = `
.hz-Listing { position: relative; }
html:not(.mpc-show-hidden) .hz-Listing[data-mpc-hide] { display: none !important; }
html.mpc-show-hidden .hz-Listing[data-mpc-hide] { opacity: .45; outline: 2px dashed #d33; outline-offset: -2px; }
html.mpc-show-hidden .hz-Listing[data-mpc-hide]::before {
  content: "verborgen: " attr(data-mpc-hide); position: absolute; left: 6px; top: 6px; z-index: 3;
  background: #d33; color: #fff; font: 600 11px/1.4 -apple-system, system-ui, sans-serif;
  padding: 1px 6px; border-radius: 8px;
}
.mpc-block {
  position: absolute; right: 4px; bottom: 44px; z-index: 3;
  font: 600 11px/1 -apple-system, system-ui, sans-serif; color: #555;
  background: rgba(255,255,255,.92); border: 1px solid #ccc; border-radius: 12px;
  padding: 5px 8px; cursor: pointer;
}
.mpc-block:active { background: #eee; }
html.mpc-hide-banners :is(#adsense-container, #adsense-container-top-lazy, [id^="banner-"],
  .hz-Banner, .bannerContainerLoading, [data-testid="banner"]) { display: none !important; }
#mpc-fab {
  position: fixed; left: 12px; bottom: calc(14px + env(safe-area-inset-bottom)); z-index: 2147483000;
  font: 600 14px/1 -apple-system, system-ui, sans-serif; color: #fff; background: #2d3c4d;
  border: 0; border-radius: 20px; padding: 10px 14px; box-shadow: 0 2px 8px rgba(0,0,0,.3);
}
#mpc-panel {
  position: fixed; left: 0; right: 0; bottom: 0; z-index: 2147483001; max-height: 80vh; overflow: auto;
  background: #fff; color: #222; border-radius: 14px 14px 0 0; box-shadow: 0 -4px 20px rgba(0,0,0,.25);
  padding: 16px 16px calc(16px + env(safe-area-inset-bottom));
  font: 15px/1.35 -apple-system, system-ui, sans-serif;
}
#mpc-panel h2 { font-size: 17px; margin: 0 0 10px; display: flex; justify-content: space-between; align-items: center; }
#mpc-panel h3 { font-size: 13px; text-transform: uppercase; color: #777; margin: 16px 0 6px; }
#mpc-panel label.mpc-row { display: flex; justify-content: space-between; align-items: center; padding: 8px 0; border-bottom: 1px solid #eee; gap: 12px; }
#mpc-panel label.mpc-row small { display: block; color: #888; font-size: 12px; }
#mpc-panel input[type=checkbox] { width: 22px; height: 22px; flex: none; }
#mpc-panel textarea { width: 100%; box-sizing: border-box; min-height: 70px; font: 15px -apple-system, system-ui, sans-serif; }
#mpc-panel button { font: 600 14px -apple-system, system-ui, sans-serif; border-radius: 8px; border: 1px solid #ccc; background: #f5f5f5; padding: 6px 10px; color: #222; }
#mpc-panel .mpc-seller { display: flex; justify-content: space-between; align-items: center; padding: 6px 0; border-bottom: 1px solid #eee; }
#mpc-panel .mpc-foot { color: #999; font-size: 12px; margin-top: 14px; }
#mpc-panel .mpc-foot a { color: #999; }
`;

  function addStyle(id, css) {
    let el = document.getElementById(id);
    if (!el) {
      el = document.createElement('style');
      el.id = id;
      (document.head || document.documentElement).appendChild(el);
    }
    if (el.textContent !== css) el.textContent = css;
    return el;
  }

  // ---------------------------------------------------------------- apply
  let hiddenNow = 0;
  let pageLoaded = false;

  function apply() {
    ingestNextData();
    let n = 0;
    for (const li of document.querySelectorAll('.hz-Listing')) {
      const dom = domInfo(li);
      const id = itemIdOf(li) || byTitle.get(dom.titleKey) || null;
      const d = id ? data.get(id) : null;
      const why = reasonsFor(id, d, dom).join(' · ');
      if (why) {
        n++;
        if (li.getAttribute('data-mpc-hide') !== why) li.setAttribute('data-mpc-hide', why);
      } else if (li.hasAttribute('data-mpc-hide')) {
        li.removeAttribute('data-mpc-hide');
      }
      if (pageLoaded) ensureButton(li, id, d, dom);
    }
    hiddenNow = n;
    const root = document.documentElement;
    root.classList.toggle('mpc-hide-banners', !!S.hideBanners);
    root.classList.toggle('mpc-show-hidden', !!S.showHidden);
    updateFab();
  }

  let pending = false;
  function schedule() {
    if (pending) return;
    pending = true;
    setTimeout(() => { pending = false; apply(); }, 60);
  }

  // ---------------------------------------------------------------- block button
  function ensureButton(li, id, d, dom) {
    const name = (d && d.sellerName) || dom.sellerName;
    if (!name) return;
    let b = li.querySelector(':scope > .mpc-block');
    const key = id || dom.titleKey;
    if (b && b.dataset.item === key) return;
    if (b) b.remove();
    b = document.createElement('button');
    b.type = 'button';
    b.className = 'mpc-block';
    b.dataset.item = key;
    b.textContent = '⊘ verkoper';
    b.title = 'Verberg alle advertenties van deze verkoper';
    b.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      const dd = id ? data.get(id) : null;
      const sellerId = dd && dd.sellerId;
      const sellerName = (dd && dd.sellerName) || domInfo(li).sellerName;
      if (!confirm('Alle advertenties van "' + sellerName + '" verbergen?')) return;
      if (!isBlocked(sellerId, sellerName)) S.blocked.push({ id: sellerId || null, name: sellerName });
      saveSettings();
      apply();
      renderPanel();
    }, true);
    li.appendChild(b);
  }

  // ---------------------------------------------------------------- UI
  let fab = null;
  let panel = null;

  function updateFab() {
    if (!document.body) return;
    if (!fab) {
      fab = document.createElement('button');
      fab.id = 'mpc-fab';
      fab.type = 'button';
      fab.addEventListener('click', () => { panel ? closePanel() : openPanel(); });
      document.body.appendChild(fab);
    } else if (!fab.isConnected) {
      document.body.appendChild(fab);
    }
    const t = '🧹 ' + hiddenNow;
    if (fab.textContent !== t) fab.textContent = t;
    fab.title = hiddenNow + ' advertenties verborgen (Marktplaats Clean)';
  }

  function el(tag, props, kids) {
    const e = document.createElement(tag);
    Object.assign(e, props || {});
    for (const k of kids || []) e.append(k);
    return e;
  }

  function toggleRow(key, label, hint) {
    const cb = el('input', { type: 'checkbox', checked: !!S[key] });
    cb.addEventListener('change', () => { S[key] = cb.checked; saveSettings(); apply(); });
    const txt = el('span', {}, [label]);
    if (hint) txt.append(el('small', { textContent: hint }));
    return el('label', { className: 'mpc-row' }, [txt, cb]);
  }

  function openPanel() {
    panel = el('div', { id: 'mpc-panel' });
    document.body.appendChild(panel);
    renderPanel();
  }
  function closePanel() { if (panel) panel.remove(); panel = null; }

  function renderPanel() {
    if (!panel) return;
    panel.textContent = '';
    const close = el('button', { type: 'button', textContent: 'Klaar' });
    close.addEventListener('click', closePanel);
    panel.append(el('h2', {}, [el('span', { textContent: '🧹 Marktplaats Clean' }), close]));
    panel.append(el('div', { textContent: hiddenNow + ' advertenties verborgen op deze pagina.' }));

    panel.append(el('h3', { textContent: 'Verbergen' }));
    panel.append(toggleRow('hideAdmarkt', 'Topadvertenties', 'Betaalde advertenties van bedrijven'));
    panel.append(toggleRow('hideDagtopper', 'Dagtoppers', 'Betaald bovenaan (soms ook particulieren)'));
    panel.append(toggleRow('hideBusiness', 'Bedrijven', 'Website, winkelwagen, financiering, "B.V." in de naam e.d.'));
    panel.append(toggleRow('hideVerified', 'Geverifieerde verkopers', 'Het vinkje: in de praktijk bedrijven'));
    panel.append(toggleRow('hideBanners', 'Banners en Google-advertenties'));
    panel.append(toggleRow('showHidden', 'Toon verborgen advertenties', 'Doorzichtig, met de reden erbij'));

    panel.append(el('h3', { textContent: 'Woorden (één per regel)' }));
    const ta = el('textarea', { value: S.keywords.join('\n'), placeholder: 'bijv.\nfatbike\nop=op' });
    ta.addEventListener('change', () => {
      S.keywords = ta.value.split('\n').map((s) => s.trim()).filter(Boolean);
      saveSettings();
      apply();
    });
    panel.append(ta);

    panel.append(el('h3', { textContent: 'Geblokkeerde verkopers (' + S.blocked.length + ')' }));
    if (!S.blocked.length) panel.append(el('div', { textContent: 'Nog geen. Tik op "⊘ verkoper" bij een advertentie.', style: 'color:#888' }));
    S.blocked.forEach((b, i) => {
      const un = el('button', { type: 'button', textContent: 'Toon weer' });
      un.addEventListener('click', () => { S.blocked.splice(i, 1); saveSettings(); apply(); renderPanel(); });
      panel.append(el('div', { className: 'mpc-seller' }, [el('span', { textContent: b.name }), un]));
    });

    const foot = el('div', { className: 'mpc-foot' }, ['v' + VERSION + ' · ', el('a', { href: REPO, textContent: 'over / updates', target: '_blank' })]);
    panel.append(foot);
  }

  // ---------------------------------------------------------------- start
  function start() {
    injectHook();
    addStyle('mpc-base', BASE_CSS);

    loadSettings().then((s) => {
      S = s;
      apply();
      new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
    });

    const onLoad = () => {
      // React has hydrated by now (give it a moment): from here on the buttons
      // can be added inside the listings without upsetting it
      setTimeout(() => { pageLoaded = true; apply(); }, 800);
    };
    if (document.readyState === 'complete') onLoad();
    else window.addEventListener('load', onLoad);
  }

  // at document-start the <html> element may not exist yet
  if (document.documentElement) start();
  else {
    new MutationObserver((m, o) => {
      if (document.documentElement) { o.disconnect(); start(); }
    }).observe(document, { childList: true });
  }
})();
