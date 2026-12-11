import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DouyinUrls,
  MediaUrlSniffer,
  DouyinPageParser,
  DouyinOutcome,
} from "../src/core/douyin_parsing.js";
import { ErrorKind, ErrorInfo } from "../src/core/error_info.js";

const ID = "7000000000000000001";

describe("DouyinUrls", () => {
  it("canonicalizes modal_id links and strips query/fragment", () => {
    assert.equal(
      DouyinUrls.canonical("https://www.douyin.com/jingxuan?modal_id=7123456789&foo=1"),
      "https://www.douyin.com/video/7123456789"
    );
    assert.equal(
      DouyinUrls.canonical("https://www.douyin.com/video/7123456789?previous_page=share#top"),
      "https://www.douyin.com/video/7123456789"
    );
    assert.equal(
      DouyinUrls.canonical(
        "https://www.douyin.com/jingxuan/search/gemini%20singing?aid=c84196a4-cea6-47d9-a963-ab454bcb1c36&modal_id=7707492430681066752&type=general"
      ),
      "https://www.douyin.com/video/7707492430681066752"
    );
  });

  it("normalizes protocol, replaces /playwm/ with /play/, and drops blob:/javascript:", () => {
    assert.equal(
      DouyinUrls.normalize("//v26.douyinvod.com/abc/playwm/?a=1"),
      "https://v26.douyinvod.com/abc/play/?a=1"
    );
    assert.equal(
      DouyinUrls.normalize("http://v26.douyinvod.com/playwm/video.mp4"),
      "https://v26.douyinvod.com/play/video.mp4"
    );
    assert.equal(DouyinUrls.normalize("blob:https://www.douyin.com/uuid-123"), null);
    assert.equal(DouyinUrls.normalize("javascript:void(0)"), null);
    assert.equal(DouyinUrls.normalize("   "), null);
    assert.equal(DouyinUrls.normalize(null), null);
  });
});

describe("MediaUrlSniffer", () => {
  it("recognizes Douyin video stream URLs and ignores static/audio assets", () => {
    assert.equal(
      MediaUrlSniffer.isVideoRequest("https://v26-web.douyinvod.com/abc123/stream?a=1"),
      true
    );
    assert.equal(
      MediaUrlSniffer.isVideoRequest("https://cdn.example.com/item?mime_type=video_mp4&id=1"),
      true
    );
    assert.equal(
      MediaUrlSniffer.isVideoRequest("https://cdn.example.com/video/tos/cn/abc"),
      true
    );
    assert.equal(
      MediaUrlSniffer.isVideoRequest("https://cdn.example.com/clip.mp4"),
      true
    );

    assert.equal(
      MediaUrlSniffer.isVideoRequest("https://v26-web.douyinvod.com/static/app.js"),
      false
    );
    assert.equal(
      MediaUrlSniffer.isVideoRequest("https://v26-web.douyinvod.com/poster.webp"),
      false
    );
    assert.equal(
      MediaUrlSniffer.isVideoRequest("https://v26-web.douyinvod.com/audio/track?x=1"),
      false
    );
    assert.equal(
      MediaUrlSniffer.isVideoRequest("https://cdn.example.com/s?mime_type=audio_mp4"),
      false
    );
    assert.equal(MediaUrlSniffer.isVideoRequest("blob:https://www.douyin.com/123"), false);
  });
});

