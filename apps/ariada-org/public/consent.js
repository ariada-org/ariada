/*
 * Cookie consent + Google Analytics 4 loader (Consent Mode v2, default denied).
 *
 * Rules this file enforces:
 *  - Before the visitor accepts, NOTHING is requested from Google and no
 *    cookie is set: the gtag.js library is injected only after "accept".
 *  - Consent Mode v2 defaults are set to "denied" for all four signals.
 *    Accepting grants analytics_storage only; the three advertising signals
 *    stay denied for ever (we run no ads on these sites).
 *  - A browser that sends Global Privacy Control is treated as "decline"
 *    and is not asked.
 *  - The banner is a non-modal region in the page flow: no overlay, no focus
 *    trap, no focus steal on first paint. It is reopened from the footer "Cookie settings" button.
 *
 * Author: Alexander Brichkin (Agonist Development AB), 2026-12-11.
 * Same script as the ariada.ai family (ariada-ai/core, apps/_shared/consent/consent.js);
 * keep the two in step when one changes.
 */
(function () {
  "use strict";
  var KEY = "ariada-consent";
  var banner = document.getElementById("consent-banner");
  if (!banner) return;
  var gaId = banner.getAttribute("data-ga-id");
  if (!gaId) return;

  window.dataLayer = window.dataLayer || [];
  function gtag() {
    window.dataLayer.push(arguments);
  }
  window.gtag = window.gtag || gtag;
  gtag("consent", "default", {
    ad_storage: "denied",
    ad_user_data: "denied",
    ad_personalization: "denied",
    analytics_storage: "denied",
  });

  var loaded = false;
  function loadGa() {
    if (loaded) return;
    loaded = true;
    gtag("consent", "update", { analytics_storage: "granted" });
    gtag("js", new Date());
    gtag("config", gaId, { allow_google_signals: false, allow_ad_personalization_signals: false });
    var s = document.createElement("script");
    s.async = true;
    s.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(gaId);
    document.head.appendChild(s);
  }

  function read() {
    try {
      return window.localStorage.getItem(KEY);
    } catch (e) {
      return null;
    }
  }
  function write(v) {
    try {
      window.localStorage.setItem(KEY, v);
    } catch (e) {
      /* private mode: the choice lasts for this page only */
    }
  }

  function show(focus) {
    banner.hidden = false;
    if (focus) {
      var first = banner.querySelector("button");
      if (first) first.focus();
    }
  }
  function hide() {
    banner.hidden = true;
  }

  var opener = document.querySelector("[data-consent-open]");

  function choose(v) {
    write(v);
    hide();
    if (v === "granted") loadGa();
    else if (loaded) {
      gtag("consent", "update", { analytics_storage: "denied" });
    }
    if (opener) opener.focus();
  }

  banner.addEventListener("click", function (ev) {
    var t = ev.target;
    var b = t && t.closest ? t.closest("[data-consent]") : null;
    if (b) choose(b.getAttribute("data-consent"));
  });
  banner.addEventListener("keydown", function (ev) {
    if (ev.key === "Escape") choose("denied");
  });
  if (opener) {
    opener.addEventListener("click", function () {
      show(true);
    });
  }

  var gpc = navigator.globalPrivacyControl === true;
  var saved = read();
  if (gpc) {
    hide();
  } else if (saved === "granted") {
    hide();
    loadGa();
  } else if (saved === "denied") {
    hide();
  } else {
    show(false);
  }
})();
