import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { MediaKind, ExportOptions } from "../src/core/export_options.js";

function fmt(width, height, codec, bitrate, sizeBytes = null, url = null) {
  return {
    urls: [url ?? `https://cdn/${width}-${height}-${codec ?? "none"}`],
    width,
    height,
    codec,
    bitrate,
    sizeBytes,
  };
}

function videoInfo(videoFormats, audioUrl = null, images = []) {
  return {
    id: "1",
    title: "Test title",
    author: "tester",
    durationSec: 12,
    posterUrl: null,
    videoFormats,
    audioUrl,
    requestHeaders: {},
    images,
  };
}

function photoInfo(count) {
  const images = [];
  for (let i = 1; i <= count; i++) {
    images.push({
      urls: [`https://img.example.com/${i}.jpg`],
      width: 100 * i,
      height: 200 * i,
      clipUrls: [],
    });
  }
  return videoInfo([], null, images);
}

const FULL_VIDEO = videoInfo(
  [
    fmt(540, 960, "h264", 800),
    fmt(576, 1024, "h264", 900),
    fmt(720, 1280, "h264", 1500),
    fmt(720, 1280, "bytevc1", 1200),
    fmt(1080, 1920, "bytevc1", 2000),
    fmt(1080, 1920, "h264", 2500),
  ],
  "https://cdn/audio.mp3"
);

