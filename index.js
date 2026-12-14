"use strict";

SITE.applyHeader();
SITE.renderWhatsappTopics();

const prescriptionMessage =
  PHARMACY.prescriptionMsg || "السلام عليكم، أود طلب علاج أو إرسال روشتة.";

SITE.configureWhatsappLink(document.getElementById("rxBtn"), prescriptionMessage);
SITE.configureWhatsappLink(document.getElementById("quickWa"));

const quickCall = document.getElementById("quickCall");
if (quickCall) quickCall.href = `tel:${SITE.toE164(PHARMACY.phone)}`;

const quickMap = document.getElementById("quickMap");
if (quickMap) quickMap.href = PHARMACY.mapsUrl;