describe("DouyinPageParser", () => {
  it("parses RENDER_DATA camelCase JSON and never uses downloadAddr", () => {
    const renderData = {
      app: {
        videoDetail: {
          awemeId: ID,
          desc: "Render data demo",
          authorInfo: { nickname: "RenderAuthor" },
          video: {
            duration: 15000,
            bitRateList: [
              {
                width: 720,
                height: 1280,
                bitRate: 1200000,
                isH265: 0,
                playAddr: {
                  urlList: ["http://v26.douyinvod.com/playwm/720.mp4"],
                  dataSize: 2500000,
                },
              },
            ],
            downloadAddr: {
              urlList: ["https://wm.example.com/watermarked.mp4"],
            },
          },
          music: { playUrl: { urlList: ["https://sf.example.com/m.mp3"] } },
        },
      },
    };

    const info = DouyinPageParser.parse(renderData, ID);
    assert.ok(info);
    assert.equal(info.id, ID);
    assert.equal(info.title, "Render data demo");
    assert.equal(info.author, "RenderAuthor");
    assert.equal(info.durationSec, 15);
    assert.equal(info.audioUrl, "https://sf.example.com/m.mp3");
    assert.equal(info.videoFormats.length, 1);
    assert.equal(info.videoFormats[0].urls[0], "https://v26.douyinvod.com/play/720.mp4");
    const allUrls = info.videoFormats.flatMap((f) => f.urls);
    assert.equal(
      allUrls.some((u) => u.includes("wm.example.com")),
      false,
      "downloadAddr must never be included"
    );
  });

  it("parses _ROUTER_DATA and XHR aweme_detail while rejecting watermarked image/video fields", () => {
    const routerData = {
      loaderData: {
        "video_(id)/page": {
          videoInfoRes: {
            item_list: [
              {
                aweme_id: ID,
                desc: "Photo + watermarked fields",
                author: { nickname: "PhotoCreator" },
                image_post_info: {
                  images: [
                    {
                      display_image: {
                        url_list: ["https://p3.douyinpic.com/clean1.jpeg"],
                        width: 1080,
                        height: 1440,
                      },
                      owner_watermark_image: {
                        url_list: ["https://wm.douyinpic.com/watermarked1.jpeg"],
                      },
                      user_watermark_image: {
                        url_list: ["https://wm.douyinpic.com/user-wm1.jpeg"],
                      },
                      download_url_list: ["https://wm.douyinpic.com/dl-wm1.jpeg"],
                    },
                  ],
                },
              },
            ],
          },
        },
      },
    };

    const info = DouyinPageParser.parse(JSON.stringify(routerData), ID);
    assert.ok(info);
    assert.equal(info.images.length, 1);
    assert.deepEqual(info.images[0].urls, ["https://p3.douyinpic.com/clean1.jpeg"]);
    assert.equal(
      info.images.flatMap((i) => i.urls).some((u) => u.includes("wm.douyinpic.com")),
      false
    );
  });

  it("extracts live photo clipUrls choosing best quality and rejecting download_addr", () => {
    const livePost = {
      aweme_detail: {
        aweme_id: ID,
        desc: "live demo",
        author: { nickname: "someone" },
        image_post_info: {
          images: [
            {
              display_image: {
                url_list: ["https://p3.example.com/a.jpeg"],
                width: 1080,
                height: 1440,
              },
              video: {
                bit_rate: [
                  {
                    play_addr: { url_list: ["https://v.example.com/540.mp4"], width: 540, height: 960 },
                    bit_rate: 500000,
                  },
                  {
                    play_addr: { url_list: ["https://v.example.com/1080.mp4"], width: 1080, height: 1920 },
                    bit_rate: 2000000,
                  },
                ],
                download_addr: { url_list: ["https://wm.example.com/watermarked.mp4"] },
              },
            },
            {
              display_image: {
                url_list: ["https://p3.example.com/b.jpeg"],
                width: 1080,
                height: 1440,
              },
            },
          ],
        },
        music: { play_url: { url_list: ["https://sf.example.com/music.mp3"] } },
      },
    };

    const info = DouyinPageParser.parse(livePost, ID);
    assert.ok(info);
    assert.equal(info.images.length, 2);
    assert.deepEqual(info.images[0].clipUrls, ["https://v.example.com/1080.mp4"]);
    assert.deepEqual(info.images[1].clipUrls, []);
    assert.equal(
      info.images.flatMap((i) => i.clipUrls).some((u) => u.includes("wm.example.com")),
      false
    );
  });

  it("throws Unavailable on non-empty filter_list and formats rootKeys", () => {
    assert.throws(
      () => DouyinPageParser.parse({ filter_list: [{ aweme_id: ID }] }, ID),
      (err) => {
        assert.equal(ErrorInfo.fromError(err).kind, ErrorKind.UNAVAILABLE);
        return true;
      }
    );
    assert.equal(DouyinPageParser.rootKeys('{"a":1,"b":2}'), "a, b");
    assert.equal(DouyinPageParser.rootKeys("{bad"), "(invalid JSON)");
  });
});

