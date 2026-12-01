# -*- coding: utf-8 -*-
"""Tests for simplified account-free portfolio holding upsert/delete and screenshot import."""

from __future__ import annotations

import json
import os
import sys
import tempfile
import unittest
from datetime import date
from pathlib import Path
from unittest.mock import MagicMock, patch

from fastapi.testclient import TestClient

try:
    import litellm  # noqa: F401
except ModuleNotFoundError:
    sys.modules["litellm"] = MagicMock()

import src.auth as auth
from api.app import create_app
from src.config import Config
from src.services.portfolio_image_extractor import (
    _parse_holdings_from_text,
    extract_available_cash_from_text,
    extract_portfolio_holdings_from_image,
)
from src.services.portfolio_service import PortfolioService
from src.storage import DatabaseManager

PNG_BYTES = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32


def _reset_auth_globals() -> None:
    auth._auth_enabled = None
    auth._session_secret = None
    auth._password_hash_salt = None
    auth._password_hash_stored = None
    auth._rate_limit = {}


class PortfolioImageExtractorTestCase(unittest.TestCase):
    """Unit tests for Vision LLM holding screenshot parsing."""

    def test_parse_mixed_market_holdings_and_currency_symbols(self) -> None:
        raw = """```json
        [
          {"symbol": "601166", "name": "兴业银行", "quantity": "2,500", "avg_cost": "¥19.464", "currency": "CNY", "confidence": "high"},
          {"symbol": "01810", "name": "小米集团", "quantity": "17,000股", "avg_cost": "HK$34.588", "confidence": "high"},
          {"symbol": "AAPL", "name": "Apple", "quantity": 10, "avg_cost": "$180.5", "confidence": "medium"}
        ]
        ```"""
        items, warnings = _parse_holdings_from_text(raw)
        self.assertEqual(warnings, [])
        self.assertEqual(len(items), 3)

        self.assertEqual(items[0]["symbol"], "601166")
        self.assertEqual(items[0]["market"], "cn")
        self.assertEqual(items[0]["currency"], "CNY")
        self.assertAlmostEqual(items[0]["quantity"], 2500.0)
        self.assertAlmostEqual(items[0]["avg_cost"], 19.464)

        self.assertEqual(items[1]["symbol"], "HK01810")
        self.assertEqual(items[1]["market"], "hk")
        self.assertEqual(items[1]["currency"], "HKD")
        self.assertAlmostEqual(items[1]["quantity"], 17000.0)
        self.assertAlmostEqual(items[1]["avg_cost"], 34.588)

        self.assertEqual(items[2]["symbol"], "AAPL")
        self.assertEqual(items[2]["market"], "us")
        self.assertEqual(items[2]["currency"], "USD")
        self.assertAlmostEqual(items[2]["quantity"], 10.0)
        self.assertAlmostEqual(items[2]["avg_cost"], 180.5)

    def test_parse_resolves_missing_symbol_from_name_and_marks_partial_fields(self) -> None:
        raw = json.dumps(
            [
                {"symbol": "", "name": "阿里巴巴", "quantity": 1700, "avg_cost": None, "currency": "HKD"},
                {"symbol": "", "name": "未知股票", "quantity": 100, "avg_cost": 10},
            ],
            ensure_ascii=False,
        )
        with patch(
            "src.services.portfolio_image_extractor._resolve_symbol_by_name",
            side_effect=lambda name: "09988" if name == "阿里巴巴" else None,
        ):
            items, warnings = _parse_holdings_from_text(raw)

        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["symbol"], "HK09988")
        self.assertEqual(items[0]["market"], "hk")
        self.assertIsNone(items[0]["avg_cost"])
        self.assertIn("成本价未识别", items[0]["warning"] or "")
        self.assertEqual(len(warnings), 1)

    def test_extract_validates_magic_bytes_and_calls_vision(self) -> None:
        with self.assertRaises(ValueError):
            extract_portfolio_holdings_from_image(b"not-a-png-file-bytes", "image/png")

        mock_raw = json.dumps(
            [{"symbol": "601166", "name": "兴业银行", "quantity": 2500, "avg_cost": 19.464, "currency": "CNY"}]
        )
        with (
            patch("src.services.portfolio_image_extractor._resolve_vision_model", return_value="openai/test-vision"),
            patch("src.services.portfolio_image_extractor._get_api_keys_for_model", return_value=["sk-12345678"]),
            patch("src.services.portfolio_image_extractor._call_litellm_vision", return_value=mock_raw),
        ):
            items, warnings, raw_text = extract_portfolio_holdings_from_image(PNG_BYTES, "image/png")

        self.assertEqual(warnings, [])
        self.assertEqual(raw_text, mock_raw)
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["symbol"], "601166")

    def test_extract_available_cash_and_holdings_from_object_payload(self) -> None:
        raw = """```json
        {
          "available_cash": "49,002.33",
          "available_cash_currency": "CNY",
          "items": [
            {"symbol": "01810", "name": "小米集团-W", "quantity": 17000, "avg_cost": "HK$34.465", "confidence": "high"},
            {"symbol": "300850", "name": "新强联", "quantity": 2100, "avg_cost": 31.867, "currency": "CNY", "confidence": "high"}
          ]
        }
        ```"""
        items, warnings = _parse_holdings_from_text(raw)
        cash, cash_cur = extract_available_cash_from_text(raw)
        self.assertEqual(warnings, [])
        self.assertEqual(len(items), 2)
        self.assertAlmostEqual(cash or 0.0, 49002.33)
        self.assertEqual(cash_cur, "CNY")


