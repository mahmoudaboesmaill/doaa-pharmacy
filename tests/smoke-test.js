"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const HTML_FILES = ["index.html", "contact.html", "payment.html"];
const JS_FILES = [
  "settings.js",
  "site-common.js",
  "analytics.js",
  "index.js",
  "contact.js",
  "payment.js",
  "sw.js"
];

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL  ${name}\n        ${err.message}`);
  }
}

function readRoot(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function hexToRgb(hex) {
  const clean = hex.replace("#", "").trim();
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean;
  const num = parseInt(full, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function relativeLuminance([r, g, b]) {
  const lin = [r, g, b].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function contrastRatio(fgHex, bgHex) {
  const l1 = relativeLuminance(hexToRgb(fgHex));
  const l2 = relativeLuminance(hexToRgb(bgHex));
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

console.log("Running smoke tests...");

test("All JS files have valid syntax", () => {
  for (const file of JS_FILES) {
    const code = readRoot(file);
    new vm.Script(code, { filename: file });
  }
});

test("No duplicate IDs in HTML pages", () => {
  for (const file of HTML_FILES) {
    const html = readRoot(file);
    const seen = new Set();
    for (const match of html.matchAll(/\bid="([^"]+)"/g)) {
      const id = match[1];
      assert.ok(!seen.has(id), `Duplicate id="${id}" in ${file}`);
      seen.add(id);
    }
  }
});

test("Every getElementById in page scripts exists in its HTML", () => {
  const pageMap = [
    ["index.js", "index.html"],
    ["contact.js", "contact.html"],
    ["payment.js", "payment.html"]
  ];
  for (const [jsFile, htmlFile] of pageMap) {
    const js = readRoot(jsFile);
    const html = readRoot(htmlFile);
    for (const match of js.matchAll(/getElementById\(["']([^"']+)["']\)/g)) {
      const id = match[1];
      assert.ok(
        html.includes(`id="${id}"`),
        `${jsFile} references #${id} which is missing in ${htmlFile}`
      );
    }
  }
});

