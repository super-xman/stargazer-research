# -*- coding: utf-8 -*-
"""Unit tests for task queue MAX_WORKERS runtime synchronization."""

from __future__ import annotations

import json
import sys
import types
import unittest
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import patch

# Keep task_queue import lightweight in environments without optional deps,
# but restore sys.modules immediately to avoid cross-test pollution.
try:
    from src.services.task_queue import (
        AnalysisTaskQueue,
        DuplicateTaskError,
        get_task_queue,
        _dedupe_stock_code_key,
        _dedupe_task_key,
    )
except ImportError:
    _orig_data_provider_base = sys.modules.get("data_provider.base")
    _orig_data_provider = sys.modules.get("data_provider")

    if _orig_data_provider_base is None:
        base_mod = types.ModuleType("data_provider.base")
        base_mod.canonical_stock_code = lambda x: (x or "").strip().upper()
        base_mod.normalize_stock_code = lambda x: (x or "").strip().upper().removesuffix(".SH").removesuffix(".SZ")
        sys.modules["data_provider.base"] = base_mod

    if _orig_data_provider is None:
        pkg_mod = types.ModuleType("data_provider")
        pkg_mod.base = sys.modules["data_provider.base"]
        sys.modules["data_provider"] = pkg_mod

    from src.services.task_queue import (
        AnalysisTaskQueue,
        DuplicateTaskError,
        get_task_queue,
        _dedupe_stock_code_key,
        _dedupe_task_key,
    )

    if _orig_data_provider_base is None:
        sys.modules.pop("data_provider.base", None)
    else:
        sys.modules["data_provider.base"] = _orig_data_provider_base

    if _orig_data_provider is None:
        sys.modules.pop("data_provider", None)
    else:
        sys.modules["data_provider"] = _orig_data_provider


