"use strict";

(function initializeAnalytics() {
  const measurementId =
    typeof PHARMACY !== "undefined" && PHARMACY && PHARMACY.analyticsId
      ? String(PHARMACY.analyticsId).trim()
      : "";

  if (!measurementId || !/^G-[A-Z0-9]+$/i.test(measurementId)) return;

  window.dataLayer = window.dataLayer || [];
  window.gtag =
    window.gtag ||
    function gtag() {
      window.dataLayer.push(arguments);
    };

  if (
    typeof document !== "undefined" &&
    !document.querySelector(
      `script[src^="https://www.googletagmanager.com/gtag/js?id="]`
    )
  ) {
    const gtagScript = document.createElement("script");
    gtagScript.async = true;
    gtagScript.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`;
    (document.head || document.documentElement).appendChild(gtagScript);
  }

  window.gtag("js", new Date());
  window.gtag("config", measurementId, {
    allow_google_signals: false,
    allow_ad_personalization_signals: false
  });

  document.addEventListener(
    "click",
    (event) => {
      const trackedElement =
        event.target && typeof event.target.closest === "function"
          ? event.target.closest("[data-analytics-event]")
          : null;
      if (!trackedElement) return;

      const eventName = trackedElement.dataset.analyticsEvent;
      if (!/^[a-z][a-z0-9_]{0,39}$/.test(eventName)) return;

      // لا نرسل النص أو الرابط حتى لا تنتقل أرقام الهاتف أو بيانات الدفع.
      window.gtag("event", eventName);
    },
    { capture: true }
  );
})();
