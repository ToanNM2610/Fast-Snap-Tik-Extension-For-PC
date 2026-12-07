import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { TikTokPageParser } from "../src/core/tiktok_parser.js";
import { ErrorKind, ErrorInfo } from "../src/core/error_info.js";

function wrapHtml(jsonObj, title = "TikTok") {
  return `<!doctype html><html><head><title>${title}</title></head><body><script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify(
    jsonObj
  )}</script></body></html>`;
}

describe("TikTokPageParser", () => {
  it("parses desktop webapp.video-detail HTML and formats", () => {
    const payload = {
      __DEFAULT_SCOPE__: {
        "webapp.video-detail": {
          itemInfo: {
            itemStruct: {
              id: "7300000000000000001",
              desc: "Desktop demo video",
              author: { uniqueId: "stone_dev", nickname: "Stone" },
              video: {
                duration: 18,
                originCover: "https://p16.tiktokcdn.com/cover.jpg",
                bitrateInfo: [
                  {
                    CodecType: "h264",
                    Bitrate: 1600000,
                    PlayAddr: {
                      Width: 720,
                      Height: 1280,
                      DataSize: 3200000,
                      UrlList: ["https://v16.tiktokcdn.com/720.mp4"],
                    },
                  },
                  {
                    CodecType: "bytevc1",
                    Bitrate: 2200000,
                    PlayAddr: {
                      Width: 1080,
                      Height: 1920,
                      DataSize: 4500000,
                      UrlList: ["https://v16.tiktokcdn.com/1080.mp4"],
                    },
                  },
                ],
              },
              music: { playUrl: "https://sf16.tiktokcdn.com/sound.mp3" },
            },
          },
        },
      },
    };

    const html = wrapHtml(payload);
    const info = TikTokPageParser.parseHtml(html, "fallback", "https://www.tiktok.com/@stone_dev/video/7300000000000000001");
    assert.equal(info.id, "7300000000000000001");
    assert.equal(info.title, "Desktop demo video");
    assert.equal(info.author, "stone_dev");
    assert.equal(info.durationSec, 18);
    assert.equal(info.posterUrl, "https://p16.tiktokcdn.com/cover.jpg");
    assert.equal(info.audioUrl, "https://sf16.tiktokcdn.com/sound.mp3");
    assert.equal(info.videoFormats.length, 2);
    assert.equal(info.videoFormats[0].width, 720);
    assert.equal(info.videoFormats[0].codec, "h264");
    assert.equal(info.videoFormats[1].sizeBytes, 4500000);
  });

  it("parses mobile webapp.reflow.video.detail with playAddr fallback", () => {
    const payload = {
      __DEFAULT_SCOPE__: {
        "webapp.reflow.video.detail": {
          itemInfo: {
            itemStruct: {
              id: "7300000000000000002",
              desc: "Mobile reflow video",
              author: { nickname: "MobileCreator" },
              video: {
                duration: 9,
                width: 576,
                height: 1024,
                bitrate: 900000,
                cover: "https://p16.tiktokcdn.com/mcover.jpg",
                playAddr: "https://v16.tiktokcdn.com/mobile.mp4",
              },
            },
          },
        },
      },
    };

    const info = TikTokPageParser.parseJson(JSON.stringify(payload), "7300000000000000002");
    assert.equal(info.id, "7300000000000000002");
    assert.equal(info.author, "MobileCreator");
    assert.equal(info.videoFormats.length, 1);
    assert.deepEqual(info.videoFormats[0].urls, ["https://v16.tiktokcdn.com/mobile.mp4"]);
    assert.equal(info.videoFormats[0].width, 576);
  });

  it("parses photo posts and upgrades http:// image URLs to https://", () => {
    const payload = {
      __DEFAULT_SCOPE__: {
        "webapp.video-detail": {
          itemInfo: {
            itemStruct: {
              id: "7300000000000000003",
              desc: "Photo carousel",
              author: { uniqueId: "photo_user" },
              imagePost: {
                images: [
                  {
                    imageWidth: 1080,
                    imageHeight: 1440,
                    imageURL: {
                      urlList: [
                        "http://p16.tiktokcdn.com/photo1.jpeg",
                        "https://p19.tiktokcdn.com/photo1-alt.jpeg",
                      ],
                    },
                  },
                  {
                    imageWidth: 1080,
                    imageHeight: 1440,
                    imageURL: {
                      urlList: ["http://p16.tiktokcdn.com/photo2.jpeg"],
                    },
                  },
                ],
              },
              music: { playUrl: "https://sf16.tiktokcdn.com/bg.mp3" },
            },
          },
        },
      },
    };

    const info = TikTokPageParser.parseJson(JSON.stringify(payload), "7300000000000000003");
    assert.equal(info.images.length, 2);
    assert.equal(info.images[0].urls[0], "https://p16.tiktokcdn.com/photo1.jpeg");
    assert.equal(info.images[1].urls[0], "https://p16.tiktokcdn.com/photo2.jpeg");
    assert.equal(info.images[0].width, 1080);
    assert.equal(info.posterUrl, "https://p16.tiktokcdn.com/photo1.jpeg");
  });

  it("throws Unavailable when statusCode != 0 and itemStruct is missing", () => {
    const payload = {
      __DEFAULT_SCOPE__: {
        "webapp.video-detail": {
          statusCode: 10204,
          statusMsg: "deleted",
        },
      },
    };

    assert.throws(
      () => TikTokPageParser.parseJson(JSON.stringify(payload), "123"),
      (err) => {
        assert.equal(ErrorInfo.fromError(err).kind, ErrorKind.UNAVAILABLE);
        return true;
      }
    );
  });

  it("throws Blocked when HTML is a captcha or verification page", () => {
    const captchaHtml =
      '<html><head><title>TikTok - Verify</title></head><body><div class="tiktok-verify-page">Please complete captcha</div></body></html>';
    assert.equal(TikTokPageParser.looksBlocked(captchaHtml), true);
    assert.equal(TikTokPageParser.pageTitle(captchaHtml), "TikTok - Verify");

    assert.throws(
      () => TikTokPageParser.parseHtml(captchaHtml, "123"),
      (err) => {
        const info = ErrorInfo.fromError(err);
        assert.equal(info.kind, ErrorKind.BLOCKED);
        return true;
      }
    );
  });

  it("throws Parse with diagnostic key names when video detail section is missing", () => {
    const payload = {
      __DEFAULT_SCOPE__: {
        "webapp.app-context": {},
        "seo.abtest": {},
      },
    };

    assert.throws(
      () =>
        TikTokPageParser.parseJson(
          JSON.stringify(payload),
          "123",
          "https://www.tiktok.com/@u/video/123"
        ),
      (err) => {
        const info = ErrorInfo.fromError(err);
        assert.equal(info.kind, ErrorKind.PARSE);
        assert.ok(
          info.detail.includes("webapp.app-context") && info.detail.includes("seo.abtest"),
          `expected key names in diagnostic detail, got: ${info.detail}`
        );
        return true;
      }
    );
  });

  it("throws NoMedia when itemStruct has neither images nor video formats", () => {
    const payload = {
      __DEFAULT_SCOPE__: {
        "webapp.video-detail": {
          itemInfo: {
            itemStruct: {
              id: "123",
              desc: "empty",
              author: { uniqueId: "u" },
            },
          },
        },
      },
    };

    assert.throws(
      () => TikTokPageParser.parseJson(JSON.stringify(payload), "123"),
      (err) => {
        assert.equal(ErrorInfo.fromError(err).kind, ErrorKind.NO_MEDIA);
        return true;
      }
    );
  });

  it("extracts rehydration JSON cleanly", () => {
    const html = wrapHtml({ hello: "world" });
    assert.equal(TikTokPageParser.extractRehydrationJson(html), '{"hello":"world"}');
    assert.equal(TikTokPageParser.extractRehydrationJson("<html><body>none</body></html>"), null);
  });
});
