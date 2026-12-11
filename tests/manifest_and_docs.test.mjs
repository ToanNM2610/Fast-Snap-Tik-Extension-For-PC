import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { VERSION_NAME, VERSION_CODE } from "../src/core/constants.js";
import { ChangelogParser } from "../src/core/changelog.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

function walkFiles(dir, exts) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      out.push(full);
    }
  }
  return out;
}

function readPngDimensions(filePath) {
  const buf = fs.readFileSync(filePath);
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < sig.length; i++) {
    assert.equal(buf[i], sig[i], `${filePath} is not a valid PNG`);
  }
  const chunkType = buf.subarray(12, 16).toString("ascii");
  assert.equal(chunkType, "IHDR", `${filePath} missing IHDR chunk`);
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

function stripCommentsAndStrings(code) {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/\/\/[^\n]*/g, " ")
    .replace(/"(?:\\.|[^"\\])*"/g, '""')
    .replace(/'(?:\\.|[^'\\])*'/g, "''")
    .replace(/`(?:\\.|[^`\\])*`/g, "``");
}

describe("Manifest V3, DNR rules, icons, changelogs, READMEs, purity, and syntax", () => {
  it("validates manifest.json MV3 structure and confirms all referenced files exist", () => {
    const manifestPath = path.join(ROOT, "manifest.json");
    assert.ok(fs.existsSync(manifestPath), "manifest.json must exist");
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));

    assert.equal(manifest.manifest_version, 3);
    assert.equal(manifest.name, "Fast Snap Tik");
    assert.equal(manifest.version, VERSION_NAME);
    assert.ok(manifest.description && manifest.description.length > 0);
    assert.equal(manifest.background?.type, "module");
    assert.ok(manifest.background?.service_worker);
    assert.ok(manifest.action?.default_popup);

    const requiredPerms = [
      "activeTab",
      "tabs",
      "scripting",
      "downloads",
      "downloads.open",
      "storage",
      "offscreen",
      "declarativeNetRequestWithHostAccess",
    ];
    for (const perm of requiredPerms) {
      assert.ok(manifest.permissions?.includes(perm), `manifest missing permission '${perm}'`);
    }
    assert.equal(
      manifest.permissions?.includes("declarativeNetRequestWithHostPermissions"),
      false,
      "manifest must use valid MV3 permission 'declarativeNetRequestWithHostAccess'"
    );
    assert.ok(Array.isArray(manifest.host_permissions) && manifest.host_permissions.length > 0);

    const referenced = new Set();
    referenced.add(manifest.background.service_worker);
    referenced.add(manifest.action.default_popup);
    referenced.add("src/offscreen/offscreen.html");
    referenced.add("src/offscreen/offscreen.js");
    for (const iconPath of Object.values(manifest.icons || {})) referenced.add(iconPath);
    for (const iconPath of Object.values(manifest.action?.default_icon || {})) referenced.add(iconPath);
    for (const ruleRes of manifest.declarative_net_request?.rule_resources || []) {
      referenced.add(ruleRes.path);
    }
    for (const cs of manifest.content_scripts || []) {
      for (const js of cs.js || []) referenced.add(js);
      for (const css of cs.css || []) referenced.add(css);
    }

    // Check HTML-referenced CSS/JS in default_popup
    const popupHtmlPath = path.join(ROOT, manifest.action.default_popup);
    assert.ok(fs.existsSync(popupHtmlPath), `popup html missing: ${manifest.action.default_popup}`);
    const popupHtml = fs.readFileSync(popupHtmlPath, "utf8");
    const popupDir = path.dirname(manifest.action.default_popup);
    for (const m of popupHtml.matchAll(/(?:src|href)=["']([^"']+)["']/g)) {
      const target = m[1];
      if (/^https?:|^data:|^#/.test(target)) continue;
      referenced.add(path.posix.join(popupDir.replace(/\\/g, "/"), target));
    }

    for (const rel of referenced) {
      const abs = path.join(ROOT, rel);
      assert.ok(fs.existsSync(abs), `Referenced file missing on disk: ${rel}`);
    }

    // Check content_scripts include MAIN world page bridge
    const worlds = (manifest.content_scripts || []).map((c) => c.world);
    assert.ok(worlds.includes("MAIN"), "content_scripts must include MAIN world script");
  });

  it("validates rules/referer_rules.json MV3 DNR schema", () => {
    const rulesPath = path.join(ROOT, "rules", "referer_rules.json");
    assert.ok(fs.existsSync(rulesPath), "rules/referer_rules.json must exist");
    const rules = JSON.parse(fs.readFileSync(rulesPath, "utf8"));
    assert.ok(Array.isArray(rules) && rules.length >= 2, "must have at least TikTok and Douyin rules");

    const seenIds = new Set();
    let hasTikTok = false;
    let hasDouyin = false;

    for (const rule of rules) {
      assert.ok(Number.isInteger(rule.id) && rule.id >= 1, `invalid rule id: ${rule.id}`);
      assert.equal(seenIds.has(rule.id), false, `duplicate rule id: ${rule.id}`);
      seenIds.add(rule.id);

      assert.equal(rule.action?.type, "modifyHeaders");
      assert.ok(Array.isArray(rule.action.requestHeaders) && rule.action.requestHeaders.length > 0);
      const refHeader = rule.action.requestHeaders.find(
        (h) => h.header?.toLowerCase() === "referer" && h.operation === "set"
      );
      assert.ok(refHeader, `rule ${rule.id} must set Referer header`);
      if (refHeader.value.includes("tiktok.com")) hasTikTok = true;
      if (refHeader.value.includes("douyin.com")) hasDouyin = true;

      assert.ok(
        Array.isArray(rule.condition?.resourceTypes) && rule.condition.resourceTypes.length > 0,
        `rule ${rule.id} must declare resourceTypes`
      );
      assert.ok(
        Array.isArray(rule.condition?.requestDomains) || typeof rule.condition?.urlFilter === "string",
        `rule ${rule.id} must declare requestDomains or urlFilter`
      );
    }

    assert.ok(hasTikTok, "DNR rules must include TikTok Referer");
    assert.ok(hasDouyin, "DNR rules must include Douyin Referer");
  });

  it("verifies all 4 PNG icons exist with exact 16/32/48/128 dimensions", () => {
    for (const size of [16, 32, 48, 128]) {
      const iconPath = path.join(ROOT, "icons", `icon${size}.png`);
      assert.ok(fs.existsSync(iconPath), `missing icons/icon${size}.png`);
      const dims = readPngDimensions(iconPath);
      assert.deepEqual(
        dims,
        { width: size, height: size },
        `icon${size}.png expected ${size}x${size}, got ${dims.width}x${dims.height}`
      );
    }
  });

  it("verifies changelog.md & changelog.en.md parity matching VERSION_NAME/VERSION_CODE", () => {
    const viPath = path.join(ROOT, "assets", "changelog.md");
    const enPath = path.join(ROOT, "assets", "changelog.en.md");
    assert.ok(fs.existsSync(viPath), "assets/changelog.md must exist");
    assert.ok(fs.existsSync(enPath), "assets/changelog.en.md must exist");

    const viEntries = ChangelogParser.parse(fs.readFileSync(viPath, "utf8"));
    const enEntries = ChangelogParser.parse(fs.readFileSync(enPath, "utf8"));
    assert.ok(viEntries.length > 0, "changelog.md must have at least one version");
    assert.equal(viEntries.length, enEntries.length, "VI and EN changelogs must have same entry count");

    assert.equal(viEntries[0].versionName, VERSION_NAME);
    assert.equal(viEntries[0].versionCode, VERSION_CODE);
    assert.equal(enEntries[0].versionName, VERSION_NAME);
    assert.equal(enEntries[0].versionCode, VERSION_CODE);

    for (let i = 0; i < viEntries.length; i++) {
      assert.equal(viEntries[i].versionName, enEntries[i].versionName);
      assert.equal(viEntries[i].versionCode, enEntries[i].versionCode);
      assert.equal(
        viEntries[i].items.length,
        enEntries[i].items.length,
        `Bullet count mismatch for ${viEntries[i].versionName}: VI=${viEntries[i].items.length}, EN=${enEntries[i].items.length}`
      );
      assert.ok(viEntries[i].items.length > 0);
    }
  });

  it("verifies README.md and README-vn.md exist, cross-link each other, and cover Edge & Chrome", () => {
    const enPath = path.join(ROOT, "README.md");
    const viPath = path.join(ROOT, "README-vn.md");
    assert.ok(fs.existsSync(enPath), "README.md must exist");
    assert.ok(fs.existsSync(viPath), "README-vn.md must exist");

    const en = fs.readFileSync(enPath, "utf8");
    const vi = fs.readFileSync(viPath, "utf8");

    assert.ok(en.includes("README-vn.md"), "README.md must link to README-vn.md");
    assert.ok(vi.includes("README.md"), "README-vn.md must link to README.md");
    assert.ok(en.includes("edge://extensions"), "README.md must cover edge://extensions");
    assert.ok(en.includes("chrome://extensions"), "README.md must cover chrome://extensions");
    assert.ok(vi.includes("edge://extensions"), "README-vn.md must cover edge://extensions");
    assert.ok(vi.includes("chrome://extensions"), "README-vn.md must cover chrome://extensions");
  });

  it("verifies src/core/ has ZERO chrome.*, window, or document references", () => {
    const coreFiles = walkFiles(path.join(ROOT, "src", "core"), [".js", ".mjs"]);
    assert.ok(coreFiles.length >= 10, `expected >=10 core files, found ${coreFiles.length}`);
    const forbidden = /\b(chrome|window|document)\b/g;
    const violations = [];

    for (const file of coreFiles) {
      const stripped = stripCommentsAndStrings(fs.readFileSync(file, "utf8"));
      const hits = stripped.match(forbidden);
      if (hits) {
        violations.push(`${path.relative(ROOT, file)}: ${[...new Set(hits)].join(", ")}`);
      }
    }
    assert.deepEqual(
      violations,
      [],
      `src/core/ must not reference browser globals:\n${violations.join("\n")}`
    );
  });

  it("passes node --check syntax validation for every .js file in src/", () => {
    const jsFiles = walkFiles(path.join(ROOT, "src"), [".js", ".mjs"]);
    assert.ok(jsFiles.length > 0, "expected JS files in src/");
    for (const file of jsFiles) {
      execFileSync(process.execPath, ["--check", file], { stdio: "pipe" });
    }
  });
});
