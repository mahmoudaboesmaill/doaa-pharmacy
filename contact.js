"use strict";

SITE.applyHeader();
SITE.renderWhatsappTopics();

const addressText = document.getElementById("addressText");
if (addressText) addressText.textContent = PHARMACY.address;

const phoneLabel = document.getElementById("phoneLabel");
if (phoneLabel) phoneLabel.textContent = PHARMACY.phone;

const phoneTile = document.getElementById("phoneTile");
if (phoneTile) phoneTile.href = `tel:${SITE.toE164(PHARMACY.phone)}`;

const mapsTile = document.getElementById("mapsTile");
if (mapsTile) mapsTile.href = PHARMACY.mapsUrl;

const directionsBtn = document.getElementById("directionsBtn");
if (directionsBtn) directionsBtn.href = PHARMACY.mapsUrl;

const prescriptionMessage =
  PHARMACY.prescriptionMsg || "السلام عليكم، أود طلب علاج أو إرسال روشتة.";
SITE.configureWhatsappLink(document.getElementById("rxBtn"), prescriptionMessage);
SITE.configureWhatsappLink(document.getElementById("waTile"));

const facebookLink = document.getElementById("fbTile");
if (facebookLink) {
  if (PHARMACY.facebookUrl) {
    facebookLink.href = PHARMACY.facebookUrl;
  } else {
    facebookLink.hidden = true;
  }
}

const instagramLink = document.getElementById("igTile");
if (instagramLink) {
  if (PHARMACY.instagramUrl) {
    instagramLink.href = PHARMACY.instagramUrl;
  } else {
    instagramLink.hidden = true;
  }
}

function escapeVcardValue(value) {
  return String(value ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

function foldVcardLine(line) {
  const maxLen = 74;
  if (line.length <= maxLen) return line;
  const parts = [];
  for (let i = 0; i < line.length; i += maxLen) {
    parts.push(i === 0 ? line.slice(i, i + maxLen) : ` ${line.slice(i, i + maxLen)}`);
  }
  return parts.join("\r\n");
}

let cachedPhotoLine = null;
let photoFetchPromise = null;

function loadVcardPhoto() {
  if (cachedPhotoLine !== null) {
    return Promise.resolve(cachedPhotoLine);
  }
  if (!photoFetchPromise) {
    photoFetchPromise = (async () => {
      try {
        const response = await fetch("vcard-photo.jpg");
        if (!response.ok) {
          cachedPhotoLine = "";
          return "";
        }
        const bytes = new Uint8Array(await response.arrayBuffer());
        let binary = "";
        for (let i = 0; i < bytes.length; i += 1) {
          binary += String.fromCharCode(bytes[i]);
        }
        const base64 = window.btoa(binary);
        cachedPhotoLine = foldVcardLine(`PHOTO;ENCODING=b;TYPE=JPEG:${base64}`);
        return cachedPhotoLine;
      } catch (_err) {
        cachedPhotoLine = "";
        return "";
      }
    })();
  }
  return photoFetchPromise;
}

async function saveContact() {
  const photoLine = await loadVcardPhoto();
  const escapedName = escapeVcardValue(PHARMACY.name);
  const escapedTitle = escapeVcardValue(PHARMACY.vcardTitle || "صيدلية");
  const escapedAddress = escapeVcardValue(PHARMACY.address);
  const escapedNote = escapeVcardValue(PHARMACY.vcardNote || PHARMACY.tagline || "");

  const vcard = [
    "BEGIN:VCARD",
    "VERSION:3.0",
    foldVcardLine(`N:;${escapedName};;;`),
    foldVcardLine(`FN:${escapedName}`),
    foldVcardLine(`ORG:${escapedName}`),
    foldVcardLine(`TITLE:${escapedTitle}`),
    `TEL;TYPE=WORK,VOICE:${SITE.toE164(PHARMACY.phone)}`,
    `TEL;TYPE=CELL,VOICE,MSG:${SITE.toE164(PHARMACY.whatsapp)}`,
    foldVcardLine(`ADR;TYPE=WORK:;;${escapedAddress};;;;`),
    `URL:${PHARMACY.mapsUrl}`,
    photoLine,
    escapedNote ? foldVcardLine(`NOTE:${escapedNote}`) : "",
    "END:VCARD"
  ]
    .filter(Boolean)
    .join("\r\n");

  const blob = new Blob([vcard], { type: "text/vcard;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = PHARMACY.vcardFilename || "صيدلية د. دعاء كمال.vcf";
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

const saveContactBtn = document.getElementById("saveContactBtn");
if (saveContactBtn) {
  saveContactBtn.addEventListener("click", saveContact);
}
