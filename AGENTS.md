# AGENTS.md: marktplaats-clean

One userscript, `marktplaats-clean.user.js`, that hides businesses, Topadvertenties, Dagtoppers, banners and blocked sellers on marktplaats.nl. It is used mainly on the iPhone through the Userscripts Safari extension, and on desktop through Tampermonkey or Violentmonkey. Plain JavaScript, no build step, no dependencies.

- Users install from the raw file on `main`, and `@updateURL` points there. **Bump `@version` (and `VERSION`) on every change**, or installed copies won't update.
- UI text is Dutch. Code and comments are English.
- Hide via the `data-mpc-hide` attribute plus the fixed CSS. Don't restructure React's DOM. Only `.mpc-block` buttons are added, and only after `load`.
- Keep it working in all three managers: `@grant GM.getValue/GM.setValue` with a localStorage fallback, `@run-at document-start`, and no `GM_xmlhttpRequest`.
- Test with `node test/smoke.js <search-url> [shot.png]`. It needs network access to www.marktplaats.nl, www.hzcdn.io (site JS), images.marktplaats.com, admarkt-cdn.marktplaats.com and consent.marktplaats.nl. Ad and tracking hosts may stay blocked.
- Business signals seen in the listing JSON (Dec 2026): itemId prefix `a` (Admarkt), `priorityProduct` (`DAGTOPPER`), `sellerInformation.showWebsiteUrl` / `isVerified`, and `traits` (see `BUSINESS_TRAITS`). `PACKAGE_*` traits are paid packages that private sellers buy too, so they are not a business signal.