describe("ExportOptions", () => {
  describe("Video options, tolerance 40, and H.264 > HEVC priority", () => {
    it("offers the four expected options for a video post", () => {
      const options = ExportOptions.build(FULL_VIDEO);
      assert.deepEqual(
        options.map((o) => o.id),
        ["video_720", "video_1080", "video_max", "audio"]
      );
      assert.equal(options[1].media.isHevc, false);

      const hevc4k = ExportOptions.build(
        videoInfo([fmt(1920, 1080, "h264", 2000), fmt(3840, 2160, "bytevc1", 2500)])
      );
      const maxOpt = hevc4k.find((o) => o.id === ExportOptions.VIDEO_MAX);
      assert.equal(maxOpt.media.isHevc, true);
      assert.equal(maxOpt.media.quality, "2160p");
    });

    it("prefers H.264 over HEVC at the same resolution and picks highest bitrate", () => {
      const byId = Object.fromEntries(ExportOptions.build(FULL_VIDEO).map((o) => [o.id, o]));
      assert.ok(byId[ExportOptions.VIDEO_720].media.urls[0].endsWith("h264"));
      assert.ok(byId[ExportOptions.VIDEO_1080].media.urls[0].endsWith("h264"));
      assert.equal(byId[ExportOptions.VIDEO_1080].media.resolution, "1080x1920");
      assert.equal(byId[ExportOptions.VIDEO_MAX].media.quality, "1080p");

      const higherBitrate = videoInfo([
        fmt(720, 1280, "h264", 1000, null, "https://cdn/low"),
        fmt(720, 1280, "h264", 2400, null, "https://cdn/high"),
        fmt(720, 1280, "hevc", 5000, null, "https://cdn/hevc"),
      ]);
      const opt720 = ExportOptions.build(higherBitrate).find((o) => o.id === ExportOptions.VIDEO_720);
      assert.equal(opt720.media.urls[0], "https://cdn/high");
    });

    it("applies tolerance of 40 pixels around 720p and 1080p", () => {
      const within720Low = ExportOptions.build(videoInfo([fmt(680, 1200, "h264", 1000)]));
      assert.equal(within720Low.find((o) => o.id === ExportOptions.VIDEO_720).enabled, true);

      const within720High = ExportOptions.build(videoInfo([fmt(760, 1350, "h264", 1000)]));
      assert.equal(within720High.find((o) => o.id === ExportOptions.VIDEO_720).enabled, true);

      const outside720 = ExportOptions.build(videoInfo([fmt(679, 1200, "h264", 1000)]));
      assert.equal(outside720.find((o) => o.id === ExportOptions.VIDEO_720).enabled, false);

      const within1080 = ExportOptions.build(videoInfo([fmt(1040, 1850, "h264", 2000)]));
      assert.equal(within1080.find((o) => o.id === ExportOptions.VIDEO_1080).enabled, true);

      const outside1080 = ExportOptions.build(videoInfo([fmt(1039, 1850, "h264", 2000)]));
      assert.equal(outside1080.find((o) => o.id === ExportOptions.VIDEO_1080).enabled, false);
    });

    it("classifies landscape video by short side", () => {
      const options = ExportOptions.build(videoInfo([fmt(1280, 720, "h264", 1200)]));
      assert.equal(options.find((o) => o.id === ExportOptions.VIDEO_720).enabled, true);
    });

    it("feeds unknown 0x0 resolution only to Max without quality label", () => {
      const byId = Object.fromEntries(
        ExportOptions.build(videoInfo([fmt(0, 0, null, 0)])).map((o) => [o.id, o])
      );
      assert.equal(byId[ExportOptions.VIDEO_MAX].enabled, true);
      assert.equal(byId[ExportOptions.VIDEO_MAX].media.quality, null);
      assert.equal(byId[ExportOptions.VIDEO_720].enabled, false);
      assert.ok(byId[ExportOptions.VIDEO_720].disabledReason);
    });

    it("prefers higher resolution over codec for Max", () => {
      const max = ExportOptions.build(
        videoInfo([fmt(720, 1280, "h264", 1500), fmt(1080, 1920, "bytevc1", 2000)])
      ).find((o) => o.id === ExportOptions.VIDEO_MAX);
      assert.equal(max.media.quality, "1080p");
    });

    it("handles audio option directly from audioUrl and disables when absent", () => {
      const withAudio = ExportOptions.build(FULL_VIDEO).find((o) => o.id === ExportOptions.AUDIO);
      assert.equal(withAudio.enabled, true);
      assert.equal(withAudio.kind, MediaKind.AUDIO);
      assert.deepEqual(withAudio.media.urls, ["https://cdn/audio.mp3"]);
      assert.equal(withAudio.media.audioFromVideo, false);

      const noAudio = ExportOptions.build(videoInfo([fmt(720, 1280, "h264", 1000)], null)).find(
        (o) => o.id === ExportOptions.AUDIO
      );
      assert.equal(noAudio.enabled, false);
      assert.ok(noAudio.disabledReason);
    });

    it("pickAudioSource picks smallest known size, then lowest bitrate", () => {
      const f = (url, w, bitrate, size) => fmt(w, w * 2, "h264", bitrate, size, url);
      assert.deepEqual(
        ExportOptions.pickAudioSource([f("a", 720, 1000, 5_000_000), f("b", 540, 800, 3_000_000)]).urls,
        ["b"]
      );
      assert.deepEqual(
        ExportOptions.pickAudioSource([f("hi", 720, 2000, null), f("lo", 720, 600, null)]).urls,
        ["lo"]
      );
      assert.deepEqual(
        ExportOptions.pickAudioSource([f("unsized", 540, 500, null), f("sized", 1080, 3000, 1_000_000)]).urls,
        ["sized"]
      );
      assert.equal(ExportOptions.pickAudioSource([]), null);
      assert.equal(
        ExportOptions.pickAudioSource([{ urls: [], width: 720, height: 1280, codec: null, bitrate: 1, sizeBytes: null }]),
        null
      );
    });
  });

  describe("Photo posts, selection IDs, live photos, and extra options", () => {
    it("builds image_all then per-image options for photo posts", () => {
      const options = ExportOptions.build(photoInfo(3));
      assert.deepEqual(
        options.map((o) => o.id),
        ["image_all", "image_1", "image_2", "image_3"]
      );
      assert.ok(options.every((o) => o.enabled && o.kind === MediaKind.IMAGE));
      assert.equal(options[1].media.resolution, "100x200");
    });

    it("round-trips image IDs and rejects invalid values", () => {
      assert.equal(ExportOptions.imageId(0), "image_1");
      assert.equal(ExportOptions.imageIndex("image_1"), 0);
      assert.equal(ExportOptions.imageIndex("image_12"), 11);
      assert.equal(ExportOptions.imageIndex("image_all"), null);
      assert.equal(ExportOptions.imageIndex("image_0"), null);
      assert.equal(ExportOptions.imageIndex("video_max"), null);
      assert.equal(ExportOptions.isImageOption("image_all"), true);
      assert.equal(ExportOptions.isImageOption("audio"), false);
    });

    it("round-trips images_1_3 selections and rejects invalid selection IDs", () => {
      assert.equal(ExportOptions.selectionId([2, 0, 2]), "images_1_3");
      assert.deepEqual(ExportOptions.imageSelection("images_1_3"), [0, 2]);
      assert.deepEqual(ExportOptions.imageSelection("images_10_2_1_2"), [0, 1, 9]);
      assert.deepEqual(ExportOptions.imageSelection(ExportOptions.selectionId([4])), [4]);

      for (const bad of [
        "images_",
        "images_0",
        "images_a",
        "images_1__2",
        "images_-1",
        "image_1",
        "image_all",
        "clip_1",
        "audio",
      ]) {
        assert.equal(ExportOptions.imageSelection(bad), null, `'${bad}' must be rejected`);
      }
    });

    it("creates clip_N options for Douyin live photos", () => {
      const liveInfo = videoInfo([], null, [
        { urls: ["https://i/1.jpg"], width: 100, height: 200, clipUrls: [] },
        { urls: ["https://i/2.jpg"], width: 100, height: 200, clipUrls: ["https://cdn/clip2.mp4"] },
        { urls: ["https://i/3.jpg"], width: 100, height: 200, clipUrls: ["https://cdn/clip3.mp4"] },
      ]);
      const clips = ExportOptions.build(liveInfo).filter((o) => ExportOptions.clipIndex(o.id) !== null);
      assert.deepEqual(
        clips.map((c) => c.id),
        ["clip_2", "clip_3"]
      );
      assert.ok(clips.every((c) => c.kind === MediaKind.VIDEO && c.enabled));
      assert.deepEqual(clips[0].media.urls, ["https://cdn/clip2.mp4"]);

      assert.equal(ExportOptions.isImageOption("images_2_3"), true);
      assert.equal(ExportOptions.isImageOption("clip_1"), true);
      assert.equal(ExportOptions.isImageOption("clip_x"), false);
      assert.equal(ExportOptions.clipIndex("clip_1"), 0);
      assert.equal(ExportOptions.clipId(2), "clip_3");
      assert.equal(ExportOptions.clipIndex("clip_0"), null);
      assert.equal(ExportOptions.clipIndex("image_1"), null);
    });

    it("offers extra video and audio options on a photo post only when available", () => {
      const withVideoAndAudio = videoInfo(
        [fmt(720, 1280, "h264", 900)],
        "https://cdn/m.mp3",
        [{ urls: ["https://i/1.jpg"], width: 100, height: 100, clipUrls: [] }]
      );
      const ids = ExportOptions.build(withVideoAndAudio).map((o) => o.id);
      for (const expected of ["image_all", "image_1", "video_720", "video_max", "audio"]) {
        assert.ok(ids.includes(expected), `expected ${expected} in ${ids}`);
      }
      assert.equal(ids.includes("video_1080"), false, "disabled video_1080 must not clutter photo post");
    });
  });
});