class PortfolioSimplifiedHoldingsApiTestCase(unittest.TestCase):
    """End-to-end API & service tests for account-free holdings management."""

    def setUp(self) -> None:
        _reset_auth_globals()
        self.temp_dir = tempfile.TemporaryDirectory()
        self.data_dir = Path(self.temp_dir.name)
        self.env_path = self.data_dir / ".env"
        self.db_path = self.data_dir / "portfolio_simplified_test.db"
        self.env_path.write_text(
            "\n".join(
                [
                    "STOCK_LIST=601166",
                    "GEMINI_API_KEY=test",
                    "ADMIN_AUTH_ENABLED=false",
                    f"DATABASE_PATH={self.db_path}",
                ]
            )
            + "\n",
            encoding="utf-8",
        )
        os.environ["ENV_FILE"] = str(self.env_path)
        os.environ["DATABASE_PATH"] = str(self.db_path)
        Config.reset_instance()
        DatabaseManager.reset_instance()
        app = create_app(static_dir=self.data_dir / "empty-static")
        self.client = TestClient(app)

    def tearDown(self) -> None:
        DatabaseManager.reset_instance()
        Config.reset_instance()
        os.environ.pop("ENV_FILE", None)
        os.environ.pop("DATABASE_PATH", None)
        self.temp_dir.cleanup()

    def test_upsert_auto_creates_default_account_and_overwrites_same_symbol(self) -> None:
        # 1. Insert A-share without creating any account first
        resp1 = self.client.post(
            "/api/v1/portfolio/positions",
            json={"symbol": "601166", "quantity": 2500, "avg_cost": 19.464},
        )
        self.assertEqual(resp1.status_code, 200, resp1.text)
        body1 = resp1.json()
        self.assertEqual(body1["symbol"], "601166")
        self.assertEqual(body1["market"], "cn")
        self.assertEqual(body1["currency"], "CNY")
        self.assertFalse(body1["overwritten"])

        # 2. Insert HK stock using 5-digit code; auto-detects hk/HKD and normalizes to HK01810
        resp2 = self.client.post(
            "/api/v1/portfolio/positions",
            json={"symbol": "01810", "quantity": 17000, "avg_cost": 34.588},
        )
        self.assertEqual(resp2.status_code, 200, resp2.text)
        body2 = resp2.json()
        self.assertEqual(body2["symbol"], "HK01810")
        self.assertEqual(body2["market"], "hk")
        self.assertEqual(body2["currency"], "HKD")
        self.assertEqual(body2["account_id"], body1["account_id"])
        self.assertFalse(body2["overwritten"])

        # 3. Overwrite HK01810 using hk01810 + explicit CNY currency
        resp3 = self.client.post(
            "/api/v1/portfolio/positions",
            json={"symbol": "hk01810", "quantity": 18000, "avg_cost": 32.0, "currency": "CNY"},
        )
        self.assertEqual(resp3.status_code, 200, resp3.text)
        body3 = resp3.json()
        self.assertEqual(body3["symbol"], "HK01810")
        self.assertEqual(body3["currency"], "CNY")
        self.assertTrue(body3["overwritten"])

        # 4. Snapshot shows both CN and HK together in one unified account with overwritten qty/cost
        snap = self.client.get("/api/v1/portfolio/snapshot?include_realtime=false")
        self.assertEqual(snap.status_code, 200, snap.text)
        snap_body = snap.json()
        self.assertEqual(snap_body["account_count"], 1)
        positions = {p["symbol"]: p for p in snap_body["accounts"][0]["positions"]}
        self.assertEqual(set(positions.keys()), {"601166", "HK01810"})
        self.assertAlmostEqual(positions["HK01810"]["quantity"], 18000.0)
        self.assertAlmostEqual(positions["HK01810"]["avg_cost"], 32.0)
        self.assertEqual(positions["HK01810"]["currency"], "CNY")

    def test_batch_upsert_and_delete_position(self) -> None:
        resp = self.client.post(
            "/api/v1/portfolio/positions/batch",
            json={
                "items": [
                    {"symbol": "601166", "quantity": 2500, "avg_cost": 19.464, "currency": "CNY"},
                    {"symbol": "01810", "quantity": 17000, "avg_cost": 34.588, "currency": "HKD"},
                    {"symbol": "hk01810", "quantity": 16000, "avg_cost": 35.0, "currency": "HKD"},
                ]
            },
        )
        self.assertEqual(resp.status_code, 200, resp.text)
        body = resp.json()
        self.assertEqual(body["saved_count"], 2)
        self.assertEqual(body["overwritten_count"], 0)
        by_symbol = {item["symbol"]: item for item in body["items"]}
        self.assertAlmostEqual(by_symbol["HK01810"]["quantity"], 16000.0)

        # Second batch overwrites existing 601166 and adds AAPL
        resp2 = self.client.post(
            "/api/v1/portfolio/positions/batch",
            json={
                "items": [
                    {"symbol": "sh601166", "quantity": 3000, "avg_cost": 20.0, "currency": "CNY"},
                    {"symbol": "AAPL", "quantity": 10, "avg_cost": 190.0},
                ]
            },
        )
        self.assertEqual(resp2.status_code, 200, resp2.text)
        body2 = resp2.json()
        self.assertEqual(body2["saved_count"], 2)
        self.assertEqual(body2["overwritten_count"], 1)

        # Delete HK01810 using bare 01810
        del_resp = self.client.delete("/api/v1/portfolio/positions/01810")
        self.assertEqual(del_resp.status_code, 200, del_resp.text)
        self.assertGreaterEqual(del_resp.json()["deleted"], 1)

        # Deleting again returns 404
        del_again = self.client.delete("/api/v1/portfolio/positions/HK01810")
        self.assertEqual(del_again.status_code, 404)

    def test_overwrite_clears_legacy_multi_account_duplicate_in_unified_mode(self) -> None:
        service = PortfolioService()
        acc1 = service.create_account(name="A股", broker=None, market="cn", base_currency="CNY")
        acc2 = service.create_account(name="港股", broker=None, market="hk", base_currency="HKD")
        service.record_trade(
            account_id=acc2["id"],
            symbol="01810",
            trade_date=date(2026, 1, 2),
            side="buy",
            quantity=1000,
            price=30.0,
            market="hk",
            currency="HKD",
        )

        res = service.upsert_position(symbol="HK01810", quantity=17000, avg_cost=34.588, currency="HKD")
        self.assertTrue(res["overwritten"])
        self.assertEqual(res["account_id"], acc1["id"])

        snap = service.get_portfolio_snapshot(include_realtime=False)
        all_positions = [
            pos
            for acc in snap["accounts"]
            for pos in acc["positions"]
        ]
        self.assertEqual(len(all_positions), 1)
        self.assertEqual(all_positions[0]["symbol"], "HK01810")
        self.assertAlmostEqual(all_positions[0]["quantity"], 17000.0)

    def test_parse_screenshot_endpoint(self) -> None:
        mock_items = [
            {
                "symbol": "HK01810",
                "name": "小米集团",
                "market": "hk",
                "quantity": 17000.0,
                "avg_cost": 34.588,
                "currency": "HKD",
                "confidence": "high",
                "warning": None,
            }
        ]
        with patch(
            "api.v1.endpoints.portfolio.extract_portfolio_holdings_from_image",
            return_value=(mock_items, [], "[]"),
        ):
            resp = self.client.post(
                "/api/v1/portfolio/imports/screenshot/parse",
                files={"file": ("holdings.png", PNG_BYTES, "image/png")},
            )
        self.assertEqual(resp.status_code, 200, resp.text)
        body = resp.json()
        self.assertEqual(len(body["items"]), 1)
        self.assertEqual(body["items"][0]["symbol"], "HK01810")
        self.assertEqual(body["items"][0]["currency"], "HKD")

        bad_resp = self.client.post(
            "/api/v1/portfolio/imports/screenshot/parse",
            files={"file": ("holdings.txt", b"hello", "text/plain")},
        )
        self.assertEqual(bad_resp.status_code, 400)

    def test_tencent_fetcher_hk_realtime_quote_parsing(self) -> None:
        from data_provider.tencent_fetcher import TencentFetcher, _realtime_quote_cache

        _realtime_quote_cache.clear()
        fields = [""] * 40
        fields[0] = "100"
        fields[1] = "小米集团-W"
        fields[2] = "01810"
        fields[3] = "26.560"
        fields[4] = "26.500"
        fields[5] = "26.860"
        fields[6] = "247095958.0"
        fields[31] = "0.060"
        fields[32] = "0.23"
        fields[33] = "28.660"
        fields[34] = "26.460"
        fields[37] = "6802900243.590"
        fake_response = MagicMock()
        fake_response.text = f'v_hk01810="{"~".join(fields)}";'
        fake_response.raise_for_status.return_value = None

        fetcher = TencentFetcher()
        with patch("data_provider.tencent_fetcher.requests.get", return_value=fake_response) as mock_get:
            quote = fetcher.get_realtime_quote("HK01810")
            cached_quote = fetcher.get_realtime_quote("01810")

        self.assertIsNotNone(quote)
        self.assertAlmostEqual(quote.price, 26.56)
        self.assertEqual(quote.name, "小米集团-W")
        self.assertIs(cached_quote, quote)
        mock_get.assert_called_once()

    def test_tencent_fetcher_batch_prefetch_cn_and_hk_single_request(self) -> None:
        from data_provider.tencent_fetcher import TencentFetcher, _realtime_quote_cache

        _realtime_quote_cache.clear()
        cn_fields = [""] * 40
        cn_fields[1] = "百济神州"
        cn_fields[2] = "688235"
        cn_fields[3] = "291.51"
        cn_fields[4] = "297.09"
        cn_fields[31] = "-5.58"
        cn_fields[32] = "-1.88"

        hk_fields = [""] * 40
        hk_fields[1] = "小米集团-W"
        hk_fields[2] = "01810"
        hk_fields[3] = "25.74"
        hk_fields[4] = "26.72"
        hk_fields[31] = "-0.98"
        hk_fields[32] = "-3.67"

        fake_response = MagicMock()
        fake_response.text = (
            f'v_sh688235="{"~".join(cn_fields)}";\n'
            f'v_hk01810="{"~".join(hk_fields)}";\n'
        )
        fake_response.raise_for_status.return_value = None

        fetcher = TencentFetcher()
        with patch("data_provider.tencent_fetcher.requests.get", return_value=fake_response) as mock_get:
            batch = fetcher.prefetch_realtime_quotes(["688235", "HK01810", "AAPL"])
            q_cn = fetcher.get_realtime_quote("688235")
            q_hk = fetcher.get_realtime_quote("HK01810")

        mock_get.assert_called_once()
        called_url = mock_get.call_args.args[0]
        self.assertIn("sh688235", called_url)
        self.assertIn("hk01810", called_url)
        self.assertIn("688235", batch)
        self.assertIn("HK01810", batch)
        self.assertNotIn("AAPL", batch)
        self.assertIs(q_cn, batch["688235"])
        self.assertIs(q_hk, batch["HK01810"])
        self.assertAlmostEqual(q_cn.price, 291.51)
        self.assertAlmostEqual(q_hk.price, 25.74)

    def test_wyckoff_chan_dow_skill_and_portfolio_analysis_skills_forwarding(self) -> None:
        from src.agent.skills.base import SkillManager

        manager = SkillManager()
        manager.load_builtin_skills()
        skill = manager.get("wyckoff_chan_dow")
        self.assertIsNotNone(skill)
        self.assertEqual(skill.display_name, "威科夫·缠论·道氏")
        self.assertEqual(skill.category, "framework")
        self.assertIn("get_daily_history", skill.required_tools)
        self.assertIn("到价不等于信号", skill.instructions)

        # Upsert a position then trigger portfolio analysis with skills
        up = self.client.post(
            "/api/v1/portfolio/positions",
            json={"symbol": "HK01810", "quantity": 1000, "avg_cost": 30.0, "currency": "HKD"},
        )
        self.assertEqual(up.status_code, 200, up.text)

        fake_task = MagicMock()
        fake_task.task_id = "task-wyckoff-1"
        fake_task.trace_id = "trace-wyckoff-1"
        fake_task.stock_code = "HK01810"
        fake_task.analysis_phase = "auto"

        fake_queue = MagicMock()
        fake_queue.submit_tasks_batch.return_value = ([fake_task], [])

        with patch("api.v1.endpoints.portfolio.get_task_queue", return_value=fake_queue):
            resp = self.client.post(
                "/api/v1/portfolio/positions/HK01810/analysis",
                json={"analysis_phase": "auto", "force": False, "skills": ["wyckoff_chan_dow"]},
            )
        self.assertEqual(resp.status_code, 202, resp.text)
        fake_queue.submit_tasks_batch.assert_called_once()
        _, kwargs = fake_queue.submit_tasks_batch.call_args
        self.assertEqual(kwargs.get("skills"), ["wyckoff_chan_dow"])

    def test_stock_search_endpoint_by_name_and_code(self) -> None:
        resp_name = self.client.get("/api/v1/stocks/search", params={"q": "小米", "limit": 5})
        self.assertEqual(resp_name.status_code, 200, resp_name.text)
        body = resp_name.json()
        self.assertGreaterEqual(body["total"], 1)
        symbols = [item["symbol"] for item in body["items"]]
        self.assertIn("HK01810", symbols)

        resp_code = self.client.get("/api/v1/stocks/search", params={"q": "601166", "limit": 3})
        self.assertEqual(resp_code.status_code, 200, resp_code.text)
        body_code = resp_code.json()
        self.assertGreaterEqual(body_code["total"], 1)
        self.assertEqual(body_code["items"][0]["symbol"], "601166")

    def test_chat_hk_suffix_name_and_portfolio_stock_scope(self) -> None:
        from src.config import get_config
        from src.services.agent_chat_session_service import (
            AgentChatSessionService,
            _stock_lookup,
            decide_chat_object,
        )

        # HK listing suffix stripped in chat name lookup (e.g. 阿里巴巴-W -> 阿里巴巴)
        registry, lookup = _stock_lookup()
        dec = decide_chat_object("分析阿里巴巴当前趋势与建议", None, registry, lookup)
        self.assertEqual(dec.kind, "confirm")
        self.assertIsNotNone(dec.target)
        self.assertEqual(dec.target.identity.stock_code, "HK09988")

        # Portfolio-level chat prompt authorizes held stocks inside strict StockScope
        resp = self.client.post(
            "/api/v1/portfolio/positions",
            json={"symbol": "HK01810", "quantity": 1000, "avg_cost": 30.0, "currency": "HKD"},
        )
        self.assertEqual(resp.status_code, 200, resp.text)
        svc = AgentChatSessionService()
        resolved = svc.prepare_session_turn(
            get_config(),
            "portfolio-scope-test",
            "诊断我当前持仓风险与仓位建议",
            ["wyckoff_chan_dow"],
        )
        self.assertIsNone(resolved.clarification)
        self.assertTrue(resolved.stock_scope.strict)
        self.assertIn("HK01810", resolved.stock_scope.allowed_stock_codes)

    def test_holding_snapshot_zero_default_cash_and_available_cash_upsert(self) -> None:
        # 1. Holding-only upsert does not create negative synthetic cash
        resp = self.client.post(
            "/api/v1/portfolio/positions",
            json={"symbol": "300850", "quantity": 2100, "avg_cost": 31.867, "currency": "CNY"},
        )
        self.assertEqual(resp.status_code, 200, resp.text)

        snap0 = self.client.get("/api/v1/portfolio/snapshot?include_realtime=false").json()
        self.assertAlmostEqual(snap0["total_cash"], 0.0, places=4)

        # 2. Batch upsert with available_cash sets remaining cash atomically
        batch_resp = self.client.post(
            "/api/v1/portfolio/positions/batch",
            json={
                "items": [
                    {"symbol": "300850", "quantity": 2100, "avg_cost": 31.867, "currency": "CNY"},
                ],
                "available_cash": 49002.33,
                "available_cash_currency": "CNY",
            },
        )
        self.assertEqual(batch_resp.status_code, 200, batch_resp.text)
        self.assertAlmostEqual(batch_resp.json()["available_cash"], 49002.33, places=2)

        snap1 = self.client.get("/api/v1/portfolio/snapshot?include_realtime=false").json()
        self.assertAlmostEqual(snap1["total_cash"], 49002.33, places=2)
        self.assertAlmostEqual(
            snap1["total_equity"],
            snap1["total_market_value"] + 49002.33,
            places=2,
        )

        # 3. PUT /api/v1/portfolio/cash overwrites cash snapshot cleanly, and 0 clears it
        put_resp = self.client.put(
            "/api/v1/portfolio/cash",
            json={"amount": 60000.0, "currency": "CNY"},
        )
        self.assertEqual(put_resp.status_code, 200, put_resp.text)
        self.assertTrue(put_resp.json()["overwritten"])

        snap2 = self.client.get("/api/v1/portfolio/snapshot?include_realtime=false").json()
        self.assertAlmostEqual(snap2["total_cash"], 60000.0, places=2)

        clear_resp = self.client.put(
            "/api/v1/portfolio/cash",
            json={"amount": 0.0, "currency": "CNY"},
        )
        self.assertEqual(clear_resp.status_code, 200, clear_resp.text)
        snap3 = self.client.get("/api/v1/portfolio/snapshot?include_realtime=false").json()
        self.assertAlmostEqual(snap3["total_cash"], 0.0, places=4)

    def test_today_pnl_and_locked_equity_history_after_position_deletion(self) -> None:
        from datetime import timedelta
        from src.storage import StockDaily

        d0 = date.today() - timedelta(days=3)
        d1 = date.today() - timedelta(days=2)
        d2 = date.today() - timedelta(days=1)

        db = DatabaseManager.get_instance()
        with db.get_session() as session:
            session.add(StockDaily(code="300850", date=d1, close=19.0))
            session.add(StockDaily(code="300850", date=d2, close=20.0))
            session.add(StockDaily(code="600519", date=d1, close=1500.0))
            session.add(StockDaily(code="600519", date=d2, close=1520.0))
            session.commit()

        service = PortfolioService()
        service.upsert_positions_batch(
            items=[
                {"symbol": "300850", "quantity": 1000, "avg_cost": 18.0, "currency": "CNY"},
                {"symbol": "600519", "quantity": 100, "avg_cost": 1400.0, "currency": "CNY"},
            ],
            available_cash=50000.0,
            available_cash_currency="CNY",
            as_of=d0,
        )

        # Archive snapshot on d1 (300850=19k, 600519=150k, cash=50k => total_assets=219k)
        snap_d1 = self.client.get(
            f"/api/v1/portfolio/snapshot?as_of={d1.isoformat()}&include_realtime=false"
        ).json()
        self.assertAlmostEqual(snap_d1["total_market_value"], 169000.0, places=2)
        self.assertAlmostEqual(snap_d1["total_equity"], 219000.0, places=2)

        # Snapshot on d2: 300850 +1.0*1000=+1000, 600519 +20*100=+2000 => today_pnl=+3000
        snap_d2 = self.client.get(
            f"/api/v1/portfolio/snapshot?as_of={d2.isoformat()}&include_realtime=false"
        ).json()
        self.assertAlmostEqual(snap_d2["today_pnl"], 3000.0, places=2)
        # CITIC formula: 3000 / (222000 - 3000) * 100 = 3000 / 219000 * 100
        self.assertAlmostEqual(snap_d2["today_pnl_pct"], 3000.0 / 219000.0 * 100.0, places=4)
        positions_by_sym = {
            p["symbol"]: p for p in snap_d2["accounts"][0]["positions"]
        }
        self.assertAlmostEqual(positions_by_sym["300850"]["today_pnl_base"], 1000.0, places=2)
        self.assertAlmostEqual(positions_by_sym["300850"]["change_pct"], (20.0 - 19.0) / 19.0 * 100.0, places=4)

        # Now delete 600519! Archived d1 & d2 equity_history points MUST stay locked!
        del_resp = self.client.delete("/api/v1/portfolio/positions/600519")
        self.assertEqual(del_resp.status_code, 200, del_resp.text)

        snap_after = self.client.get("/api/v1/portfolio/snapshot?include_realtime=false").json()
        history_by_date = {pt["date"]: pt for pt in snap_after["equity_history"]}
        self.assertIn(d1.isoformat(), history_by_date)
        self.assertTrue(history_by_date[d1.isoformat()]["cash_recorded"])
        self.assertAlmostEqual(history_by_date[d1.isoformat()]["total_assets"], 219000.0, places=2)
        self.assertAlmostEqual(history_by_date[d2.isoformat()]["total_assets"], 222000.0, places=2)

    def test_backtest_extracts_skills_and_report_type_from_snapshot(self) -> None:
        from src.services.backtest_service import BacktestService

        snap_json = json.dumps(
            {
                "report_type": "detailed",
                "skills": ["wyckoff_chan_dow", "bull_trend"],
            }
        )
        self.assertEqual(
            BacktestService._extract_skills_from_snapshot(snap_json),
            ["wyckoff_chan_dow", "bull_trend"],
        )
        nested_json = json.dumps(
            {
                "enhanced_context": {"skills": ["growth_quality"]},
            }
        )
        self.assertEqual(
            BacktestService._extract_skills_from_snapshot(nested_json),
            ["growth_quality"],
        )
        self.assertIsNone(BacktestService._extract_skills_from_snapshot(None))

    def test_cleared_zero_quantity_holding_filtered_and_batch_deleted(self) -> None:
        from src.services.portfolio_image_extractor import extract_cleared_holdings_from_text

        # Simulate Vision LLM returning intraday cleared 新强联 (quantity=0) alongside T+1 百济神州 (200/0)
        raw_llm = json.dumps(
            {
                "available_cash": 34293.69,
                "available_cash_currency": "CNY",
                "items": [
                    {
                        # Even if Vision LLM hallucinates 300111 (向日葵) for 新强联, cross-check corrects to 300850
                        "symbol": "300111",
                        "name": "新强联",
                        "quantity": 0,
                        "avg_cost": 20.72,
                        "currency": "CNY",
                        "confidence": "medium",
                    },
                    {
                        "symbol": "688235",
                        "name": "百济神州",
                        "quantity": "200/0",
                        "avg_cost": "291.460/291.210",
                        "currency": "CNY",
                        "confidence": "high",
                    },
                    {
                        "symbol": "01810",
                        "name": "小米集团-W",
                        "quantity": 17000,
                        "avg_cost": 34.461,
                        "currency": "HKD",
                        "confidence": "high",
                    },
                ],
            },
            ensure_ascii=False,
        )

        items, warnings = _parse_holdings_from_text(raw_llm)
        cleared = extract_cleared_holdings_from_text(raw_llm)

        self.assertEqual(warnings, [])
        self.assertEqual([it["symbol"] for it in items], ["688235", "HK01810"])
        self.assertAlmostEqual(items[0]["quantity"], 200.0, places=2)
        self.assertAlmostEqual(items[0]["avg_cost"], 291.46, places=2)
        self.assertIsNone(items[0]["warning"])
        self.assertEqual(len(cleared), 1)
        self.assertEqual(cleared[0]["symbol"], "300850")

        # Seed existing 300850 in DB, then commit batch with delete_symbols=["300850"]
        seed_resp = self.client.post(
            "/api/v1/portfolio/positions",
            json={"symbol": "300850", "quantity": 2100, "avg_cost": 31.867, "currency": "CNY"},
        )
        self.assertEqual(seed_resp.status_code, 200, seed_resp.text)

        batch_resp = self.client.post(
            "/api/v1/portfolio/positions/batch",
            json={
                "items": [
                    {"symbol": "688235", "quantity": 200, "avg_cost": 291.46, "currency": "CNY"},
                    {"symbol": "HK01810", "quantity": 17000, "avg_cost": 34.461, "currency": "HKD"},
                ],
                "available_cash": 34293.69,
                "available_cash_currency": "CNY",
                "delete_symbols": ["300850"],
            },
        )
        self.assertEqual(batch_resp.status_code, 200, batch_resp.text)
        body = batch_resp.json()
        self.assertEqual(body["saved_count"], 2)
        self.assertEqual(body["deleted_count"], 1)

        snap = self.client.get("/api/v1/portfolio/snapshot?include_realtime=false").json()
        held_symbols = {p["symbol"] for acc in snap["accounts"] for p in acc["positions"]}
        self.assertEqual(held_symbols, {"688235", "HK01810"})
        self.assertAlmostEqual(snap["total_cash"], 34293.69, places=2)

    def test_backtest_retry_insufficient_does_not_hit_unique_constraint(self) -> None:
        from datetime import datetime
        from src.repositories.backtest_repo import BacktestRepository
        from src.storage import AnalysisHistory, BacktestResult

        db = DatabaseManager.get_instance()
        with db.get_session() as session:
            ah = AnalysisHistory(
                query_id="q-bt-retry-1",
                code="HK01810",
                name="小米集团-W",
                report_type="detailed",
                sentiment_score=60,
                operation_advice="观望",
                created_at=datetime.now(),
            )
            session.add(ah)
            session.commit()
            ah_id = int(ah.id)

        repo = BacktestRepository(db)
        repo.save_results_batch(
            [
                BacktestResult(
                    analysis_history_id=ah_id,
                    code="HK01810",
                    analysis_date=date.today(),
                    eval_window_days=10,
                    engine_version="v1.1",
                    eval_status="insufficient_data",
                    evaluated_at=datetime.now(),
                    operation_advice="观望",
                )
            ],
            replace_existing=False,
        )
        # Retrying when replace_existing=False must replace the non-completed row cleanly
        saved_again = repo.save_results_batch(
            [
                BacktestResult(
                    analysis_history_id=ah_id,
                    code="HK01810",
                    analysis_date=date.today(),
                    eval_window_days=10,
                    engine_version="v1.1",
                    eval_status="completed",
                    evaluated_at=datetime.now(),
                    operation_advice="观望",
                    outcome="neutral",
                )
            ],
            replace_existing=False,
        )
        self.assertEqual(saved_again, 1)

    def test_risk_report_does_not_backfill_weekend_or_corrupt_snapshot_mode_history(self) -> None:
        from sqlalchemy import select
        from src.services.portfolio_risk_service import PortfolioRiskService
        from src.storage import PortfolioDailySnapshot, PortfolioTrade, StockDaily

        # Use a fixed Fri -> Mon calendar window (2026-11-27 Fri, 11-28 Sat, 11-29 Sun, 11-30 Mon)
        fri = date(2026, 11, 27)
        sat = date(2026, 11, 28)
        sun = date(2026, 11, 29)
        mon = date(2026, 11, 30)

        db = DatabaseManager.get_instance()
        with db.get_session() as session:
            session.add(StockDaily(code="688235", date=fri, close=291.21))
            session.add(StockDaily(code="HK01810", date=fri, close=27.80))
            session.add(StockDaily(code="688235", date=mon, close=297.09))
            session.add(StockDaily(code="HK01810", date=mon, close=26.72))
            session.commit()

        service = PortfolioService()
        service.upsert_positions_batch(
            items=[
                {"symbol": "688235", "quantity": 200, "avg_cost": 291.46, "currency": "CNY"},
                {"symbol": "HK01810", "quantity": 1000, "avg_cost": 30.0, "currency": "CNY"},
            ],
            available_cash=34293.69,
            available_cash_currency="CNY",
            as_of=fri,
        )

        # Archive Friday's valid snapshot
        snap_fri = service.get_portfolio_snapshot(as_of=fri, cost_method="fifo", include_realtime=False)
        self.assertAlmostEqual(snap_fri["total_equity"], 200 * 291.21 + 1000 * 27.80 + 34293.69, places=2)

        # Edit HK01810 on Monday: earliest trade_date must stay preserved at Friday,
        # AND Friday's archived snapshot must stay locked untouched
        service.upsert_position(
            symbol="HK01810",
            quantity=1000,
            avg_cost=30.5,
            currency="CNY",
            as_of=mon,
        )
        with db.get_session() as session:
            hk_trade = session.execute(
                select(PortfolioTrade).where(PortfolioTrade.symbol == "HK01810")
            ).scalar_one()
            self.assertEqual(hk_trade.trade_date, fri)

        # Running risk report on Monday must NOT backfill Sat/Sun for a holding_snapshot account
        risk_service = PortfolioRiskService(portfolio_service=service)
        with patch.object(risk_service, "_resolve_primary_sector", return_value="医药"):
            risk_service.get_risk_report(as_of=mon, cost_method="fifo", include_realtime=False)

        with db.get_session() as session:
            saved_dates = [
                row.snapshot_date
                for row in session.execute(
                    select(PortfolioDailySnapshot).order_by(PortfolioDailySnapshot.snapshot_date.asc())
                ).scalars().all()
            ]
        self.assertEqual(saved_dates, [fri, mon])
        self.assertNotIn(sat, saved_dates)
        self.assertNotIn(sun, saved_dates)

    def test_incomplete_historical_snapshot_is_not_persisted_and_filtered_from_history(self) -> None:
        from sqlalchemy import select
        from src.services.portfolio_risk_service import PortfolioRiskService
        from src.storage import PortfolioDailySnapshot, StockDaily

        d_ok = date(2026, 11, 25)
        d_missing = date(2026, 11, 26)
        d_today = date.today()

        db = DatabaseManager.get_instance()
        with db.get_session() as session:
            session.add(StockDaily(code="600519", date=d_ok, close=1500.0))
            session.add(StockDaily(code="600519", date=d_today, close=1510.0))
            session.commit()

        service = PortfolioService()
        acc = service.create_account(name="Ledger", broker="Demo", market="cn", base_currency="CNY")
        aid = int(acc["id"])
        service.record_cash_ledger(
            account_id=aid,
            event_date=d_ok,
            direction="in",
            amount=200000.0,
            currency="CNY",
        )
        service.record_trade(
            account_id=aid,
            symbol="600519",
            trade_date=d_ok,
            side="buy",
            quantity=100,
            price=1500.0,
            market="cn",
            currency="CNY",
        )
        # Add a second holding with NO history close on d_missing
        service.record_trade(
            account_id=aid,
            symbol="688235",
            trade_date=d_missing,
            side="buy",
            quantity=100,
            price=290.0,
            market="cn",
            currency="CNY",
        )

        # Valid historical snapshot on d_ok persists
        service.get_portfolio_snapshot(account_id=aid, as_of=d_ok, cost_method="fifo", include_realtime=False)
        # Incomplete historical snapshot on d_missing (688235 has price_source=missing) must NOT persist
        snap_missing = service.get_portfolio_snapshot(
            account_id=aid, as_of=d_missing, cost_method="fifo", include_realtime=False
        )
        positions_missing = {p["symbol"]: p for p in snap_missing["accounts"][0]["positions"]}
        self.assertEqual(positions_missing["688235"]["price_source"], "missing")

        with db.get_session() as session:
            dates_persisted = [
                r.snapshot_date
                for r in session.execute(
                    select(PortfolioDailySnapshot).where(PortfolioDailySnapshot.account_id == aid)
                ).scalars().all()
            ]
        self.assertIn(d_ok, dates_persisted)
        self.assertNotIn(d_missing, dates_persisted)

        # Even if a legacy broken row with price_source=missing already exists in DB,
        # _build_equity_history_points and _build_drawdown must filter it out
        with db.get_session() as session:
            session.add(
                PortfolioDailySnapshot(
                    account_id=aid,
                    snapshot_date=d_missing,
                    cost_method="fifo",
                    base_currency="CNY",
                    total_cash=21000.0,
                    total_market_value=150000.0,
                    total_equity=171000.0,
                    unrealized_pnl=0.0,
                    realized_pnl=0.0,
                    fee_total=0.0,
                    tax_total=0.0,
                    fx_stale=False,
                    payload=json.dumps(
                        {
                            "positions": [
                                {"symbol": "688235", "quantity": 100.0, "price_source": "missing", "price_available": False}
                            ]
                        }
                    ),
                )
            )
            session.commit()

        history = service._build_equity_history_points(
            as_of_date=d_today,
            cost_method="fifo",
            account_id=aid,
            aggregate_currency="CNY",
        )
        self.assertEqual([pt["date"] for pt in history], [d_ok.isoformat()])

        risk_service = PortfolioRiskService(portfolio_service=service)
        drawdown = risk_service._build_drawdown(
            account_id=aid,
            as_of_date=d_today,
            cost_method="fifo",
            threshold_pct=15.0,
            lookback_days=30,
        )
        self.assertEqual(drawdown["series_points"], 1)

    def test_ledger_drawdown_backfill_skips_weekend_dates(self) -> None:
        from sqlalchemy import select
        from src.services.portfolio_risk_service import PortfolioRiskService
        from src.storage import PortfolioDailySnapshot, StockDaily

        fri = date(2026, 11, 27)
        sat = date(2026, 11, 28)
        sun = date(2026, 11, 29)
        mon = date(2026, 11, 30)

        db = DatabaseManager.get_instance()
        with db.get_session() as session:
            session.add(StockDaily(code="600519", date=fri, close=1500.0))
            session.add(StockDaily(code="600519", date=mon, close=1450.0))
            session.commit()

        service = PortfolioService()
        acc = service.create_account(name="LedgerWeekend", broker="Demo", market="cn", base_currency="CNY")
        aid = int(acc["id"])
        service.record_cash_ledger(
            account_id=aid,
            event_date=fri,
            direction="in",
            amount=200000.0,
            currency="CNY",
        )
        service.record_trade(
            account_id=aid,
            symbol="600519",
            trade_date=fri,
            side="buy",
            quantity=100,
            price=1500.0,
            market="cn",
            currency="CNY",
        )

        risk_service = PortfolioRiskService(portfolio_service=service)
        with patch.object(risk_service, "_resolve_primary_sector", return_value="白酒"):
            risk_service.get_risk_report(account_id=aid, as_of=mon, cost_method="fifo", include_realtime=False)

        with db.get_session() as session:
            saved_dates = [
                row.snapshot_date
                for row in session.execute(
                    select(PortfolioDailySnapshot)
                    .where(PortfolioDailySnapshot.account_id == aid)
                    .order_by(PortfolioDailySnapshot.snapshot_date.asc())
                ).scalars().all()
            ]
        self.assertEqual(saved_dates, [fri, mon])
        self.assertNotIn(sat, saved_dates)
        self.assertNotIn(sun, saved_dates)


if __name__ == "__main__":
    unittest.main()