test("No innerHTML, outerHTML, eval, inline scripts, or inline styles", () => {
  for (const file of JS_FILES) {
    const js = readRoot(file);
    assert.ok(!/\binnerHTML\b/.test(js), `innerHTML found in ${file}`);
    assert.ok(!/\bouterHTML\b/.test(js), `outerHTML found in ${file}`);
    assert.ok(!/\beval\s*\(/.test(js), `eval() found in ${file}`);
    assert.ok(!/\bnew\s+Function\b/.test(js), `new Function found in ${file}`);
  }

  for (const file of HTML_FILES) {
    const html = readRoot(file);
    assert.ok(!/\sstyle="/i.test(html), `Inline style attribute found in ${file}`);
    const scriptTags = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
    for (const [, attrs, body] of scriptTags) {
      const isLdJson = /type=["']application\/ld\+json["']/i.test(attrs);
      const hasSrc = /\bsrc=/i.test(attrs);
      if (!isLdJson && !hasSrc) {
        assert.fail(`Inline <script> found in ${file}: ${body.trim().slice(0, 40)}`);
      }
      assert.ok(
        !/googletagmanager\.com\/gtag\/js/i.test(attrs),
        `Static gtag.js <script> should not be in ${file}`
      );
    }
  }
});

test("No static href='#' in live HTML links (outside <template>)", () => {
  for (const file of HTML_FILES) {
    const html = readRoot(file).replace(/<template[\s\S]*?<\/template>/gi, "");
    assert.ok(!/href="#"/.test(html), `Empty href="#" found in ${file}`);
  }
});

test("Strict CSP meta tag matches across all 3 HTML pages", () => {
  const csps = HTML_FILES.map((file) => {
    const html = readRoot(file);
    const match = html.match(
      /<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i
    );
    assert.ok(match, `Missing CSP meta tag in ${file}`);
    return match[1];
  });
  assert.equal(csps[0], csps[1], "CSP mismatch between index.html and contact.html");
  assert.equal(csps[0], csps[2], "CSP mismatch between index.html and payment.html");
});

test("All local assets in HTML, manifest.json, and sw.js PRECACHE_URLS exist", () => {
  assert.ok(fs.existsSync(path.join(ROOT, ".nojekyll")), "Missing .nojekyll");

  for (const file of HTML_FILES) {
    const html = readRoot(file);
    for (const match of html.matchAll(/\b(?:src|href)="([^"]+)"/g)) {
      const ref = match[1];
      if (
        ref.startsWith("http://") ||
        ref.startsWith("https://") ||
        ref.startsWith("tel:") ||
        ref.startsWith("mailto:") ||
        ref.startsWith("#")
      ) {
        continue;
      }
      const cleanPath = ref.split("?")[0];
      assert.ok(
        fs.existsSync(path.join(ROOT, cleanPath)),
        `Missing local asset "${cleanPath}" referenced in ${file}`
      );
    }
  }

  const manifest = JSON.parse(readRoot("manifest.json"));
  for (const icon of manifest.icons) {
    assert.ok(
      fs.existsSync(path.join(ROOT, icon.src)),
      `Missing manifest icon "${icon.src}"`
    );
    assert.ok(
      !/\bany\s+maskable\b|\bmaskable\s+any\b/.test(icon.purpose || ""),
      `Combined "any maskable" purpose found in manifest.json`
    );
  }

  const sw = readRoot("sw.js");
  const precacheMatch = sw.match(/const PRECACHE_URLS = \[([\s\S]*?)\];/);
  assert.ok(precacheMatch, "PRECACHE_URLS not found in sw.js");
  const urls = [...precacheMatch[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(urls.length > 0, "PRECACHE_URLS is empty");
  for (const url of urls) {
    if (url === "./") continue;
    const cleanPath = url.replace(/^\.\//, "").split("?")[0];
    assert.ok(
      fs.existsSync(path.join(ROOT, cleanPath)),
      `Missing precache asset "${cleanPath}" in sw.js`
    );
  }
});

test("Unified cache version (?v=5.2 and CACHE_NAME) across HTML and sw.js", () => {
  const sw = readRoot("sw.js");
  const cacheMatch = sw.match(/const CACHE_NAME = "doaa-pharmacy-(v[\d.]+)";/);
  assert.ok(cacheMatch, "CACHE_NAME not found in sw.js");
  const version = cacheMatch[1].replace(/^v/, "");

  const swVersions = [...sw.matchAll(/\?v=([\d.]+)/g)].map((m) => m[1]);
  assert.ok(swVersions.length > 0, "No ?v= query strings in sw.js");
  for (const v of swVersions) {
    assert.equal(v, version, `sw.js has mismatched ?v=${v} (expected ${version})`);
  }

  for (const file of HTML_FILES) {
    const html = readRoot(file);
    const htmlVersions = [...html.matchAll(/\?v=([\d.]+)/g)].map((m) => m[1]);
    assert.ok(htmlVersions.length > 0, `No ?v= query strings in ${file}`);
    for (const v of htmlVersions) {
      assert.equal(v, version, `${file} has mismatched ?v=${v} (expected ${version})`);
    }
  }
});

test("OG tags, canonical links, semantic landmarks, and JSON-LD are valid", () => {
  for (const file of HTML_FILES) {
    const html = readRoot(file);
    assert.ok(/<link rel="canonical" href="https:\/\//i.test(html), `Missing canonical in ${file}`);
    assert.ok(/property="og:title"/i.test(html), `Missing og:title in ${file}`);
    assert.ok(/property="og:description"/i.test(html), `Missing og:description in ${file}`);
    assert.ok(/property="og:image"/i.test(html), `Missing og:image in ${file}`);
    assert.ok(/property="og:url"/i.test(html), `Missing og:url in ${file}`);
    assert.ok(/<main\b[^>]*class="wrap"/.test(html), `Missing <main class="wrap"> in ${file}`);
    assert.ok(/<footer\b[^>]*class="footer"/.test(html), `Missing <footer class="footer"> in ${file}`);
  }

  for (const file of ["index.html", "contact.html"]) {
    const html = readRoot(file);
    const ldMatch = html.match(
      /<script type="application\/ld\+json">([\s\S]*?)<\/script>/i
    );
    assert.ok(ldMatch, `Missing JSON-LD in ${file}`);
    const parsed = JSON.parse(ldMatch[1]);
    assert.equal(parsed["@type"], "Pharmacy");
  }
});

test("WCAG AA contrast ratios (>= 4.5:1) pass in Light and Dark modes", () => {
  const css = readRoot("style.css");
  assert.ok(css.includes(":focus-visible"), "Missing :focus-visible in style.css");
  assert.ok(
    css.includes("prefers-reduced-motion: reduce"),
    "Missing prefers-reduced-motion in style.css"
  );

  const pairs = [
    // Light mode
    ["Light main text on card", "#0b2545", "#ffffff"],
    ["Light muted text on card", "#587387", "#ffffff"],
    ["Light brand cyan dark on card", "#006da6", "#ffffff"],
    ["Light brand cyan dark on cyan-light", "#006da6", "#e4f7fa"],
    ["Light badge-status", "#065f46", "#ecfdf5"],
    ["Light btn-copy copied", "#047857", "#ecfdf5"],
    ["Light btn-app", "#ffffff", "#0b2545"],
    ["Light notice-box", "#1b4944", "#effaf8"],
    ["Light ipa-badge", "#6b21a8", "#faf5ff"],
    // Dark mode
    ["Dark main text on card", "#f1f7fb", "#10233a"],
    ["Dark muted text on card", "#94b2c7", "#10233a"],
    ["Dark subtitle cyan on card", "#4dd4f0", "#10233a"],
    ["Dark btn-app", "#ffffff", "#0369a1"],
    ["Dark account-number on account-box", "#f1f7fb", "#0a1829"],
    ["Dark toast", "#ffffff", "#163354"]
  ];

  for (const [label, fg, bg] of pairs) {
    const ratio = contrastRatio(fg, bg);
    assert.ok(
      ratio >= 4.5,
      `${label} (${fg} on ${bg}) contrast ${ratio.toFixed(2)}:1 < 4.5:1`
    );
  }
});

console.log(`\nSmoke tests complete: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
