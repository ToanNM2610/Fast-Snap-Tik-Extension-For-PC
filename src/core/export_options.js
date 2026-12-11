export const MediaKind = Object.freeze({
  VIDEO: "VIDEO",
  AUDIO: "AUDIO",
  IMAGE: "IMAGE",
});

const IMAGE_PREFIX = "image_";
const CLIP_PREFIX = "clip_";
const SELECTION_PREFIX = "images_";
const TOLERANCE = 40;
const POSITIVE_INT_REGEX = /^\d+$/;

const SPECS = Object.freeze([
  Object.freeze({
    id: "video_720",
    title: "MP4 720p",
    kind: MediaKind.VIDEO,
    targetShortSide: 720,
    missingReason: "This video has no 720p version.",
  }),
  Object.freeze({
    id: "video_1080",
    title: "MP4 1080p",
    kind: MediaKind.VIDEO,
    targetShortSide: 1080,
    missingReason: "This video has no 1080p version.",
  }),
  Object.freeze({
    id: "video_max",
    title: "MP4 maximum resolution",
    kind: MediaKind.VIDEO,
    targetShortSide: null,
    missingReason: "No usable video stream found.",
  }),
  Object.freeze({
    id: "audio",
    title: "Extract audio",
    kind: MediaKind.AUDIO,
    targetShortSide: null,
    missingReason: "This video has no audio to extract.",
  }),
]);

function parsePositiveInt(text) {
  if (!POSITIVE_INT_REGEX.test(text)) return null;
  const num = Number(text);
  return Number.isSafeInteger(num) && num >= 1 ? num : null;
}

function shortSideOf(format) {
  if (typeof format?.shortSide === "number") return format.shortSide;
  const w = Number(format?.width) || 0;
  const h = Number(format?.height) || 0;
  return Math.min(w, h);
}

function isHevcOf(format) {
  if (typeof format?.isHevc === "boolean") return format.isHevc;
  const codec = typeof format?.codec === "string" ? format.codec.toLowerCase() : "";
  return codec.includes("bytevc1") || codec.includes("265") || codec.includes("hevc");
}

function pickVideo(spec, formats) {
  const usable = (Array.isArray(formats) ? formats : []).filter(
    (f) => f && Array.isArray(f.urls) && f.urls.length > 0
  );
  if (usable.length === 0) return null;

  if (spec.targetShortSide !== null) {
    const matching = usable.filter(
      (f) => Math.abs(shortSideOf(f) - spec.targetShortSide) <= TOLERANCE
    );
    if (matching.length === 0) return null;
    matching.sort((a, b) => {
      const hevcDiff = (isHevcOf(a) ? 1 : 0) - (isHevcOf(b) ? 1 : 0);
      if (hevcDiff !== 0) return hevcDiff;
      return (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0);
    });
    return matching[0];
  }

  const ordered = usable.slice().sort((a, b) => {
    const sideDiff = shortSideOf(b) - shortSideOf(a);
    if (sideDiff !== 0) return sideDiff;
    const hevcDiff = (isHevcOf(a) ? 1 : 0) - (isHevcOf(b) ? 1 : 0);
    if (hevcDiff !== 0) return hevcDiff;
    return (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0);
  });
  return ordered[0];
}

function audioMedia(info) {
  if (typeof info?.audioUrl === "string" && info.audioUrl.trim()) {
    return {
      urls: [info.audioUrl.trim()],
      quality: null,
      resolution: null,
      sizeBytes: null,
      audioFromVideo: false,
    };
  }
  return null;
}

function resolveSpec(spec, info) {
  let media = null;
  if (spec.kind === MediaKind.AUDIO) {
    media = audioMedia(info);
  } else if (spec.kind === MediaKind.VIDEO) {
    const picked = pickVideo(spec, info?.videoFormats);
    if (picked) {
      const shortSide = shortSideOf(picked);
      const w = Number(picked.width) || 0;
      const h = Number(picked.height) || 0;
      media = {
        urls: picked.urls.slice(),
        quality: shortSide > 0 ? `${shortSide}p` : null,
        resolution: w > 0 && h > 0 ? `${w}x${h}` : null,
        sizeBytes: typeof picked.sizeBytes === "number" && picked.sizeBytes > 0 ? picked.sizeBytes : null,
        isHevc: isHevcOf(picked),
        audioFromVideo: false,
      };
    }
  }

  const title =
    spec.id === ExportOptions.VIDEO_MAX && media?.quality
      ? `MP4 maximum (${media.quality})`
      : spec.title;

  return {
    id: spec.id,
    title,
    kind: spec.kind,
    media,
    disabledReason: media === null ? spec.missingReason : null,
    enabled: media !== null,
  };
}

