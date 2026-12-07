import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AppLanguage, LanguagePolicy, VI_STRINGS, EN_STRINGS, t } from "../src/core/i18n.js";
import { ExtractorError, ErrorInfo, ErrorKind } from "../src/core/error_info.js";
import { LogRedactor, LogFormat, LogLevel } from "../src/core/log_redactor.js";
import { ChangelogParser } from "../src/core/changelog.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const VIETNAMESE_RE =
  /[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ]/i;

function extractPlaceholders(str) {
  const matches = str.match(/\{[a-zA-Z0-9_]+\}/g) || [];
  return [...new Set(matches)].sort();
}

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

describe("i18n & LanguagePolicy", () => {
  it("resolves language with stored choice winning over system language", () => {
    assert.equal(LanguagePolicy.resolve("vi", "en-US"), AppLanguage.VI);
    assert.equal(LanguagePolicy.resolve("en", "vi-VN"), AppLanguage.EN);
    assert.equal(LanguagePolicy.resolve("en", "fr-FR"), AppLanguage.EN);
  });

  it("defaults first launch to VI for Vietnamese system locale and EN otherwise", () => {
    assert.equal(LanguagePolicy.resolve(null, "vi"), AppLanguage.VI);
    assert.equal(LanguagePolicy.resolve(null, "vi-VN"), AppLanguage.VI);
    assert.equal(LanguagePolicy.resolve(null, "VI"), AppLanguage.VI);
    for (const sys of ["en", "en-US", "fr", "ja", "zh-CN", "de", ""]) {
      assert.equal(LanguagePolicy.resolve(null, sys), AppLanguage.EN, `system=${sys}`);
    }
    assert.equal(LanguagePolicy.resolve("fr", "vi"), AppLanguage.VI);
    assert.equal(LanguagePolicy.resolve("fr", "en"), AppLanguage.EN);
  });

  it("has 100% key and {placeholder} parity between VI_STRINGS and EN_STRINGS with no empty values", () => {
    const viKeys = Object.keys(VI_STRINGS).sort();
    const enKeys = Object.keys(EN_STRINGS).sort();
    assert.ok(viKeys.length > 0, "VI_STRINGS must not be empty");
    assert.deepEqual(viKeys, enKeys, "VI_STRINGS and EN_STRINGS must have identical keys");

    for (const key of viKeys) {
      const viVal = VI_STRINGS[key];
      const enVal = EN_STRINGS[key];
      assert.equal(typeof viVal, "string", `VI_STRINGS.${key} must be string`);
      assert.equal(typeof enVal, "string", `EN_STRINGS.${key} must be string`);
      assert.ok(viVal.trim().length > 0, `VI_STRINGS.${key} must not be empty`);
      assert.ok(enVal.trim().length > 0, `EN_STRINGS.${key} must not be empty`);
      assert.deepEqual(
        extractPlaceholders(viVal),
        extractPlaceholders(enVal),
        `Placeholder mismatch for key '${key}': VI='${viVal}' vs EN='${enVal}'`
      );
    }
  });

  it("contains no Vietnamese characters in EN_STRINGS (except native language name if present)", () => {
    const violations = [];
    for (const [key, val] of Object.entries(EN_STRINGS)) {
      if (val === "Tiếng Việt") continue;
      if (VIETNAMESE_RE.test(val)) {
        violations.push(`${key}: ${val}`);
      }
    }
    assert.deepEqual(violations, [], `Vietnamese found in EN_STRINGS:\n${violations.join("\n")}`);
  });

  it("keeps all backend ExtractorError messages in English", () => {
    const errors = [
      ExtractorError.invalidLink(),
      ExtractorError.unavailable(),
      ExtractorError.noMedia(),
      ExtractorError.network(new Error("timeout")),
      ExtractorError.blocked("HTTP 403", "Douyin"),
      ExtractorError.verification("TikTok"),
      ExtractorError.parse("missing itemStruct", "TikTok"),
    ];
    for (const err of errors) {
      assert.equal(
        VIETNAMESE_RE.test(err.message || ""),
        false,
        `ExtractorError message contains Vietnamese: ${err.message}`
      );
    }
    assert.equal(ErrorInfo.fromError(ExtractorError.blocked("403", "Douyin")).kind, ErrorKind.BLOCKED);
    assert.equal(ErrorInfo.fromError(new Error("boom")).kind, ErrorKind.UNKNOWN);
  });

  it("every t(lang, 'key') referenced in src/ exists in both VI_STRINGS and EN_STRINGS", () => {
    const srcDir = path.join(ROOT, "src");
    const files = walkFiles(srcDir, [".js", ".mjs"]);
    const missing = [];
    const callRe = /\bt\s*\(\s*[^,]+,\s*["']([a-zA-Z0-9_.-]+)["']/g;

    for (const file of files) {
      const text = fs.readFileSync(file, "utf8");
      let m;
      while ((m = callRe.exec(text)) !== null) {
        const key = m[1];
        if (!(key in VI_STRINGS) || !(key in EN_STRINGS)) {
          missing.push(`${path.relative(ROOT, file)} -> ${key}`);
        }
      }
    }
    assert.deepEqual(missing, [], `Missing i18n keys referenced in src/:\n${missing.join("\n")}`);

    const sampleKey = Object.keys(EN_STRINGS)[0];
    assert.equal(t(AppLanguage.EN, sampleKey), EN_STRINGS[sampleKey]);
  });
});

describe("LogRedactor & LogFormat", () => {
  it("redacts cookies, authorization headers, sensitive tokens, and URL query strings", () => {
    const raw =
      "Cookie: sessionid=secret123; ttwid=abc999 Authorization: Bearer tok_xyz " +
      "https://www.tiktok.com/api/item/detail?itemId=123&msToken=SECRET_MS&X-Bogus=BOGUS123&a_bogus=ABOGUS";
    const redacted = LogRedactor.redact(raw);

    assert.equal(redacted.includes("secret123"), false, `sessionid leaked: ${redacted}`);
    assert.equal(redacted.includes("abc999"), false, `ttwid leaked: ${redacted}`);
    assert.equal(redacted.includes("tok_xyz"), false, `bearer token leaked: ${redacted}`);
    assert.equal(redacted.includes("SECRET_MS"), false, `msToken leaked: ${redacted}`);
    assert.equal(redacted.includes("BOGUS123"), false, `X-Bogus leaked: ${redacted}`);
    assert.equal(redacted.includes("ABOGUS"), false, `a_bogus leaked: ${redacted}`);
  });

  it("truncates overly long log lines at 600 chars", () => {
    const longText = "a".repeat(1200);
    const redacted = LogRedactor.redact(longText);
    assert.ok(redacted.length <= 610, `expected truncated length <= 610, got ${redacted.length}`);
  });

  it("formats and filters log entries", () => {
    const entries = [
      { time: Date.UTC(2026, 0, 1, 12, 30, 45), level: LogLevel.INFO, tag: "SW", message: "started" },
      { time: Date.UTC(2026, 0, 1, 12, 31, 0), level: LogLevel.ERROR, tag: "DL", message: "failed" },
    ];
    assert.equal(LogFormat.filter(entries, LogLevel.ERROR).length, 1);
    assert.equal(LogFormat.filter(entries, null).length, 2);
    const line = LogFormat.line(entries[0]);
    assert.ok(line.includes("[Info]") && line.includes("SW") && line.includes("started"));
    const txt = LogFormat.toText(entries, "Fast Snap Tik");
    assert.ok(txt.includes("Fast Snap Tik") && txt.includes("[Error]") && txt.includes("failed"));
  });
});

describe("ChangelogParser", () => {
  it("parses version headers, versionCode, and multi-line bullets", () => {
    const md = [
      "# Changelog",
      "",
      "## 1.1.0 (versionCode 2)",
      "- Added feature A",
      "  with continuation line",
      "- Fixed bug B",
      "",
      "## 1.0.0 (versionCode 1)",
      "- Initial release",
    ].join("\n");

    const parsed = ChangelogParser.parse(md);
    assert.equal(parsed.length, 2);
    assert.equal(parsed[0].versionName, "1.1.0");
    assert.equal(parsed[0].versionCode, 2);
    assert.deepEqual(parsed[0].items, ["Added feature A with continuation line", "Fixed bug B"]);
    assert.equal(parsed[1].versionName, "1.0.0");
    assert.equal(parsed[1].versionCode, 1);
    assert.deepEqual(parsed[1].items, ["Initial release"]);
  });
});
