export const LogLevel = Object.freeze({
  INFO: "INFO",
  WARN: "WARN",
  ERROR: "ERROR",
});

const LEVEL_LABELS = Object.freeze({
  [LogLevel.INFO]: "Info",
  [LogLevel.WARN]: "Warning",
  [LogLevel.ERROR]: "Error",
});

const MAX_LENGTH = 600;
const URL_TAIL_REGEX = /(https?:\/\/[^\s?#]+)[?#]\S*/g;
const HEADER_REGEX = /\b(cookie|set-cookie|authorization)\b\s*[:=][^\n]*/gi;
const TOKEN_REGEX =
  /\b(ttwid|mstoken|x-bogus|a_bogus|sessionid|sid_tt|odin_tt|tt_chain_token|__ac_nonce|__ac_signature)\b\s*[:=]\s*[^\s;,&]+/gi;

function pad2(n) {
  return n < 10 ? `0${n}` : String(n);
}

/** Masks sensitive tokens, headers, and URL query strings before logging, truncating at 600 chars. */
export const LogRedactor = Object.freeze({
  redact(text) {
    let out = String(text ?? "");
    out = out.replace(URL_TAIL_REGEX, "$1?…");
    out = out.replace(HEADER_REGEX, "$1: ***");
    out = out.replace(TOKEN_REGEX, "$1=***");
    return out.length > MAX_LENGTH ? `${out.slice(0, MAX_LENGTH)}…` : out;
  },
});

export const LogFormat = Object.freeze({
  time(ms) {
    const d = new Date(Number(ms) || 0);
    return (
      `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()} ` +
      `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`
    );
  },

  line(entry) {
    const label = LEVEL_LABELS[entry?.level] ?? String(entry?.level ?? "Info");
    const tag = entry?.tag ?? "";
    const message = entry?.message ?? "";
    return `${LogFormat.time(entry?.time)} [${label}] ${tag}: ${message}`;
  },

  filter(entries, level) {
    const list = Array.isArray(entries) ? entries : [];
    if (level === null || level === undefined || level === "") return list;
    return list.filter((e) => e && e.level === level);
  },

  toText(entries, header = "") {
    const list = Array.isArray(entries) ? entries : [];
    const lines = [header, ""];
    for (const entry of list) {
      lines.push(LogFormat.line(entry));
    }
    return `${lines.join("\n")}\n`;
  },
});