function imageOptions(info) {
  const images = Array.isArray(info?.images) ? info.images : [];
  const each = images.map((image, index) => {
    const w = Number(image?.width) || 0;
    const h = Number(image?.height) || 0;
    return {
      id: ExportOptions.imageId(index),
      title: `Photo ${index + 1}`,
      kind: MediaKind.IMAGE,
      media: {
        urls: Array.isArray(image?.urls) ? image.urls.slice() : [],
        quality: null,
        resolution: w > 0 && h > 0 ? `${w}x${h}` : null,
        sizeBytes: null,
        audioFromVideo: false,
      },
      disabledReason: null,
      enabled: true,
    };
  });

  const allUrls = images
    .map((img) => (Array.isArray(img?.urls) && img.urls.length > 0 ? img.urls[0] : null))
    .filter(Boolean);

  const allOption = {
    id: ExportOptions.IMAGE_ALL,
    title: `Download all (${images.length} photos)`,
    kind: MediaKind.IMAGE,
    media: {
      urls: allUrls,
      quality: null,
      resolution: null,
      sizeBytes: null,
      audioFromVideo: false,
    },
    disabledReason: null,
    enabled: true,
  };

  return [allOption, ...each];
}

function clipOptions(info) {
  const images = Array.isArray(info?.images) ? info.images : [];
  const out = [];
  images.forEach((image, index) => {
    const clips = Array.isArray(image?.clipUrls) ? image.clipUrls : [];
    if (clips.length === 0) return;
    out.push({
      id: ExportOptions.clipId(index),
      title: `Live photo ${index + 1}`,
      kind: MediaKind.VIDEO,
      media: {
        urls: clips.slice(),
        quality: null,
        resolution: null,
        sizeBytes: null,
        audioFromVideo: false,
      },
      disabledReason: null,
      enabled: true,
    });
  });
  return out;
}

export const ExportOptions = Object.freeze({
  VIDEO_720: "video_720",
  VIDEO_1080: "video_1080",
  VIDEO_MAX: "video_max",
  AUDIO: "audio",
  IMAGE_ALL: "image_all",

  imageId(index) {
    return `${IMAGE_PREFIX}${index + 1}`;
  },

  imageIndex(id) {
    if (typeof id !== "string" || !id.startsWith(IMAGE_PREFIX) || id === ExportOptions.IMAGE_ALL) {
      return null;
    }
    const number = parsePositiveInt(id.slice(IMAGE_PREFIX.length));
    return number === null ? null : number - 1;
  },

  clipId(index) {
    return `${CLIP_PREFIX}${index + 1}`;
  },

  clipIndex(id) {
    if (typeof id !== "string" || !id.startsWith(CLIP_PREFIX)) return null;
    const number = parsePositiveInt(id.slice(CLIP_PREFIX.length));
    return number === null ? null : number - 1;
  },

  selectionId(indices) {
    const ordered = Array.from(new Set(indices)).sort((a, b) => a - b);
    return SELECTION_PREFIX + ordered.map((i) => String(i + 1)).join("_");
  },

  imageSelection(id) {
    if (typeof id !== "string" || !id.startsWith(SELECTION_PREFIX)) return null;
    const rest = id.slice(SELECTION_PREFIX.length);
    if (!rest) return null;
    const parts = rest.split("_");
    const out = [];
    for (const part of parts) {
      const num = parsePositiveInt(part);
      if (num === null) return null;
      out.push(num - 1);
    }
    return Array.from(new Set(out)).sort((a, b) => a - b);
  },

  isImageOption(id) {
    if (typeof id !== "string") return false;
    return (
      id.startsWith(IMAGE_PREFIX) ||
      ExportOptions.clipIndex(id) !== null ||
      ExportOptions.imageSelection(id) !== null
    );
  },

  /**
   * Picks the cheapest video stream (smallest known size, then lowest bitrate, then fewest pixels).
   */
  pickAudioSource(formats) {
    const usable = (Array.isArray(formats) ? formats : []).filter(
      (f) => f && Array.isArray(f.urls) && f.urls.length > 0
    );
    if (usable.length === 0) return null;

    let best = usable[0];
    for (let i = 1; i < usable.length; i++) {
      const cand = usable[i];
      const aSize = typeof cand.sizeBytes === "number" ? cand.sizeBytes : Infinity;
      const bSize = typeof best.sizeBytes === "number" ? best.sizeBytes : Infinity;
      if (aSize !== bSize) {
        if (aSize < bSize) best = cand;
        continue;
      }
      const aRate = Number(cand.bitrate) > 0 ? Number(cand.bitrate) : Infinity;
      const bRate = Number(best.bitrate) > 0 ? Number(best.bitrate) : Infinity;
      if (aRate !== bRate) {
        if (aRate < bRate) best = cand;
        continue;
      }
      const aPixels = (Number(cand.width) || 0) * (Number(cand.height) || 0);
      const bPixels = (Number(best.width) || 0) * (Number(best.height) || 0);
      if (aPixels < bPixels) best = cand;
    }
    return best;
  },

  build(info) {
    const isPhotoPost = Array.isArray(info?.images) && info.images.length > 0;
    if (isPhotoPost) {
      const extra = SPECS.map((spec) => resolveSpec(spec, info)).filter((opt) => opt.enabled);
      return [...imageOptions(info), ...clipOptions(info), ...extra];
    }
    return SPECS.map((spec) => resolveSpec(spec, info));
  },
});
