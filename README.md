# marktplaats-clean

A userscript that cleans up search results on **marktplaats.nl**, on the iPhone (Safari) as well as on a laptop. It hides:

- **Topadvertenties** (Admarkt ads, always businesses)
- **Dagtoppers** (paid "on top" listings, sometimes bought by private sellers too)
- **Businesses**: a website link, shop features (shopping cart, finance, business phone line, reviews), or a company-like name ("B.V.", "| Utrecht", "www.", "Tweewielers", "Meubel", ...)
- **Verified sellers** (the blue tick: in practice businesses)
- **Banners and Google ads**
- **Sellers you block** yourself (the "⊘ verkoper" button on every listing)
- **Words** you choose (title or description)

Every filter can be switched off. A 🧹 button at the bottom left shows how many listings were hidden. Tap it for the settings, and to show the hidden listings dimmed with the reason.

Settings and blocked sellers are stored on your own device only. Nothing is sent anywhere.

> The Marktplaats **app** cannot be filtered. Use marktplaats.nl in **Safari**.

## Install link

```
https://raw.githubusercontent.com/PartyTrix/marktplaats-clean/main/marktplaats-clean.user.js
```

## iPhone / iPad (Safari)

1. Install **Userscripts** (by Justin Wasack, free, open source) from the App Store.
2. Open the Userscripts app once. It asks for a folder to keep scripts in: pick any folder, for example "On My iPhone > Userscripts".
3. Go to **Settings > Apps > Safari > Extensions > Userscripts** (older iOS: Settings > Safari > Extensions). Turn it on and set **marktplaats.nl** (or All Websites) to **Allow**.
4. Open the install link above in **Safari**. Tap the extensions button in the address bar (the puzzle piece, or "aA" on older iOS), then **Userscripts**, then **Install**.
5. Open marktplaats.nl in Safari and search. The 🧹 button appears at the bottom left.

**Updates:** the script carries its own update address. Open the Userscripts menu (step 4) on any page and use its update check, or simply open the install link again.

**Home Screen:** a Safari bookmark or favourite works. If you add marktplaats.nl to the Home Screen, switch **off** "Open as Web App", because extensions do not run in web apps.

## Laptop

- **Chrome / Edge / Firefox:** install [Tampermonkey](https://www.tampermonkey.net/) or [Violentmonkey](https://violentmonkey.github.io/), then open the install link and confirm.
- **Safari on Mac:** the same Userscripts app as above (Mac App Store).

## Tips

- On many searches the first page is nearly all Dagtoppers and Topadvertenties, so with the defaults it can look empty. Sort by **Datum (nieuw-oud)** or go to the next page.
- A shop slipped through? Tap **⊘ verkoper** on one of its listings. Hid something you wanted? Tap 🧹, switch on "Toon verborgen advertenties" to see why it was hidden, and switch that filter off or unblock the seller.

## Installeren op je iPhone (kort, Nederlands)

1. Installeer **Userscripts** uit de App Store en open de app één keer (kies een map, bijv. "Op mijn iPhone").
2. **Instellingen > Apps > Safari > Extensies > Userscripts**: aanzetten en marktplaats.nl op **Sta toe** zetten.
3. Open deze link in **Safari**: `https://raw.githubusercontent.com/PartyTrix/marktplaats-clean/main/marktplaats-clean.user.js`. Tik op het extensie-icoon in de adresbalk, kies **Userscripts** en tik op **Install**.
4. Zoek op marktplaats.nl in Safari (niet in de app). Linksonder staat de 🧹-knop met de instellingen.

## How it works (for developers)

- Every result is a `<li class="hz-Listing">`. Its link holds the item id (`/v/.../m2027145110-...`; ids starting with `a` are Admarkt). Results without a link are matched to the page data by their title.
- Seller data comes from the page's own JSON: `__NEXT_DATA__` on page load, and the site's `/lrp/api/` responses when you filter, sort or page (a small hook in the page passes them on). When an item is in neither, the visible HTML is used: labels, website link, tick and seller name.
- A hidden result gets `data-mpc-hide="reason"`, and a fixed stylesheet hides it. React leaves attributes it does not manage alone. The block buttons are only added after the page has loaded, so React's hydration is not disturbed.
- `test/smoke.js` opens a live search as an iPhone with the script injected and lists what was hidden and why:

  ```
  node test/smoke.js "https://www.marktplaats.nl/q/fiets/p/40/" shot.png
  ```

  It needs Node and Playwright (Chromium).

Marktplaats changes its site now and then. If filtering stops working, the selectors in `domInfo()` and the trait list `BUSINESS_TRAITS` are the first places to look. Bump `@version` with every change so installed copies pick up the update.
