"use strict";

const SITE = {
  toE164(rawNumber, countryCode = "20") {
    const cleaned = String(rawNumber || "").trim().replace(/[\s()-]/g, "");
    if (!cleaned) return "";
    if (cleaned.startsWith("+")) return `+${cleaned.slice(1).replace(/\D/g, "")}`;
    const digits = cleaned.replace(/\D/g, "");
    if (!digits) return "";
    if (digits.startsWith("00")) return `+${digits.slice(2)}`;
    if (digits.startsWith("0")) return `+${countryCode}${digits.slice(1)}`;
    if (digits.startsWith(countryCode)) return `+${digits}`;
    return `+${countryCode}${digits}`;
  },

  toWaNumber(rawNumber, countryCode = "20") {
    return this.toE164(rawNumber, countryCode).replace(/^\+/, "");
  },

  isAndroid() {
    return /Android/i.test(navigator.userAgent || "");
  },

  buildWhatsappHref(message) {
    const waNumber = this.toWaNumber(PHARMACY.whatsapp);
    const hasMessage = Boolean(message && String(message).trim());
    const encodedText = hasMessage ? encodeURIComponent(message) : "";
    const webUrl = hasMessage
      ? `https://wa.me/${waNumber}?text=${encodedText}`
      : `https://wa.me/${waNumber}`;

    if (this.isAndroid()) {
      const query = hasMessage
        ? `phone=${waNumber}&text=${encodedText}`
        : `phone=${waNumber}`;
      return `intent://send?${query}#Intent;scheme=whatsapp;S.browser_fallback_url=${encodeURIComponent(webUrl)};end`;
    }

    return webUrl;
  },

  configureWhatsappLink(anchor, message) {
    if (!anchor) return;
    anchor.href = this.buildWhatsappHref(message);
    if (this.isAndroid()) {
      anchor.removeAttribute("target");
      anchor.removeAttribute("rel");
    } else {
      anchor.target = "_blank";
      anchor.rel = "noopener noreferrer";
    }
  },

  parseTimeToMinutes(timeStr) {
    const match = /^(\d{1,2}):(\d{2})$/.exec(String(timeStr || "").trim());
    if (!match) return null;
    const h = Number(match[1]);
    const m = Number(match[2]);
    if (h < 0 || h > 23 || m < 0 || m > 59) return null;
    return h * 60 + m;
  },

  getScheduleSlot(hours, dayKey) {
    if (!hours || !hours.schedule) return null;
    if (Object.prototype.hasOwnProperty.call(hours.schedule, dayKey)) {
      const entry = hours.schedule[dayKey];
      if (!entry || entry.closed) return null;
      return entry;
    }
    if (hours.defaultHours && !hours.defaultHours.closed) {
      return hours.defaultHours;
    }
    return null;
  },

  getStatusText(now = new Date()) {
    const hours = PHARMACY.hours;

    if (hours && hours.mode === "always-open") {
      return hours.openLabel || "مفتوح الآن • في خدمتكم 24 ساعة";
    }

    if (hours && hours.mode === "schedule") {
      const timeZone = hours.timezone || "Africa/Cairo";
      const days = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone,
        weekday: "short",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false
      }).formatToParts(now);

      const weekdayPart = (
        parts.find((p) => p.type === "weekday")?.value || ""
      )
        .toLowerCase()
        .slice(0, 3);
      const dayIndex = days.indexOf(weekdayPart);
      if (dayIndex === -1) {
        return "تواصل معنا للتأكد من مواعيد العمل";
      }

      const rawHour = Number(parts.find((p) => p.type === "hour")?.value);
      const minute = Number(parts.find((p) => p.type === "minute")?.value);
      const hour = rawHour === 24 ? 0 : rawHour;
      const nowMinutes = hour * 60 + minute;

      const todayKey = days[dayIndex];
      const yesterdayKey = days[(dayIndex + 6) % 7];

      const todaySlot = this.getScheduleSlot(hours, todayKey);
      let isOpen = false;

      if (todaySlot) {
        const openMin = this.parseTimeToMinutes(todaySlot.open);
        const closeMin = this.parseTimeToMinutes(todaySlot.close);
        if (openMin !== null && closeMin !== null) {
          if (openMin === closeMin) {
            isOpen = true;
          } else if (openMin < closeMin) {
            isOpen = nowMinutes >= openMin && nowMinutes < closeMin;
          } else {
            isOpen = nowMinutes >= openMin;
          }
        }
      }

      if (!isOpen) {
        const yesterdaySlot = this.getScheduleSlot(hours, yesterdayKey);
        if (yesterdaySlot) {
          const prevOpen = this.parseTimeToMinutes(yesterdaySlot.open);
          const prevClose = this.parseTimeToMinutes(yesterdaySlot.close);
          if (
            prevOpen !== null &&
            prevClose !== null &&
            prevOpen > prevClose &&
            nowMinutes < prevClose
          ) {
            isOpen = true;
          }
        }
      }

      return isOpen
        ? hours.openLabel || "مفتوح الآن"
        : hours.closedLabel || "مغلق الآن";
    }

    return "تواصل معنا للتأكد من مواعيد العمل";
  },

  applyHeader() {
    const name = document.getElementById("pharmacyName");
    const tagline = document.getElementById("pharmacyTagline");
    const status = document.getElementById("pharmacyStatus");

    if (name) name.textContent = PHARMACY.name;
    if (tagline) tagline.textContent = PHARMACY.tagline;
    if (status) status.textContent = this.getStatusText();

    const reviewBtn = document.getElementById("reviewBtn");
    if (reviewBtn) {
      reviewBtn.href = PHARMACY.mapsReviewUrl || PHARMACY.mapsUrl;
    }

    this.registerServiceWorker();
  },

  renderWhatsappTopics(containerId = "waTopicsBar") {
    const container = document.getElementById(containerId);
    if (!container || !Array.isArray(PHARMACY.whatsappTopics)) return;

    const fragment = document.createDocumentFragment();

    PHARMACY.whatsappTopics.forEach((topic) => {
      const link = document.createElement("a");
      link.className = "wa-topic-pill";
      this.configureWhatsappLink(link, topic.message);
      if (topic.analyticsEvent) {
        link.dataset.analyticsEvent = topic.analyticsEvent;
      }

      const iconSpan = document.createElement("span");
      iconSpan.setAttribute("aria-hidden", "true");
      iconSpan.textContent = topic.icon;

      const labelSpan = document.createElement("span");
      labelSpan.textContent = topic.label;

      link.append(iconSpan, labelSpan);
      fragment.appendChild(link);
    });

    container.replaceChildren(fragment);
  },

  registerServiceWorker() {
    if ("serviceWorker" in navigator && window.location.protocol.startsWith("http")) {
      window.addEventListener("load", () => {
        navigator.serviceWorker.register("sw.js").catch(() => {});
      });
    }
  }
};