describe("DouyinOutcome.resolve", () => {
  it("prioritizes interceptedJsons XHR aweme_detail over router/render/direct", () => {
    const xhrDetail = JSON.stringify({
      aweme_detail: {
        aweme_id: ID,
        desc: "From XHR",
        author: { nickname: "XhrAuthor" },
        video: {
          play_addr: { url_list: ["https://v26.douyinvod.com/xhr.mp4"], width: 1080, height: 1920 },
        },
      },
    });
    const renderJson = JSON.stringify({
      aweme_detail: {
        aweme_id: ID,
        desc: "From Render",
        author: { nickname: "RenderAuthor" },
        video: {
          play_addr: { url_list: ["https://v26.douyinvod.com/render.mp4"], width: 720, height: 1280 },
        },
      },
    });

    const info = DouyinOutcome.resolve(
      {
        url: `https://www.douyin.com/video/${ID}`,
        title: "Demo - 抖音",
        interceptedJsons: [xhrDetail],
        renderJson,
        routerJson: null,
        videoUrls: ["https://v26.douyinvod.com/direct.mp4"],
        sniffed: [],
        verify: false,
      },
      `https://www.douyin.com/video/${ID}`
    );
    assert.equal(info.title, "From XHR");
    assert.equal(info.videoFormats[0].urls[0], "https://v26.douyinvod.com/xhr.mp4");
  });

  it("falls back to direct <video>/sniffed URLs, then verify, then Parse", () => {
    const directInfo = DouyinOutcome.resolve(
      {
        url: `https://www.douyin.com/video/${ID}`,
        title: "Direct Title - 抖音",
        interceptedJsons: [],
        routerJson: null,
        renderJson: null,
        videoUrls: ["blob:https://www.douyin.com/skip-me"],
        sniffed: ["https://v26.douyinvod.com/playwm/sniffed.mp4"],
        verify: false,
      },
      `https://www.douyin.com/video/${ID}`
    );
    assert.equal(directInfo.videoFormats[0].urls[0], "https://v26.douyinvod.com/play/sniffed.mp4");

    assert.throws(
      () =>
        DouyinOutcome.resolve(
          {
            url: `https://www.douyin.com/video/${ID}`,
            title: "验证码",
            interceptedJsons: [],
            routerJson: null,
            renderJson: null,
            videoUrls: [],
            sniffed: [],
            verify: true,
          },
          `https://www.douyin.com/video/${ID}`
        ),
      (err) => {
        assert.equal(ErrorInfo.fromError(err).kind, ErrorKind.VERIFICATION);
        return true;
      }
    );

    assert.throws(
      () =>
        DouyinOutcome.resolve(
          {
            url: `https://www.douyin.com/video/${ID}`,
            title: "Empty page",
            interceptedJsons: [],
            routerJson: null,
            renderJson: null,
            videoUrls: [],
            sniffed: [],
            htmlLength: 100,
            verify: false,
          },
          `https://www.douyin.com/video/${ID}`
        ),
      (err) => {
        assert.equal(ErrorInfo.fromError(err).kind, ErrorKind.PARSE);
        return true;
      }
    );
  });

  it("never returns an unrelated feed video when expectedId is known", () => {
    const oldFeed = JSON.stringify({
      aweme_detail: {
        aweme_id: "1111111111111111111",
        desc: "Old feed video",
        author: { nickname: "OldAuthor" },
        video: {
          play_addr: { url_list: ["https://v26.douyinvod.com/old.mp4"], width: 1080, height: 1920 },
        },
      },
    });
    assert.throws(
      () =>
        DouyinOutcome.resolve(
          {
            url: `https://www.douyin.com/jingxuan?modal_id=${ID}`,
            title: "Feed - 抖音",
            interceptedJsons: [oldFeed],
            routerJson: null,
            renderJson: null,
            videoUrls: [],
            sniffed: [],
            verify: false,
          },
          `https://www.douyin.com/jingxuan?modal_id=${ID}`
        ),
      (err) => {
        assert.equal(ErrorInfo.fromError(err).kind, ErrorKind.PARSE);
        return true;
      }
    );
  });

  it("rejects audio-only URLs (mp3, mime_type=audio, /audio/) from video streams", () => {
    assert.equal(MediaUrlSniffer.isVideoRequest("https://v26.douyinvod.com/track.mp3"), false);
    assert.equal(MediaUrlSniffer.isVideoRequest("https://v26.douyinvod.com/x?media_type=audio"), false);
    assert.throws(
      () =>
        DouyinOutcome.resolve(
          {
            url: `https://www.douyin.com/video/${ID}`,
            title: "Audio only sniff",
            interceptedJsons: [],
            routerJson: null,
            renderJson: null,
            videoUrls: [],
            sniffed: [
              "https://v26.douyinvod.com/stream.mp3",
              "https://v26.douyinvod.com/v?mime_type=audio_mp4",
              "https://v26.douyinvod.com/audio/12345",
            ],
            verify: false,
          },
          `https://www.douyin.com/video/${ID}`
        ),
      (err) => {
        assert.equal(ErrorInfo.fromError(err).kind, ErrorKind.PARSE);
        return true;
      }
    );
  });

  it("extracts balanced window._ROUTER_DATA JSON even with trailing JS statements and builds mobile share URLs", () => {
    const html =
      '<html><script>window._ROUTER_DATA = {"loaderData":{"a":"brace } inside string"},"errors":{}}; window.__NEXT__ = 1;</script></html>';
    const raw = DouyinPageParser.extractRouterDataFromHtml(html);
    assert.ok(raw, "should extract balanced JSON");
    const parsed = JSON.parse(raw);
    assert.equal(parsed.loaderData.a, "brace } inside string");

    assert.equal(
      DouyinUrls.mobileShareUrl(`https://www.douyin.com/jingxuan?modal_id=${ID}`),
      `https://www.iesdouyin.com/share/video/${ID}/`
    );
    assert.equal(
      DouyinUrls.mobileShareUrl(`https://www.douyin.com/note/${ID}?foo=1`),
      `https://www.iesdouyin.com/share/note/${ID}/`
    );
    assert.equal(
      DouyinUrls.mobileShareUrl(
        "https://www.douyin.com/jingxuan/search/gemini%20singing?aid=c84196a4-cea6-47d9-a963-ab454bcb1c36&modal_id=7707492430681066752&type=general"
      ),
      "https://www.iesdouyin.com/share/video/7707492430681066752/"
    );
  });

  it("resolves Douyin search API aweme_info for jingxuan search modal_id links", () => {
    const searchUrl =
      "https://www.douyin.com/jingxuan/search/gemini%20singing?aid=c84196a4-cea6-47d9-a963-ab454bcb1c36&modal_id=7707492430681066752&type=general";
    const searchApiJson = JSON.stringify({
      status_code: 0,
      data: [
        {
          type: 1,
          aweme_info: {
            aweme_id: "7707492430681066752",
            desc: "Gemini singing search result",
            author: { nickname: "SearchCreator" },
            video: {
              play_addr: {
                url_list: ["https://v26.douyinvod.com/search-hit.mp4"],
                width: 1080,
                height: 1920,
              },
            },
          },
        },
      ],
    });
    const info = DouyinOutcome.resolve(
      {
        url: searchUrl,
        title: "发现更多精彩视频 - 抖音搜索",
        interceptedJsons: [searchApiJson],
        routerJson: null,
        renderJson: null,
        videoUrls: [],
        sniffed: [],
        verify: false,
      },
      searchUrl
    );
    assert.equal(info.id, "7707492430681066752");
    assert.equal(info.title, "Gemini singing search result");
    assert.equal(info.videoFormats[0].urls[0], "https://v26.douyinvod.com/search-hit.mp4");
  });

  it("filters out silent DASH video-only streams (/media-video-*) when muxed streams exist", () => {
    const info = DouyinPageParser.parse(
      {
        aweme_detail: {
          aweme_id: ID,
          desc: "Muxed + DASH",
          author: { nickname: "Creator" },
          video: {
            bit_rate: [
              {
                width: 3840,
                height: 2160,
                bit_rate: 9999999,
                is_h265: 1,
                play_addr: {
                  url_list: ["https://v26.douyinvod.com/video/tos/cn/tos-cn-vd-0026/x/media-video-hvc1/?a=1"],
                  data_size: 65000000,
                },
              },
              {
                width: 3840,
                height: 2160,
                bit_rate: 2111000,
                is_h265: 1,
                play_addr: {
                  url_list: ["https://v26.douyinvod.com/video/tos/cn/tos-cn-ve-15/muxed4k/?a=1"],
                  data_size: 67000000,
                },
              },
            ],
          },
        },
      },
      ID
    );
    assert.ok(info);
    assert.equal(info.videoFormats.length, 1);
    assert.equal(info.videoFormats[0].urls[0], "https://v26.douyinvod.com/video/tos/cn/tos-cn-ve-15/muxed4k/?a=1");
  });
});
