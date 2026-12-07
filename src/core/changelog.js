const HEADER_REGEX = /^##\s+(\S+)\s+\(versionCode\s+(\d+)\)\s*$/;

/**
 * Parses changelog markdown assets with entries of the form:
 *   ## 1.0.0 (versionCode 1)
 *   - One item; wrapped lines continue with two leading spaces.
 */
export const ChangelogParser = Object.freeze({
  parse(text) {
    if (typeof text !== "string" || !text) return [];
    const out = [];
    let currentName = null;
    let currentCode = 0;
    let items = [];

    const flush = () => {
      if (currentName !== null) {
        out.push({
          versionName: currentName,
          versionCode: currentCode,
          items: items.slice(),
        });
      }
    };

    const lines = text.split(/\r?\n/);
    for (const raw of lines) {
      const line = raw.replace(/\s+$/, "");
      const header = HEADER_REGEX.exec(line);
      if (header) {
        flush();
        currentName = header[1];
        currentCode = Number.parseInt(header[2], 10);
        items = [];
        continue;
      }
      if (currentName === null) continue;
      if (line.startsWith("- ")) {
        items.push(line.slice(2).trim());
      } else if (line.startsWith("  ") && line.trim().length > 0 && items.length > 0) {
        items[items.length - 1] = `${items[items.length - 1]} ${line.trim()}`;
      }
    }
    flush();
    return out;
  },
});
