export const ErrorKind = Object.freeze({
  INVALID_LINK: "INVALID_LINK",
  UNAVAILABLE: "UNAVAILABLE",
  NO_MEDIA: "NO_MEDIA",
  NETWORK: "NETWORK",
  BLOCKED: "BLOCKED",
  VERIFICATION: "VERIFICATION",
  PARSE: "PARSE",
  UNKNOWN: "UNKNOWN",
});

const KNOWN_KINDS = new Set(Object.values(ErrorKind));

/**
 * Extraction errors carry English technical messages only; the UI localizes them via ErrorInfo.
 */
export class ExtractorError extends Error {
  constructor(kind, message, { site = "", detail = "", cause = undefined } = {}) {
    super(message, cause !== undefined ? { cause } : undefined);
    this.name = "ExtractorError";
    this.kind = kind;
    this.site = site || "";
    this.detail = detail || "";
  }

  static invalidLink() {
    return new ExtractorError(
      ErrorKind.INVALID_LINK,
      "Invalid link or not a TikTok/Douyin link."
    );
  }

  static unavailable() {
    return new ExtractorError(
      ErrorKind.UNAVAILABLE,
      "The video is private, deleted, or unavailable in your region."
    );
  }

  static noMedia() {
    return new ExtractorError(
      ErrorKind.NO_MEDIA,
      "This post has no video or photos to download."
    );
  }

  static network(cause) {
    return new ExtractorError(
      ErrorKind.NETWORK,
      "Network connection lost or interrupted.",
      { cause }
    );
  }

  static blocked(detail = null, site = "TikTok") {
    const cleanSite = site || "TikTok";
    const cleanDetail = detail ? String(detail) : "";
    const suffix = cleanDetail ? ` [${cleanDetail}]` : "";
    return new ExtractorError(
      ErrorKind.BLOCKED,
      `${cleanSite} is blocking the request. Try again in a few minutes or change network.${suffix}`,
      { site: cleanSite, detail: cleanDetail }
    );
  }

  static verification(site = "TikTok") {
    const cleanSite = site || "TikTok";
    return new ExtractorError(
      ErrorKind.VERIFICATION,
      `${cleanSite} requires verification. Open the ${cleanSite} page in a tab, complete the check, then try again.`,
      { site: cleanSite }
    );
  }

  static parse(detail, site = "TikTok") {
    const cleanSite = site || "TikTok";
    const cleanDetail = detail ? String(detail) : "unknown structure";
    return new ExtractorError(
      ErrorKind.PARSE,
      `Could not read data from ${cleanSite} (${cleanDetail}). The page structure may have changed; the extractor needs an update.`,
      { site: cleanSite, detail: cleanDetail }
    );
  }
}

export const ErrorInfo = Object.freeze({
  INVALID_LINK: Object.freeze({
    kind: ErrorKind.INVALID_LINK,
    site: "",
    detail: "",
  }),

  fromError(err) {
    if (err instanceof ExtractorError) {
      if (err.kind === ErrorKind.INVALID_LINK) return ErrorInfo.INVALID_LINK;
      return {
        kind: err.kind,
        site: err.site || "",
        detail: err.detail || "",
      };
    }
    if (err && typeof err === "object" && typeof err.kind === "string" && KNOWN_KINDS.has(err.kind)) {
      if (err.kind === ErrorKind.INVALID_LINK) return ErrorInfo.INVALID_LINK;
      return {
        kind: err.kind,
        site: typeof err.site === "string" ? err.site : "",
        detail: typeof err.detail === "string" ? err.detail : "",
      };
    }
    const detail =
      err instanceof Error
        ? `${err.name}: ${err.message}`
        : String(err ?? "");
    return {
      kind: ErrorKind.UNKNOWN,
      site: "",
      detail,
    };
  },
});