class TaskQueueConfigSyncTestCase(unittest.TestCase):
    def setUp(self) -> None:
        self._original_instance = AnalysisTaskQueue._instance
        AnalysisTaskQueue._instance = None

    def tearDown(self) -> None:
        queue = AnalysisTaskQueue._instance
        if queue is not None and queue is not self._original_instance:
            executor = getattr(queue, "_executor", None)
            if executor is not None and hasattr(executor, "shutdown"):
                executor.shutdown(wait=False)
        AnalysisTaskQueue._instance = self._original_instance

    def test_sync_max_workers_applies_when_idle(self) -> None:
        queue = AnalysisTaskQueue(max_workers=3)
        shutdown_wait_args = []

        class ExecutorStub:
            def shutdown(self, wait=True, cancel_futures=False):
                shutdown_wait_args.append(wait)

        queue._executor = ExecutorStub()

        result = queue.sync_max_workers(1)
        self.assertEqual(result, "applied")
        self.assertEqual(queue.max_workers, 1)
        self.assertIsNone(queue._executor)
        self.assertEqual(shutdown_wait_args, [False])

    def test_sync_max_workers_deferred_when_busy(self) -> None:
        queue = AnalysisTaskQueue(max_workers=3)
        queue._analyzing_stocks["600519"] = "task1"

        result = queue.sync_max_workers(1)
        self.assertEqual(result, "deferred_busy")
        self.assertEqual(queue.max_workers, 3)

    def test_get_task_queue_uses_runtime_configured_max_workers(self) -> None:
        with patch("src.config.get_config", return_value=SimpleNamespace(max_workers=1)):
            queue = get_task_queue()

        self.assertEqual(queue.max_workers, 1)

    def test_get_task_queue_keeps_singleton_identity_after_sync(self) -> None:
        with patch("src.config.get_config", return_value=SimpleNamespace(max_workers=3)):
            first = get_task_queue()
        with patch("src.config.get_config", return_value=SimpleNamespace(max_workers=1)):
            second = get_task_queue()

        self.assertIs(first, second)
        self.assertEqual(second.max_workers, 1)

    def test_get_task_queue_supports_string_max_workers(self) -> None:
        with patch("src.config.get_config", return_value=SimpleNamespace(max_workers="2")):
            queue = get_task_queue()

        self.assertEqual(queue.max_workers, 2)

    def test_dedupe_stock_code_key_normalizes_market_suffix(self) -> None:
        self.assertEqual(_dedupe_stock_code_key(" 600519.sh "), "600519")

    def test_get_task_queue_defers_sync_when_busy(self) -> None:
        queue = AnalysisTaskQueue(max_workers=3)
        queue._analyzing_stocks["600519"] = "task1"

        with patch("src.config.get_config", return_value=SimpleNamespace(max_workers=1)):
            synced = get_task_queue()

        self.assertIs(synced, queue)
        self.assertEqual(synced.max_workers, 3)

    def test_dedupe_task_key_distinguishes_distinct_strategies_and_keeps_legacy_default(self) -> None:
        self.assertEqual(_dedupe_task_key("600900"), "600900")
        self.assertEqual(_dedupe_task_key("600900", skills=[]), "600900")
        self.assertEqual(_dedupe_task_key("600900", skills=["bull_trend"]), "600900::skills=bull_trend")
        self.assertEqual(
            _dedupe_task_key("600900.SH", skills=[" shrink_pullback ", "bull_trend"]),
            _dedupe_task_key("600900", skills=["bull_trend", "shrink_pullback"]),
        )
        self.assertNotEqual(
            _dedupe_task_key("600900", skills=["bull_trend"]),
            _dedupe_task_key("600900", skills=["shrink_pullback"]),
        )

    def test_multi_strategy_consultation_allows_four_distinct_skills_for_same_stock(self) -> None:
        queue = AnalysisTaskQueue(max_workers=2)

        class _NoopExecutor:
            def submit(self, fn, *args, **kwargs):
                return SimpleNamespace(cancel=lambda: True)

            def shutdown(self, wait=True, cancel_futures=False):
                pass

        queue._executor = _NoopExecutor()

        strategies = ["bull_trend", "shrink_pullback", "volume_breakout", "ma_golden_cross"]
        submitted_tasks = [queue.submit_task("600900", skills=[sid]) for sid in strategies]

        self.assertEqual(len(submitted_tasks), 4)
        self.assertEqual(len({t.task_id for t in submitted_tasks}), 4)
        self.assertTrue(queue.is_analyzing("600900"))
        self.assertTrue(queue.is_analyzing("600900", skills=["bull_trend"]))
        self.assertFalse(queue.is_analyzing("600900", skills=["unsubmitted_strategy"]))

        # Same stock + same strategy is still rejected as duplicate
        with self.assertRaises(DuplicateTaskError) as ctx:
            queue.submit_task("600900", skills=["bull_trend"])
        self.assertEqual(ctx.exception.stock_code, "600900")
        self.assertEqual(ctx.exception.existing_task_id, submitted_tasks[0].task_id)
        self.assertIn("bull_trend", str(ctx.exception))

        # Rollback of one strategy task leaves the other three active
        with queue._data_lock:
            queue._rollback_submitted_tasks_locked([submitted_tasks[0].task_id])
        self.assertFalse(queue.is_analyzing("600900", skills=["bull_trend"]))
        self.assertTrue(queue.is_analyzing("600900", skills=["shrink_pullback"]))
        self.assertTrue(queue.is_analyzing("600900"))

    def test_cancel_task_marks_cancelled_releases_dedupe_and_signals_token(self) -> None:
        from src.services.task_queue import TaskStatus

        queue = AnalysisTaskQueue(max_workers=2)
        cancelled_futures = []

        class _NoopExecutor:
            def submit(self, fn, *args, **kwargs):
                def _cancel():
                    cancelled_futures.append(True)
                    return True
                return SimpleNamespace(cancel=_cancel)

            def shutdown(self, wait=True, cancel_futures=False):
                pass

        queue._executor = _NoopExecutor()

        task = queue.submit_task("600519", skills=["bull_trend"])
        self.assertTrue(queue.is_analyzing("600519", skills=["bull_trend"]))
        token = queue._cancel_tokens.get(task.task_id)
        self.assertIsNotNone(token)
        self.assertFalse(token.is_cancelled())

        cancelled = queue.cancel_task(task.task_id)
        self.assertIsNotNone(cancelled)
        self.assertEqual(cancelled.status, TaskStatus.CANCELLED)
        self.assertTrue(token.is_cancelled())
        self.assertEqual(cancelled_futures, [True])
        self.assertFalse(queue.is_analyzing("600519", skills=["bull_trend"]))

        # Re-submitting the same stock + strategy succeeds immediately after cancellation
        resubmitted = queue.submit_task("600519", skills=["bull_trend"])
        self.assertNotEqual(resubmitted.task_id, task.task_id)
        self.assertEqual(resubmitted.status, TaskStatus.PENDING)

    def test_execute_task_cancelled_mid_flight_stays_cancelled_not_failed(self) -> None:
        from src.core.stock_execution_context import CancelledError, get_current_stock_cancellation
        from src.services.task_queue import TaskStatus

        queue = AnalysisTaskQueue(max_workers=1)

        class _NoopExecutor:
            def submit(self, fn, *args, **kwargs):
                return SimpleNamespace(cancel=lambda: False)

            def shutdown(self, wait=True, cancel_futures=False):
                pass

        queue._executor = _NoopExecutor()
        task = queue.submit_task("600519", skills=["bull_trend"])

        class _CancellingService:
            def analyze_stock(self, **kwargs):
                tok = get_current_stock_cancellation()
                assert tok is not None
                queue.cancel_task(task.task_id)
                tok.check_cancelled("mid-flight cancel")
                raise AssertionError("should have raised CancelledError")

        with patch("src.services.analysis_service.AnalysisService", return_value=_CancellingService()):
            result = queue._execute_task(
                task.task_id,
                "600519",
                "detailed",
                False,
                skills=["bull_trend"],
            )

        self.assertIsNone(result)
        stored = queue.get_task(task.task_id)
        self.assertIsNotNone(stored)
        self.assertEqual(stored.status, TaskStatus.CANCELLED)
        self.assertIsNone(stored.error)
        self.assertFalse(queue.is_analyzing("600519", skills=["bull_trend"]))


