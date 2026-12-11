import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Platform, LinkParser } from "../src/core/link_parser.js";

const DOUYIN_SHARE_TEXT =
  "0.51 复制打开抖音，看看【坏了（11.27）的作品】今天喝了奶茶啊 吃了泡芙啊 但是还是忍不住对你心动... " +
  "https://v.douyin.com/tJC1Wv7-oGg/ :6pm q@E.hb 01/05 jPx:/ ";

describe("LinkParser", () => {
  describe("Douyin share text & glued codes", () => {
    it("extracts link from real Chinese Douyin share text", () => {
      assert.equal(
        LinkParser.findSupportedUrl(DOUYIN_SHARE_TEXT),
        "https://v.douyin.com/tJC1Wv7-oGg/"
      );
      assert.equal(
        LinkParser.findDouyinUrl(DOUYIN_SHARE_TEXT),
        "https://v.douyin.com/tJC1Wv7-oGg/"
      );
      assert.equal(LinkParser.findTikTokUrl(DOUYIN_SHARE_TEXT), null);
    });

    it("drops :6pm code glued right after the link", () => {
      assert.equal(
        LinkParser.findSupportedUrl(
          "0.51 复制打开抖音https://v.douyin.com/tJC1Wv7-oGg/:6pm q@E.hb jPx:/"
        ),
        "https://v.douyin.com/tJC1Wv7-oGg/"
      );
      assert.equal(
        LinkParser.findSupportedUrl("https://v.douyin.com/tJC1Wv7-oGg:6pm"),
        "https://v.douyin.com/tJC1Wv7-oGg"
      );
    });

    it("stops at Chinese text directly attached to the link", () => {
      assert.equal(
        LinkParser.findSupportedUrl(
          "看看这个https://v.douyin.com/tJC1Wv7-oGg/复制此链接，打开Dou音搜索"
        ),
        "https://v.douyin.com/tJC1Wv7-oGg/"
      );
    });

    it("keeps colons that belong to the query string", () => {
      const url =
        "https://www.douyin.com/video/7123456789?previous_page=app_code_link&t=12:30";
      assert.equal(LinkParser.findSupportedUrl(`看看 ${url} 好看`), url);
    });
  });

  describe("TikTok links", () => {
    it("extracts TikTok short and full links and trims trailing punctuation", () => {
      assert.equal(
        LinkParser.findSupportedUrl("Look at this https://vm.tiktok.com/ZMabc123/)."),
        "https://vm.tiktok.com/ZMabc123/"
      );
      assert.equal(
        LinkParser.findTikTokUrl(
          "watch: https://www.tiktok.com/@user/video/7234567890123456789, wow"
        ),
        "https://www.tiktok.com/@user/video/7234567890123456789"
      );
      assert.equal(
        LinkParser.findTikTokUrl("https://vt.tiktok.com/ZS123456/!"),
        "https://vt.tiktok.com/ZS123456/"
      );
    });

    it("returns null when there is no supported link", () => {
      assert.equal(LinkParser.findSupportedUrl("no link here"), null);
      assert.equal(LinkParser.findSupportedUrl("https://example.com/video/123"), null);
      assert.equal(LinkParser.findSupportedUrl(""), null);
    });
  });

  describe("Domain safety", () => {
    it("accepts official TikTok and Douyin domains", () => {
      assert.equal(LinkParser.platformOf("https://tiktok.com/@a/video/1"), Platform.TIKTOK);
      assert.equal(LinkParser.platformOf("https://www.tiktok.com/@a/photo/2"), Platform.TIKTOK);
      assert.equal(LinkParser.platformOf("https://vt.tiktok.com/ZS123/"), Platform.TIKTOK);
      assert.equal(LinkParser.platformOf("https://vm.tiktok.com/ZM123/"), Platform.TIKTOK);
      assert.equal(LinkParser.platformOf("https://v.douyin.com/abc/"), Platform.DOUYIN);
      assert.equal(LinkParser.platformOf("https://www.douyin.com/video/1"), Platform.DOUYIN);
      assert.equal(
        LinkParser.platformOf("https://www.iesdouyin.com/share/video/1"),
        Platform.DOUYIN
      );
      assert.equal(LinkParser.isTikTokUrl("https://m.tiktok.com/v/12345.html"), true);
      assert.equal(LinkParser.isDouyinUrl("https://douyin.com/video/1"), true);
    });

    it("rejects look-alike and spoofed domains", () => {
      const evil = [
        "https://tiktok.com.evil.com/x",
        "https://evil.com/?u=tiktok.com",
        "https://tiktok.com@evil.com/x",
        "https://nottiktok.com/x",
        "https://douyin.com.evil.com/x",
        "https://notdouyin.com/video/1",
        "https://iesdouyin.com.attacker.net/share/video/1",
        "javascript:alert(1)",
      ];
      for (const u of evil) {
        assert.equal(LinkParser.platformOf(u), null, `should reject ${u}`);
        assert.equal(LinkParser.isTikTokUrl(u), false, `isTikTokUrl should reject ${u}`);
        assert.equal(LinkParser.isDouyinUrl(u), false, `isDouyinUrl should reject ${u}`);
      }
    });
  });

  describe("videoId extraction", () => {
    it("reads IDs from /video/, /photo/, /note/, /v/, and ?modal_id=", () => {
      assert.equal(LinkParser.videoId("https://www.tiktok.com/@u/video/123"), "123");
      assert.equal(LinkParser.videoId("https://www.iesdouyin.com/share/video/456/"), "456");
      assert.equal(LinkParser.videoId("https://www.tiktok.com/@u/photo/789"), "789");
      assert.equal(LinkParser.videoId("https://www.douyin.com/note/321"), "321");
      assert.equal(LinkParser.videoId("https://m.tiktok.com/v/987654321.html"), "987654321");
      assert.equal(
        LinkParser.videoId("https://www.douyin.com/jingxuan?modal_id=55"),
        "55"
      );
      assert.equal(
        LinkParser.videoId("https://www.douyin.com/search/test?aid=1&modal_id=777888&foo=bar"),
        "777888"
      );
      assert.equal(
        LinkParser.videoId(
          "https://www.douyin.com/jingxuan/search/gemini%20singing?aid=c84196a4-cea6-47d9-a963-ab454bcb1c36&modal_id=7707492430681066752&type=general"
        ),
        "7707492430681066752"
      );
      assert.equal(LinkParser.videoId("https://v.douyin.com/abc/"), null);
    });

    it("extracts Douyin jingxuan search URLs with encoded or Unicode keywords", () => {
      const searchUrl =
        "https://www.douyin.com/jingxuan/search/gemini%20singing?aid=c84196a4-cea6-47d9-a963-ab454bcb1c36&modal_id=7707492430681066752&type=general";
      assert.equal(
        LinkParser.findSupportedUrl(`[发现更多精彩视频 - 抖音搜索](${searchUrl})`),
        searchUrl
      );
      const unicodeSearchUrl =
        "https://www.douyin.com/jingxuan/search/人工智能?aid=c84196a4&modal_id=7707492430681066752&type=general";
      assert.equal(LinkParser.findDouyinUrl(unicodeSearchUrl), unicodeSearchUrl);
      assert.equal(LinkParser.videoId(unicodeSearchUrl), "7707492430681066752");
    });
  });
});
