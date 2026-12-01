# -*- coding: utf-8 -*-
"""Deterministic offline tests for built-in FreeNewsSearchProvider."""

import json
import unittest
from unittest.mock import MagicMock, patch

from src.config import Config
from src.search_service import FreeNewsSearchProvider, SearchService


_SAMPLE_RSS_XML = """<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>Google News</title>
    <item>
      <title>贵州茅台拟中期分红320亿元 - 21财经</title>
      <link>https://news.google.com/rss/articles/sample1</link>
      <pubDate>Mon, 30 Nov 2026 08:30:00 GMT</pubDate>
      <description>&lt;a href="https://example.com/1"&gt;贵州茅台拟中期分红320亿元&lt;/a&gt; &lt;font&gt;21财经&lt;/font&gt;</description>
      <source url="https://www.21jingji.com">21财经</source>
    </item>
    <item>
      <title>茅台渠道改革提速 - 财联社</title>
      <link>https://news.google.com/rss/articles/sample2</link>
      <pubDate>Tue, 01 Dec 2026 02:00:00 GMT</pubDate>
      <description>渠道体系持续优化，直营占比稳步提升</description>
      <source url="https://www.cls.cn">财联社</source>
    </item>
  </channel>
</rss>
"""


class TestFreeNewsSearchProvider(unittest.TestCase):
    def test_disabled_by_default_in_search_service(self) -> None:
        service = SearchService()
        self.assertFalse(service.is_available)
        self.assertFalse(any(p.name == "FreeNews" for p in service._providers))
        self.assertFalse(service._constructor_kwargs["free_news_search_enabled"])

    def test_enabled_adds_provider_at_lowest_priority(self) -> None:
        service = SearchService(
            bocha_keys=["bocha-key"],
            free_news_search_enabled=True,
        )
        names = [p.name for p in service._providers]
        self.assertEqual(names[0], "Bocha")
        self.assertEqual(names[-1], "FreeNews")
        self.assertTrue(service._constructor_kwargs["free_news_search_enabled"])

    def test_config_has_search_capability_when_free_news_enabled(self) -> None:
        cfg_off = Config(free_news_search_enabled=False)
        cfg_on = Config(free_news_search_enabled=True)
        self.assertFalse(cfg_off.has_search_capability_enabled())
        self.assertTrue(cfg_on.has_search_capability_enabled())

    @patch("src.search_service.requests.get")
    def test_google_news_rss_primary_parses_and_sorts_newest_first(self, mock_get: MagicMock) -> None:
        resp = MagicMock()
        resp.status_code = 200
        resp.text = _SAMPLE_RSS_XML
        mock_get.return_value = resp

        provider = FreeNewsSearchProvider(enabled=True)
        result = provider.search("贵州茅台 600519 股票 最新消息", max_results=5, days=7)

        self.assertTrue(result.success)
        self.assertEqual(result.provider, "FreeNews(GoogleNews)")
        self.assertEqual(len(result.results), 2)
        # Newest item (Dec 1) comes first
        self.assertEqual(result.results[0].title, "茅台渠道改革提速")
        self.assertEqual(result.results[0].source, "财联社")
        self.assertEqual(result.results[0].published_date, "2026-12-01 10:00:00")
        self.assertIn("直营占比", result.results[0].snippet)
        # Second item strips trailing " - 21财经"
        self.assertEqual(result.results[1].title, "贵州茅台拟中期分红320亿元")
        self.assertEqual(result.results[1].source, "21财经")

    @patch("src.search_service.requests.get")
    def test_falls_back_to_eastmoney_when_google_rss_fails(self, mock_get: MagicMock) -> None:
        em_payload = {
            "result": {
                "cmsArticleWebOld": [
                    {
                        "title": "兴业银行发布年度业绩快报",
                        "content": "兴业银行全年营收稳健增长，不良率保持低位。",
                        "mediaName": "上海证券报",
                        "date": "2026-12-01 09:15:00",
                        "url": "https://finance.eastmoney.com/a/123.html",
                    }
                ]
            }
        }
        em_resp = MagicMock()
        em_resp.status_code = 200
        em_resp.text = f"cb({json.dumps(em_payload, ensure_ascii=False)})"

        def _side_effect(url: str, *args, **kwargs):
            if "news.google.com" in url:
                raise ConnectionError("network unreachable")
            return em_resp

        mock_get.side_effect = _side_effect

        provider = FreeNewsSearchProvider(enabled=True)
        result = provider.search("兴业银行 601166 股票 最新消息", max_results=5, days=7)

        self.assertTrue(result.success)
        self.assertEqual(result.provider, "FreeNews(Eastmoney)")
        self.assertEqual(len(result.results), 1)
        self.assertEqual(result.results[0].title, "兴业银行发布年度业绩快报")
        self.assertEqual(result.results[0].source, "上海证券报")
        self.assertEqual(result.results[0].published_date, "2026-12-01 09:15:00")


if __name__ == "__main__":
    unittest.main()