class AnalysisCachedReuseTestCase(unittest.TestCase):
    @staticmethod
    def _make_record(
        *,
        record_id: int,
        code: str,
        created_at: datetime,
        skills: list[str] | None,
        stock_name: str = "测试股票",
    ) -> SimpleNamespace:
        snapshot = {"skills": skills} if skills else {}
        return SimpleNamespace(
            id=record_id,
            query_id=f"q-{record_id}",
            code=code,
            name=stock_name,
            report_type="detailed",
            sentiment_score=76,
            operation_advice="分批低吸",
            trend_prediction="震荡偏多",
            analysis_summary="量价结构完整，沿均线温和上行。",
            raw_result=json.dumps(
                {
                    "code": code,
                    "name": stock_name,
                    "sentiment_score": 76,
                    "operation_advice": "分批低吸",
                    "trend_prediction": "震荡偏多",
                    "analysis_summary": "量价结构完整，沿均线温和上行。",
                },
                ensure_ascii=False,
            ),
            context_snapshot=json.dumps(snapshot, ensure_ascii=False),
            created_at=created_at,
        )

    def _service_with_records(self, records: list[SimpleNamespace]):
        from src.services.analysis_service import AnalysisService

        svc = AnalysisService.__new__(AnalysisService)
        svc.last_error = None
        svc.repo = SimpleNamespace(
            get_list=lambda code=None, days=7, limit=30: [
                r for r in records if code is None or r.code == code
            ]
        )
        return svc

    def test_reuse_within_10_minutes_matches_strategy_only(self) -> None:
        tz_cst = timezone(timedelta(hours=8))
        # Monday 10:30 CST (CN intraday trading)
        now = datetime(2026, 6, 1, 10, 30, tzinfo=tz_cst)
        rec_5m = self._make_record(
            record_id=101,
            code="600519",
            created_at=datetime(2026, 6, 1, 10, 25, tzinfo=tz_cst),
            skills=["bull_trend"],
            stock_name="贵州茅台",
        )
        svc = self._service_with_records([rec_5m])

        reused = svc._try_reuse_cached_report(
            stock_code="600519",
            skills=["bull_trend"],
            report_type="detailed",
            report_language="zh",
            query_id="q-new",
            trace_id="t-new",
            now=now,
        )
        self.assertIsNotNone(reused)
        self.assertTrue(reused["reused_cached_report"])
        self.assertEqual(reused["reused_reason"], "recent_10m")
        self.assertEqual(reused["reused_report_id"], 101)
        self.assertEqual(reused["stock_name"], "贵州茅台")

        # Different strategy must NOT reuse
        diff_strategy = svc._try_reuse_cached_report(
            stock_code="600519",
            skills=["wyckoff_chan_dow"],
            report_type="detailed",
            report_language="zh",
            query_id="q-new-2",
            trace_id="t-new-2",
            now=now,
        )
        self.assertIsNone(diff_strategy)

        # Older than 10 minutes during intraday trading must NOT reuse
        rec_15m = self._make_record(
            record_id=102,
            code="600519",
            created_at=datetime(2026, 6, 1, 10, 14, tzinfo=tz_cst),
            skills=["bull_trend"],
        )
        svc_old = self._service_with_records([rec_15m])
        self.assertIsNone(
            svc_old._try_reuse_cached_report(
                stock_code="600519",
                skills=["bull_trend"],
                report_type="detailed",
                report_language="zh",
                query_id="q-new-3",
                trace_id="t-new-3",
                now=now,
            )
        )

    def test_reuse_market_closed_distinguishes_markets_and_excludes_intraday_reports(self) -> None:
        tz_cst = timezone(timedelta(hours=8))
        # Monday 15:30 CST: CN is POSTMARKET (closed 15:00), HK is still INTRADAY (closes 16:00), US is PREMARKET
        mon_1530 = datetime(2026, 6, 1, 15, 30, tzinfo=tz_cst)

        # 1) CN post-close report at 15:05 CST -> REUSE at 15:30 CST
        cn_post = self._make_record(
            record_id=201,
            code="600519",
            created_at=datetime(2026, 6, 1, 15, 5, tzinfo=tz_cst),
            skills=["wyckoff_chan_dow"],
        )
        reused_cn = self._service_with_records([cn_post])._try_reuse_cached_report(
            stock_code="600519",
            skills=["wyckoff_chan_dow"],
            report_type="detailed",
            report_language="zh",
            query_id="q-cn-post",
            trace_id="t-cn-post",
            now=mon_1530,
        )
        self.assertIsNotNone(reused_cn)
        self.assertEqual(reused_cn["reused_reason"], "market_closed")

        # 2) CN intraday report at 14:30 CST (before close) -> MUST NOT reuse at 15:30 CST
        cn_intraday = self._make_record(
            record_id=202,
            code="600519",
            created_at=datetime(2026, 6, 1, 14, 30, tzinfo=tz_cst),
            skills=["wyckoff_chan_dow"],
        )
        self.assertIsNone(
            self._service_with_records([cn_intraday])._try_reuse_cached_report(
                stock_code="600519",
                skills=["wyckoff_chan_dow"],
                report_type="detailed",
                report_language="zh",
                query_id="q-cn-intra",
                trace_id="t-cn-intra",
                now=mon_1530,
            )
        )

        # 3) HK stock at 15:30 CST (still open until 16:00 HKT!) with report at 15:05 CST -> MUST NOT reuse
        hk_1505 = self._make_record(
            record_id=203,
            code="HK00700",
            created_at=datetime(2026, 6, 1, 15, 5, tzinfo=tz_cst),
            skills=["wyckoff_chan_dow"],
        )
        self.assertIsNone(
            self._service_with_records([hk_1505])._try_reuse_cached_report(
                stock_code="HK00700",
                skills=["wyckoff_chan_dow"],
                report_type="detailed",
                report_language="zh",
                query_id="q-hk-open",
                trace_id="t-hk-open",
                now=mon_1530,
            )
        )

        # 4) HK stock at 16:30 CST (closed) with report at 16:05 CST -> REUSE
        hk_post = self._make_record(
            record_id=204,
            code="HK00700",
            created_at=datetime(2026, 6, 1, 16, 5, tzinfo=tz_cst),
            skills=["wyckoff_chan_dow"],
        )
        reused_hk = self._service_with_records([hk_post])._try_reuse_cached_report(
            stock_code="HK00700",
            skills=["wyckoff_chan_dow"],
            report_type="detailed",
            report_language="zh",
            query_id="q-hk-post",
            trace_id="t-hk-post",
            now=datetime(2026, 6, 1, 16, 30, tzinfo=tz_cst),
        )
        self.assertIsNotNone(reused_hk)
        self.assertEqual(reused_hk["reused_reason"], "market_closed")

        # 5) US stock: report produced Saturday after Friday close -> REUSE on Monday 15:30 CST (premarket),
        #    MUST NOT reuse on Monday 22:30 CST (US intraday 10:30 EDT)
        us_sat = self._make_record(
            record_id=205,
            code="AAPL",
            created_at=datetime(2026, 5, 30, 10, 0, tzinfo=tz_cst),
            skills=["bull_trend"],
        )
        svc_us = self._service_with_records([us_sat])
        reused_us_pre = svc_us._try_reuse_cached_report(
            stock_code="AAPL",
            skills=["bull_trend"],
            report_type="detailed",
            report_language="zh",
            query_id="q-us-pre",
            trace_id="t-us-pre",
            now=mon_1530,
        )
        self.assertIsNotNone(reused_us_pre)
        self.assertEqual(reused_us_pre["reused_reason"], "market_closed")

        us_intraday = svc_us._try_reuse_cached_report(
            stock_code="AAPL",
            skills=["bull_trend"],
            report_type="detailed",
            report_language="zh",
            query_id="q-us-open",
            trace_id="t-us-open",
            now=datetime(2026, 6, 1, 22, 30, tzinfo=tz_cst),
        )
        self.assertIsNone(us_intraday)


if __name__ == "__main__":
    unittest.main()
