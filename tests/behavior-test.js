"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.resolve(__dirname, "..");

function readRoot(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL  ${name}\n        ${err.message}`);
  }
}

function createClassList() {
  const set = new Set();
  return {
    add: (...cls) => cls.forEach((c) => set.add(c)),
    remove: (...cls) => cls.forEach((c) => set.delete(c)),
    contains: (c) => set.has(c)
  };
}

function createMockElement(tag = "div") {
  const attrs = new Map();
  const listeners = new Map();
  return {
    tagName: tag.toUpperCase(),
    textContent: "",
    href: "",
    hidden: false,
    dataset: {},
    classList: createClassList(),
    setAttribute(k, v) {
      attrs.set(k, String(v));
    },
    getAttribute(k) {
      return attrs.has(k) ? attrs.get(k) : null;
    },
    removeAttribute(k) {
      attrs.delete(k);
    },
    addEventListener(type, fn) {
      listeners.set(type, fn);
    },
    querySelector() {
      return null;
    },
    append() {},
    replaceChildren() {},
    select() {},
    setSelectionRange() {},
    remove() {},
    click() {}
  };
}

function loadContext({ userAgent = "Mozilla/5.0 (iPhone)", scripts = [] } = {}) {
  const elements = new Map();
  const prompts = [];
  const assignedUrls = [];

  const document = {
    getElementById(id) {
      if (!elements.has(id)) {
        elements.set(id, createMockElement("div"));
      }
      return elements.get(id);
    },
    createElement(tag) {
      return createMockElement(tag);
    },
    createDocumentFragment() {
      return { appendChild() {} };
    },
    body: {
      appendChild() {}
    },
    execCommand() {
      return false;
    }
  };

  const window = {
    isSecureContext: true,
    location: {
      protocol: "https:",
      assign(url) {
        assignedUrls.push(url);
      }
    },
    setTimeout(fn) {
      return 1;
    },
    clearTimeout() {},
    addEventListener() {},
    prompt(msg, val) {
      prompts.push({ msg, val });
      return val;
    },
    btoa(str) {
      return Buffer.from(str, "binary").toString("base64");
    }
  };

  const sandbox = {
    window,
    document,
    navigator: {
      userAgent,
      platform: "iPhone",
      maxTouchPoints: 5,
      clipboard: null
    },
    URL: {
      createObjectURL: () => "blob:mock",
      revokeObjectURL: () => {}
    },
    Blob: class MockBlob {
      constructor(parts, opts) {
        this.parts = parts;
        this.opts = opts;
      }
    },
    Intl,
    Date,
    console,
    encodeURIComponent,
    Promise
  };

  vm.createContext(sandbox);
  for (const script of scripts) {
    vm.runInContext(readRoot(script), sandbox, { filename: script });
  }

  return { sandbox, elements, prompts, assignedUrls };
}

(async function run() {
  console.log("Running behavior tests...");

  await test("SITE.toE164 and SITE.toWaNumber normalize Egyptian and international numbers", () => {
    const { sandbox } = loadContext({
      scripts: ["settings.js", "site-common.js"]
    });
    const SITE = vm.runInContext("SITE", sandbox);

    assert.equal(SITE.toE164("01126802211"), "+201126802211");
    assert.equal(SITE.toE164("010-9018-7051"), "+201090187051");
    assert.equal(SITE.toE164("201090187051"), "+201090187051");
    assert.equal(SITE.toE164("+201090187051"), "+201090187051");
    assert.equal(SITE.toE164("00201090187051"), "+201090187051");
    assert.equal(SITE.toE164(""), "");
    assert.equal(SITE.toWaNumber("01090187051"), "201090187051");
  });

  await test("SITE.buildWhatsappHref generates Android Intent vs iOS/Desktop wa.me URL", () => {
    const androidCtx = loadContext({
      userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8)",
      scripts: ["settings.js", "site-common.js"]
    });
    const androidSite = vm.runInContext("SITE", androidCtx.sandbox);
    const androidHref = androidSite.buildWhatsappHref("مرحبا");
    assert.ok(androidHref.startsWith("intent://send?phone=201090187051&text="));
    assert.ok(androidHref.includes("scheme=whatsapp"));
    assert.ok(androidHref.includes("S.browser_fallback_url="));

    const iosCtx = loadContext({
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)",
      scripts: ["settings.js", "site-common.js"]
    });
    const iosSite = vm.runInContext("SITE", iosCtx.sandbox);
    assert.equal(
      iosSite.buildWhatsappHref("مرحبا"),
      `https://wa.me/201090187051?text=${encodeURIComponent("مرحبا")}`
    );
    assert.equal(iosSite.buildWhatsappHref(""), "https://wa.me/201090187051");
  });

  await test("SITE.getStatusText supports always-open and schedule (daytime, overnight, closed day)", () => {
    const { sandbox } = loadContext({
      scripts: ["settings.js", "site-common.js"]
    });
    const SITE = vm.runInContext("SITE", sandbox);
    const PHARMACY = vm.runInContext("PHARMACY", sandbox);

    // Default always-open
    assert.equal(SITE.getStatusText(), "مفتوح الآن • في خدمتكم 24 ساعة");

    // Switch to schedule mode in Africa/Cairo (UTC+2 in winter)
    PHARMACY.hours = {
      mode: "schedule",
      timezone: "Africa/Cairo",
      openLabel: "مفتوح الآن",
      closedLabel: "مغلق الآن",
      schedule: {
        mon: { open: "09:00", close: "22:00" },
        tue: { open: "20:00", close: "02:00" }, // overnight into Wed 02:00
        wed: { closed: true }
      }
    };

    // Monday 2026-01-05 12:00 Cairo (10:00 UTC) -> open
    assert.equal(SITE.getStatusText(new Date("2026-01-05T10:00:00Z")), "مفتوح الآن");
    // Monday 2026-01-05 23:00 Cairo (21:00 UTC) -> closed
    assert.equal(SITE.getStatusText(new Date("2026-01-05T21:00:00Z")), "مغلق الآن");
    // Tuesday 2026-01-06 23:00 Cairo (21:00 UTC) -> open (overnight start)
    assert.equal(SITE.getStatusText(new Date("2026-01-06T21:00:00Z")), "مفتوح الآن");
    // Wednesday 2026-01-07 01:30 Cairo (2026-01-06 23:30 UTC) -> open (overnight spillover!)
    assert.equal(SITE.getStatusText(new Date("2026-01-06T23:30:00Z")), "مفتوح الآن");
    // Wednesday 2026-01-07 03:00 Cairo (01:00 UTC) -> closed (Wed is closed day)
    assert.equal(SITE.getStatusText(new Date("2026-01-07T01:00:00Z")), "مغلق الآن");
  });

  await test("openVodafoneOnIOS copies number, toggles aria-busy, and navigates", async () => {
    const { sandbox, assignedUrls } = loadContext({
      scripts: ["settings.js", "site-common.js"]
    });
    // Stub paymentCardsList & paymentCardTemplate so payment.js initializes cleanly
    sandbox.document.getElementById("paymentCardsList").appendChild = () => {};
    sandbox.document.getElementById("paymentCardTemplate").content = {
      cloneNode: () => ({
        querySelector: () => createMockElement("div")
      })
    };
    let copiedValue = "";
    sandbox.navigator.clipboard = {
      writeText: async (txt) => {
        copiedValue = txt;
      }
    };

    vm.runInContext(readRoot("payment.js"), sandbox, { filename: "payment.js" });

    const appLink = createMockElement("a");
    let prevented = false;
    const event = { preventDefault: () => (prevented = true) };
    const payment = {
      account: "01090187051",
      appUrl: "https://vf.eg/vfcash?id=mt&qrId=Y3LVeG"
    };

    await sandbox.openVodafoneOnIOS(event, payment, appLink);
    assert.equal(prevented, true);
    assert.equal(copiedValue, "01090187051");
    assert.equal(appLink.getAttribute("aria-busy"), null);
    assert.deepEqual(assignedUrls, ["https://vf.eg/vfcash?id=mt&qrId=Y3LVeG"]);
  });

  await test("copyText supports 3-tier clipboard fallback (Clipboard API -> execCommand -> prompt)", async () => {
    const { sandbox, prompts } = loadContext({
      scripts: ["settings.js", "site-common.js"]
    });
    sandbox.document.getElementById("paymentCardsList").appendChild = () => {};
    sandbox.document.getElementById("paymentCardTemplate").content = {
      cloneNode: () => ({
        querySelector: () => createMockElement("div")
      })
    };
    vm.runInContext(readRoot("payment.js"), sandbox, { filename: "payment.js" });

    // Tier 1: navigator.clipboard.writeText
    let tier1Text = "";
    sandbox.navigator.clipboard = {
      writeText: async (t) => {
        tier1Text = t;
      }
    };
    await sandbox.copyText("01109275859");
    assert.equal(tier1Text, "01109275859");

    // Tier 2: fallback execCommand("copy")
    sandbox.navigator.clipboard = {
      writeText: async () => {
        throw new Error("denied");
      }
    };
    let execCalled = false;
    sandbox.document.execCommand = (cmd) => {
      execCalled = cmd === "copy";
      return true;
    };
    await sandbox.copyText("01109275859");
    assert.equal(execCalled, true);
    assert.equal(prompts.length, 0);

    // Tier 3: window.prompt when both fail
    sandbox.document.execCommand = () => false;
    await sandbox.copyText("01109275859");
    assert.equal(prompts.length, 1);
    assert.equal(prompts[0].val, "01109275859");
  });

  await test("foldVcardLine and escapeVcardValue conform to RFC 2426", () => {
    const { sandbox } = loadContext({
      scripts: ["settings.js", "site-common.js", "contact.js"]
    });

    const escaped = sandbox.escapeVcardValue("أبو رواش، طريق; المنصورية, مصر\\الفرع\nالدور 1");
    assert.equal(escaped, "أبو رواش، طريق\\; المنصورية\\, مصر\\\\الفرع\\nالدور 1");

    const shortLine = "FN:صيدلية د/ دعاء";
    assert.equal(sandbox.foldVcardLine(shortLine), shortLine);

    const longLine = "A".repeat(160);
    const folded = sandbox.foldVcardLine(longLine);
    const parts = folded.split("\r\n");
    assert.equal(parts.length, 3);
    assert.equal(parts[0].length, 74);
    assert.ok(parts[1].startsWith(" "));
    assert.ok(parts[2].startsWith(" "));
  });

  console.log(`\nBehavior tests complete: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
})();
