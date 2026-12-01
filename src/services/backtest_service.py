# -*- coding: utf-8 -*-
"""Backtest orchestration service."""

from __future__ import annotations

import json
import logging
from datetime import date, datetime, timedelta
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy import and_, select

from data_provider.base import canonical_stock_code, normalize_stock_code
from src.config import get_config
from src.core.backtest_engine import OVERALL_SENTINEL_CODE, BacktestEngine, EvaluationConfig
from src.market_phase_summary import (
    extract_market_phase_summary,
    normalize_analysis_phase_bucket,
)
from src.repositories.backtest_repo import BacktestRepository
from src.repositories.stock_repo import StockRepository
from src.schemas.decision_action import build_action_fields
from src.services.stock_code_utils import (
    normalize_code as normalize_backtest_code,
    resolve_daily_stock_identity,
    _build_market_code_variants,
    _normalize_code_and_exchange,
)
from src.services.stock_list_parser import AnalysisTarget
from src.services.stock_daily_start_resolver import resolve_stock_daily_start
from src.services.stock_daily_window_resolver import resolve_stock_daily_window
from src.storage import BacktestResult, BacktestSummary, DatabaseManager
from src.utils.data_processing import parse_json_field

logger = logging.getLogger(__name__)


class BacktestService:
    """Service layer to run and query backtests."""

    MAX_DYNAMIC_SUMMARY_ROWS = 2000

    def __init__(self, db_manager: Optional[DatabaseManager] = None):
        self.db = db_manager or DatabaseManager.get_instance()
        self.repo = BacktestRepository(self.db)
        self.stock_repo = StockRepository(self.db)

    def run_backtest(
        self,
        *,
        code: Optional[str] = None,
        force: bool = False,
        eval_window_days: Optional[int] = None,
        min_age_days: Optional[int] = None,
        analysis_date_from: Optional[date] = None,
        analysis_date_to: Optional[date] = None,
        limit: int = 200,
    ) -> Dict[str, Any]:
        config = get_config()

        if analysis_date_from and analysis_date_to and analysis_date_from > analysis_date_to:
            raise ValueError("analysis_date_from cannot be after analysis_date_to")

        query_code = self._normalize_code(code)
        diagnostic_code = self._normalize_code_for_display(code)

        if eval_window_days is None:
            eval_window_days = getattr(config, "backtest_eval_window_days", 10)
        if (
            isinstance(eval_window_days, bool)
            or not isinstance(eval_window_days, int)
            or eval_window_days <= 0
        ):
            raise ValueError("eval_window_days must be a positive integer")
        if min_age_days is None:
            min_age_days = getattr(config, "backtest_min_age_days", 14)

        engine_version = getattr(config, "backtest_engine_version", "v1.1")
        neutral_band_pct = float(getattr(config, "backtest_neutral_band_pct", 2.0))

        eval_config = EvaluationConfig(
            eval_window_days=int(eval_window_days),
            neutral_band_pct=neutral_band_pct,
            engine_version=str(engine_version),
        )

        limit_int = int(limit)
        candidates = self._get_run_candidates(
            code=query_code,
            min_age_days=int(min_age_days),
            limit=limit_int,
            eval_window_days=int(eval_window_days),
            engine_version=str(engine_version),
            force=force,
            analysis_date_from=analysis_date_from,
            analysis_date_to=analysis_date_to,
        )

        processed = 0
        completed = 0
        insufficient = 0
        errors = 0
        touched_codes: set[str] = set()

        results_to_save: List[BacktestResult] = []

        for analysis in candidates:
            processed += 1
            normalized_code = self._normalize_summary_code(analysis.code)
            if normalized_code:
                touched_codes.add(normalized_code)

            try:
                analysis_date = self._resolve_analysis_date(analysis)
                if analysis_date is None:
                    errors += 1
                    results_to_save.append(
                        BacktestResult(
                            analysis_history_id=analysis.id,
                            code=analysis.code,
                            eval_window_days=int(eval_window_days),
                            engine_version=str(engine_version),
                            eval_status="error",
                            evaluated_at=datetime.now(),
                            operation_advice=analysis.operation_advice,
                        )
                    )
                    continue
                start_resolution = resolve_stock_daily_start(
                    stock_code=analysis.code,
                    context_snapshot=analysis.context_snapshot,
                    analysis_date=analysis_date,
                    engine_version=str(engine_version),
                )
                daily_identity = start_resolution.identity
                daily_code_candidates = (
                    list(daily_identity.code_candidates)
                    if daily_identity is not None
                    else []
                )
                expected_start_date = start_resolution.expected_start_date
                local_start_date = start_resolution.backtest_start_date
                daily_window = None
                if local_start_date is not None:
                    daily_window = resolve_stock_daily_window(
                        stock_repo=self.stock_repo,
                        code_candidates=daily_code_candidates,
                        expected_start_date=local_start_date,
                        eval_window_days=int(eval_window_days),
                    )

                if (
                    daily_identity is not None
                    and expected_start_date is not None
                    and (
                        daily_window is None
                        or (
                            len(daily_window.forward_bars) < int(eval_window_days)
                            and self._has_enough_elapsed_weekdays(
                                expected_start_date,
                                int(eval_window_days),
                            )
                        )
                    )
                ):
                    self._try_fill_daily_data(
                        code=daily_identity.refill_code,
                        analysis_date=expected_start_date,
                        eval_window_days=eval_window_days,
                    )
                    daily_window = resolve_stock_daily_window(
                        stock_repo=self.stock_repo,
                        code_candidates=daily_code_candidates,
                        expected_start_date=expected_start_date,
                        eval_window_days=int(eval_window_days),
                    )

                if daily_window is None:
                    insufficient += 1
                    results_to_save.append(
                        BacktestResult(
                            analysis_history_id=analysis.id,
                            code=analysis.code,
                            analysis_date=analysis_date,
                            eval_window_days=int(eval_window_days),
                            engine_version=str(engine_version),
                            eval_status="insufficient_data",
                            evaluated_at=datetime.now(),
                            operation_advice=analysis.operation_advice,
                        )
                    )
                    continue

                evaluation = BacktestEngine.evaluate_single(
                    operation_advice=analysis.operation_advice,
                    analysis_date=daily_window.start_bar.date,
                    start_price=float(daily_window.start_bar.close),
                    forward_bars=daily_window.forward_bars,
                    stop_loss=analysis.stop_loss,
                    take_profit=analysis.take_profit,
                    config=eval_config,
                )

                status = evaluation.get("eval_status")
                if status == "insufficient_data":
                    insufficient += 1
                elif status == "completed":
                    completed += 1
                else:
                    errors += 1

                results_to_save.append(
                    BacktestResult(
                        analysis_history_id=analysis.id,
                        code=analysis.code,
                        analysis_date=analysis_date,
                        eval_window_days=int(evaluation.get("eval_window_days") or eval_window_days),
                        engine_version=str(evaluation.get("engine_version") or engine_version),
                        eval_status=str(evaluation.get("eval_status") or "error"),
                        evaluated_at=datetime.now(),
                        operation_advice=evaluation.get("operation_advice"),
                        position_recommendation=evaluation.get("position_recommendation"),
                        start_price=evaluation.get("start_price"),
                        end_close=evaluation.get("end_close"),
                        max_high=evaluation.get("max_high"),
                        min_low=evaluation.get("min_low"),
                        stock_return_pct=evaluation.get("stock_return_pct"),
                        direction_expected=evaluation.get("direction_expected"),
                        direction_correct=evaluation.get("direction_correct"),
                        outcome=evaluation.get("outcome"),
                        stop_loss=evaluation.get("stop_loss"),
                        take_profit=evaluation.get("take_profit"),
                        hit_stop_loss=evaluation.get("hit_stop_loss"),
                        hit_take_profit=evaluation.get("hit_take_profit"),
                        first_hit=evaluation.get("first_hit"),
                        first_hit_date=evaluation.get("first_hit_date"),
                        first_hit_trading_days=evaluation.get("first_hit_trading_days"),
                        simulated_entry_price=evaluation.get("simulated_entry_price"),
                        simulated_exit_price=evaluation.get("simulated_exit_price"),
                        simulated_exit_reason=evaluation.get("simulated_exit_reason"),
                        simulated_return_pct=evaluation.get("simulated_return_pct"),
                    )
                )

            except Exception as exc:
                errors += 1
                logger.error(f"Backtest failed: {analysis.code}#{analysis.id}: {exc}")
                results_to_save.append(
                    BacktestResult(
                        analysis_history_id=analysis.id,
                        code=analysis.code,
                        analysis_date=self._resolve_analysis_date(analysis),
                        eval_window_days=int(eval_window_days),
                        engine_version=str(engine_version),
                        eval_status="error",
                        evaluated_at=datetime.now(),
                        operation_advice=analysis.operation_advice,
                    )
                )

        saved = 0
        if results_to_save:
            saved = self.repo.save_results_batch(results_to_save, replace_existing=force)

        if saved:
            self._recompute_summaries(
                touched_codes=sorted(touched_codes),
                eval_window_days=int(eval_window_days),
                engine_version=str(engine_version),
            )

        has_matching_analysis = False
        aligned_existing_result_dates = 0
        has_analysis_date_filter = analysis_date_from is not None or analysis_date_to is not None
        if not force and has_analysis_date_filter:
            aligned_existing_result_dates = self.repo.align_existing_result_dates(
                code=query_code,
                min_age_days=int(min_age_days),
                eval_window_days=int(eval_window_days),
                engine_version=str(engine_version),
                analysis_date_from=analysis_date_from,
                analysis_date_to=analysis_date_to,
            )
        if not force and processed == 0:
            has_matching_analysis = self._has_matching_analysis_for_run(
                code=query_code,
                min_age_days=int(min_age_days),
                eval_window_days=int(eval_window_days),
                engine_version=str(engine_version),
                analysis_date_from=analysis_date_from,
                analysis_date_to=analysis_date_to,
            )

        diagnostics = self._build_run_diagnostics(
            code=diagnostic_code,
            eval_window_days=int(eval_window_days),
            min_age_days=int(min_age_days),
            limit=limit_int,
            analysis_date_from=analysis_date_from,
            analysis_date_to=analysis_date_to,
            processed=processed,
            saved=saved,
            completed=completed,
            insufficient=insufficient,
            errors=errors,
            has_matching_analysis=has_matching_analysis,
            aligned_existing_result_dates=aligned_existing_result_dates,
        )

        return {
            "processed": processed,
            "saved": saved,
            "completed": completed,
            "insufficient": insufficient,
            "errors": errors,
            "applied_eval_window_days": int(eval_window_days),
            "message": diagnostics.get("message"),
            "diagnostics": diagnostics,
        }

    def _get_run_candidates(
        self,
        *,
        code: Optional[str],
        min_age_days: int,
        limit: int,
        eval_window_days: int,
        engine_version: str,
        force: bool,
        analysis_date_from: Optional[date],
        analysis_date_to: Optional[date],
    ) -> List[Any]:
        if limit <= 0:
            return []

        if analysis_date_from is None and analysis_date_to is None:
            return self.repo.get_candidates(
                code=code,
                min_age_days=min_age_days,
                limit=limit,
                eval_window_days=eval_window_days,
                engine_version=engine_version,
                force=force,
            )

        matched: List[Any] = []
        offset = 0
        page_size = min(max(limit, 200), 1000)

        while len(matched) < limit:
            batch = self.repo.get_candidates(
                code=code,
                min_age_days=min_age_days,
                limit=page_size,
                offset=offset,
                eval_window_days=eval_window_days,
                engine_version=engine_version,
                force=force,
            )
            if not batch:
                break

            matched.extend(
                self._filter_candidates_by_analysis_date(
                    batch,
                    analysis_date_from=analysis_date_from,
                    analysis_date_to=analysis_date_to,
                )
            )
            offset += len(batch)
            if len(batch) < page_size:
                break

        return matched[:limit]

    def _has_matching_analysis_for_run(
        self,
        *,
        code: Optional[str],
        min_age_days: int,
        eval_window_days: int,
        engine_version: str,
        analysis_date_from: Optional[date],
        analysis_date_to: Optional[date],
    ) -> bool:
        """Check if historical analysis rows match the same run filters, ignoring backtest history."""
        if analysis_date_from is None and analysis_date_to is None:
            return bool(
                self.repo.get_candidates(
                    code=code,
                    min_age_days=min_age_days,
                    limit=1,
                    eval_window_days=eval_window_days,
                    engine_version=engine_version,
                    force=True,
                )
            )

        return len(
            self._get_run_candidates(
                code=code,
                min_age_days=min_age_days,
                limit=1,
                eval_window_days=eval_window_days,
                engine_version=engine_version,
                force=True,
                analysis_date_from=analysis_date_from,
                analysis_date_to=analysis_date_to,
            )
        ) > 0

    def _filter_candidates_by_analysis_date(
        self,
        candidates: List[Any],
        *,
        analysis_date_from: Optional[date],
        analysis_date_to: Optional[date],
    ) -> List[Any]:
        if analysis_date_from is None and analysis_date_to is None:
            return candidates

        filtered: List[Any] = []
        for analysis in candidates:
            analysis_date = self._resolve_analysis_date(analysis)
            if analysis_date is None:
                continue
            if analysis_date_from is not None and analysis_date < analysis_date_from:
                continue
            if analysis_date_to is not None and analysis_date > analysis_date_to:
                continue
            filtered.append(analysis)
        return filtered

    @staticmethod
    def _normalize_code(code: Optional[str]) -> Optional[str]:
        if not code:
            return None

        identity = resolve_daily_stock_identity(str(code).strip())
        if identity is None:
            raise ValueError(f"非法股票代码格式: {code}")
        return identity.normalized_code

    @staticmethod
    def _normalize_summary_code(code: Optional[str]) -> Optional[str]:
        if not code:
            return None
        raw_code = str(code).strip()
        normalized = normalize_stock_code(raw_code)
        backtest_normalized = normalize_backtest_code(raw_code)
        if raw_code.upper().startswith("SS") and backtest_normalized and backtest_normalized != normalized:
            normalized = backtest_normalized
        return canonical_stock_code(normalized or raw_code)

    @staticmethod
    def _normalize_code_for_display(code: Optional[str]) -> Optional[str]:
        return BacktestService._normalize_code(code)

    @staticmethod
    def _validated_read_candidates(code: Optional[str], target: AnalysisTarget) -> tuple[str, ...]:
        """Format a frozen stock target, without index-based market discovery.

        CN's normal writer stores numeric summaries and may store numeric
        details. Admit only that target's writer key; repository checks its
        linked analysis ownership. Offshore suffixes are never stripped.
        """
        if (not isinstance(target, AnalysisTarget) or target.asset_type != "stock"
                or target.raw_input != code or not target.normalized_code):
            raise ValueError("Backtest read lost its validated stock target")
        base, exchange = target.normalized_code, target.exchange
        if exchange in {"SH", "SZ", "BJ", "HK"}:
            expected = f"{exchange.lower()}{base}"
        elif exchange in {"T", "KS", "KQ", "TW", "TWO"}:
            expected = base
        elif exchange == "US":
            expected = base.upper().removesuffix(".US")
        else:
            raise ValueError("Unsupported validated backtest exchange")
        canonical = target.canonical_id
        normalized, parsed_exchange = _normalize_code_and_exchange(canonical)
        if canonical != expected or normalized is None or (exchange != "US" and parsed_exchange != exchange):
            raise ValueError("Inconsistent validated backtest identity")
        candidates = [canonical, canonical.upper()]
        candidates.extend(_build_market_code_variants(canonical, normalized, exchange))
        writer_code = BacktestService._normalize_summary_code(canonical)
        if exchange in {"SH", "SZ", "BJ"} and writer_code == normalized:
            candidates.append(writer_code)
        return tuple(dict.fromkeys(value for value in candidates
                                   if not value.isdigit() or value == writer_code and exchange in {"SH", "SZ", "BJ"}))

    @staticmethod
    def _read_identity(code, analysis_target, *, analysis_date_from, analysis_date_to, analysis_phase):
        if analysis_target is None:
            return BacktestService._normalize_code(code), {}
        # This internal seam is for the tool's cached summary and paginated read,
        # not dynamic date/phase aggregation. Never silently drop its constraint.
        if analysis_date_from is not None or analysis_date_to is not None or analysis_phase is not None:
            raise ValueError("Validated backtest tool reads do not support dynamic filters")
        candidates = BacktestService._validated_read_candidates(code, analysis_target)
        return code, {"code_candidates": candidates}

    @staticmethod
    def _build_run_diagnostics(
        *,
        code: Optional[str],
        eval_window_days: int,
        min_age_days: int,
        limit: int,
        analysis_date_from: Optional[date],
        analysis_date_to: Optional[date],
        processed: int,
        saved: int,
        completed: int,
        insufficient: int,
        errors: int,
        has_matching_analysis: bool = False,
        aligned_existing_result_dates: int = 0,
    ) -> Dict[str, Any]:
        diagnostics: Dict[str, Any] = {
            "code": code,
            "eval_window_days": eval_window_days,
            "min_age_days": min_age_days,
            "limit": limit,
            "analysis_date_from": analysis_date_from.isoformat() if analysis_date_from else None,
            "analysis_date_to": analysis_date_to.isoformat() if analysis_date_to else None,
        }
        if aligned_existing_result_dates:
            diagnostics["aligned_existing_result_dates"] = aligned_existing_result_dates

        message: Optional[str] = None
        if processed == 0:
            if has_matching_analysis:
                diagnostics["empty_reason"] = "no_new_results"
                message = "历史分析记录已存在，当前筛选条件下没有新的回测任务可执行。"
            else:
                diagnostics["empty_reason"] = "no_matching_analysis"
                message = "未找到符合条件的历史分析记录，请检查股票代码、分析日期范围、最小天龄或是否已生成历史分析。"
        elif completed == 0 and insufficient > 0 and errors == 0:
            diagnostics["empty_reason"] = "insufficient_daily_data"
            message = "已找到历史分析记录，但可用日线行情不足，无法完成回测。"
        elif completed == 0 and errors > 0:
            diagnostics["empty_reason"] = "evaluation_error"
            message = "已找到历史分析记录，但回测计算失败，请查看后端日志或放宽筛选条件。"
        elif saved == 0 and completed == 0:
            diagnostics["empty_reason"] = "no_new_results"
            message = "当前所有可评估记录均已结算，暂无新增回测结果。"

        if message:
            diagnostics["message"] = message
        return diagnostics

    def get_recent_evaluations(
        self,
        *,
        code: Optional[str],
        codes: Optional[List[str]] = None,
        eval_window_days: Optional[int] = None,
        eval_status: Optional[str] = None,
        skill: Optional[str] = None,
        include_pending: bool = False,
        limit: int = 50,
        page: int = 1,
        analysis_date_from: Optional[date] = None,
        analysis_date_to: Optional[date] = None,
        analysis_phase: Optional[str] = None,
        analysis_target: Optional[AnalysisTarget] = None,
    ) -> Dict[str, Any]:
        config = get_config()
        engine_version = str(getattr(config, "backtest_engine_version", "v1.1"))
        code, identity_kwargs = self._read_identity(
            code, analysis_target, analysis_date_from=analysis_date_from,
            analysis_date_to=analysis_date_to, analysis_phase=analysis_phase,
        )
        normalized_codes = self._normalize_codes_list(codes)
        skill_filter = self._normalize_skill_filter(skill)

        phase_bucket = self._normalize_phase_filter(analysis_phase)
        if eval_window_days is None and (
            analysis_date_from is not None
            or analysis_date_to is not None
            or phase_bucket is not None
            or skill_filter is not None
        ):
            eval_window_days = self._infer_eval_window_for_query(
                code=code,
                engine_version=engine_version,
                analysis_date_from=analysis_date_from,
                analysis_date_to=analysis_date_to,
            )

        pending_items: List[Dict[str, Any]] = []
        if include_pending and page == 1 and analysis_target is None:
            target_window = int(
                eval_window_days
                if eval_window_days is not None
                else getattr(config, "backtest_eval_window_days", 10)
            )
            pending_items = self.get_pending_verifications(
                code=code,
                codes=normalized_codes,
                eval_window_days=target_window,
                engine_version=engine_version,
                skill_filter=skill_filter,
                phase_bucket=phase_bucket,
                limit=200,
            )

        if phase_bucket is not None or skill_filter is not None:
            res = self._get_recent_evaluations_filtered(
                code=code,
                codes=normalized_codes,
                eval_window_days=eval_window_days,
                eval_status=eval_status,
                engine_version=engine_version,
                limit=limit,
                page=page,
                analysis_date_from=analysis_date_from,
                analysis_date_to=analysis_date_to,
                phase_bucket=phase_bucket,
                skill_filter=skill_filter,
            )
            res["pending_items"] = pending_items
            return res

        offset = max(page - 1, 0) * limit
        rows, total = self.repo.get_results_paginated(
            code=code,
            codes=normalized_codes,
            eval_window_days=eval_window_days,
            engine_version=engine_version,
            eval_status=eval_status,
            analysis_date_from=analysis_date_from,
            analysis_date_to=analysis_date_to,
            days=None,
            offset=offset,
            limit=limit,
            **identity_kwargs,
        )
        items = []
        for result, stock_name, trend_prediction, _created_at, context_snapshot, raw_result, report_type, analysis_sentiment_score in rows:
            summary = extract_market_phase_summary(context_snapshot)
            items.append(
                self._result_to_dict(
                    result,
                    stock_name,
                    trend_prediction,
                    market_phase_summary=summary,
                    market_phase=self._phase_bucket_from_summary(summary),
                    raw_result=raw_result,
                    report_type=report_type,
                    analysis_sentiment_score=analysis_sentiment_score,
                    skills=self._extract_skills_from_snapshot(context_snapshot),
                )
            )
        return {"total": total, "page": page, "limit": limit, "items": items, "pending_items": pending_items}

    def get_summary(
        self,
        *,
        scope: str,
        code: Optional[str],
        codes: Optional[List[str]] = None,
        skill: Optional[str] = None,
        eval_window_days: Optional[int] = None,
        analysis_date_from: Optional[date] = None,
        analysis_date_to: Optional[date] = None,
        analysis_phase: Optional[str] = None,
        analysis_target: Optional[AnalysisTarget] = None,
    ) -> Optional[Dict[str, Any]]:
        config = get_config()
        engine_version = str(getattr(config, "backtest_engine_version", "v1.1"))
        if analysis_target is not None and scope != "stock":
            raise ValueError("Validated backtest identity requires stock scope")
        code, identity_kwargs = self._read_identity(
            code, analysis_target, analysis_date_from=analysis_date_from,
            analysis_date_to=analysis_date_to, analysis_phase=analysis_phase,
        )
        normalized_codes = self._normalize_codes_list(codes)
        skill_filter = self._normalize_skill_filter(skill)
        lookup_code = OVERALL_SENTINEL_CODE if scope == "overall" else code

        phase_bucket = self._normalize_phase_filter(analysis_phase)
        has_dynamic_filter = (
            analysis_date_from is not None
            or analysis_date_to is not None
            or phase_bucket is not None
            or normalized_codes is not None
            or skill_filter is not None
        )
        if has_dynamic_filter:
            if eval_window_days is None:
                eval_window_days = self._infer_eval_window_for_query(
                    code=code,
                    engine_version=engine_version,
                    analysis_date_from=analysis_date_from,
                    analysis_date_to=analysis_date_to,
                )
            ew = int(eval_window_days) if eval_window_days is not None else None
            count = self.repo.count_results(
                code=code,
                codes=normalized_codes,
                eval_window_days=ew,
                engine_version=engine_version,
                analysis_date_from=analysis_date_from,
                analysis_date_to=analysis_date_to,
            )
            if count > self.MAX_DYNAMIC_SUMMARY_ROWS:
                if phase_bucket is not None:
                    raise ValueError(
                        "Phase-filtered summary candidate set matches too many rows; "
                        "narrow the analysis date range, stock code, or evaluation window."
                    )
                raise ValueError("Date-filtered summary matches too many rows; narrow the analysis date range or stock code.")

            rows_with_ctx_type = self.repo.list_results_with_context_and_type(
                code=code,
                codes=normalized_codes,
                eval_window_days=ew,
                engine_version=engine_version,
                analysis_date_from=analysis_date_from,
                analysis_date_to=analysis_date_to,
                limit=self.MAX_DYNAMIC_SUMMARY_ROWS + 1,
            )
            if len(rows_with_ctx_type) > self.MAX_DYNAMIC_SUMMARY_ROWS:
                if phase_bucket is not None:
                    raise ValueError(
                        "Phase-filtered summary matches too many rows; narrow the analysis date range or stock code."
                    )
                raise ValueError("Date-filtered summary matches too many rows; narrow the analysis date range or stock code.")

            pre_skill_triples = [
                (row, snapshot, report_type)
                for row, snapshot, report_type in rows_with_ctx_type
                if phase_bucket is None or self._phase_bucket_from_snapshot(snapshot) == phase_bucket
            ]
            filtered_triples = [
                (row, snapshot, report_type)
                for row, snapshot, report_type in pre_skill_triples
                if self._matches_skill_filter(
                    self._extract_skills_from_snapshot(snapshot),
                    report_type,
                    skill_filter,
                )
            ]

            phase_breakdown = None
            raw_phase_counts = None
            if phase_bucket is not None:
                phase_counts = self._phase_counts_from_contexts([snapshot for _, snapshot, _ in filtered_triples])
                phase_breakdown = phase_counts["phase_breakdown"]
                raw_phase_counts = phase_counts["raw_phase_counts"]

            dynamic_summary = self._build_dynamic_summary(
                rows=[row for row, _, _ in filtered_triples],
                scope=scope,
                code=lookup_code,
                eval_window_days=int(eval_window_days) if eval_window_days is not None else None,
                engine_version=engine_version,
                max_rows=self.MAX_DYNAMIC_SUMMARY_ROWS,
                phase_breakdown=phase_breakdown,
                raw_phase_counts=raw_phase_counts,
            )
            dynamic_summary["framework_breakdown"] = self._compute_framework_breakdown(
                rows_with_ctx_type=pre_skill_triples,
                eval_window_days=int(dynamic_summary["eval_window_days"]),
                engine_version=engine_version,
            )
            return dynamic_summary

        summary = self.repo.get_summary(
            scope=scope,
            code=lookup_code,
            eval_window_days=eval_window_days,
            engine_version=engine_version,
            **identity_kwargs,
        )
        if summary is None:
            return None
        summary_dict = self._summary_to_dict(summary)
        if analysis_target is None:
            summary_window = int(summary_dict["eval_window_days"])
            row_count = self.repo.count_results(
                code=code if scope == "stock" else None,
                eval_window_days=summary_window,
                engine_version=engine_version,
            )
            if row_count <= self.MAX_DYNAMIC_SUMMARY_ROWS:
                rows_with_ctx_type = self.repo.list_results_with_context_and_type(
                    code=code if scope == "stock" else None,
                    eval_window_days=summary_window,
                    engine_version=engine_version,
                    limit=self.MAX_DYNAMIC_SUMMARY_ROWS,
                )
                summary_dict["framework_breakdown"] = self._compute_framework_breakdown(
                    rows_with_ctx_type=rows_with_ctx_type,
                    eval_window_days=summary_window,
                    engine_version=engine_version,
                )
        return summary_dict

    def get_global_summary(self, *, eval_window_days: Optional[int] = None) -> Optional[Dict[str, Any]]:
        """Return overall backtest metrics normalized for Agent memory consumers."""
        return self._normalize_learning_summary(
            self.get_summary(scope="overall", code=None, eval_window_days=eval_window_days)
        )

    def get_stock_summary(self, code: str, *, eval_window_days: Optional[int] = None) -> Optional[Dict[str, Any]]:
        """Return per-stock backtest metrics normalized for Agent memory consumers."""
        return self._normalize_learning_summary(
            self.get_summary(scope="stock", code=code, eval_window_days=eval_window_days)
        )

    def get_skill_summary(self, skill_id: str, *, eval_window_days: Optional[int] = None) -> Optional[Dict[str, Any]]:
        """Return skill-like summary metrics for Agent memory consumers.

        The current backtest storage layer only persists overall / per-stock rollups.
        Re-using the overall rollup here would fabricate skill-specific performance
        and mislead auto-weighting. Until real skill-tagged summaries exist, return
        ``None`` so downstream callers fall back to neutral weighting.
        """
        return None

    def get_strategy_summary(self, strategy_id: str, *, eval_window_days: Optional[int] = None) -> Optional[Dict[str, Any]]:
        """Compatibility wrapper for legacy strategy-based callers."""
        summary = self.get_skill_summary(strategy_id, eval_window_days=eval_window_days)
        if summary is None:
            return None
        normalized = dict(summary)
        normalized["strategy_id"] = strategy_id
        return normalized

    def _infer_eval_window_for_query(
        self,
        *,
        code: Optional[str],
        engine_version: str,
        analysis_date_from: Optional[date],
        analysis_date_to: Optional[date],
    ) -> Optional[int]:
        windows = self.repo.get_distinct_eval_windows(
            code=code,
            engine_version=engine_version,
            analysis_date_from=analysis_date_from,
            analysis_date_to=analysis_date_to,
        )
        return windows[0] if windows else None

    def _get_recent_evaluations_filtered(
        self,
        *,
        code: Optional[str],
        codes: Optional[List[str]] = None,
        eval_window_days: Optional[int],
        eval_status: Optional[str] = None,
        engine_version: str,
        limit: int,
        page: int,
        analysis_date_from: Optional[date],
        analysis_date_to: Optional[date],
        phase_bucket: Optional[str],
        skill_filter: Optional[str] = None,
    ) -> Dict[str, Any]:
        page_offset = max(page - 1, 0) * limit
        batch_size = max(100, min(500, limit * 4))
        sql_offset = 0
        scanned = 0
        matched_total = 0
        page_rows: List[
            Tuple[
                BacktestResult,
                Optional[str],
                Optional[str],
                Optional[Dict[str, Any]],
                str,
                Optional[str],
                Optional[str],
                Optional[int],
                Optional[List[str]],
            ]
        ] = []

        while True:
            remaining_probe_rows = self.MAX_DYNAMIC_SUMMARY_ROWS + 1 - scanned
            if remaining_probe_rows <= 0:
                raise ValueError("Phase-filtered results match too many rows; narrow the analysis date range or stock code.")
            batch_limit = min(batch_size, remaining_probe_rows)
            batch = self.repo.get_results_with_context_batch(
                code=code,
                codes=codes,
                eval_window_days=eval_window_days,
                eval_status=eval_status,
                engine_version=engine_version,
                analysis_date_from=analysis_date_from,
                analysis_date_to=analysis_date_to,
                days=None,
                offset=sql_offset,
                limit=batch_limit,
            )
            if not batch:
                break
            scanned += len(batch)
            if scanned > self.MAX_DYNAMIC_SUMMARY_ROWS:
                raise ValueError("Phase-filtered results match too many rows; narrow the analysis date range or stock code.")
            sql_offset += len(batch)
            for (
                result,
                stock_name,
                trend_prediction,
                _created_at,
                context_snapshot,
                raw_result,
                report_type,
                analysis_sentiment_score,
            ) in batch:
                summary = extract_market_phase_summary(context_snapshot)
                bucket = self._phase_bucket_from_summary(summary)
                if phase_bucket is not None and bucket != phase_bucket:
                    continue
                skills = self._extract_skills_from_snapshot(context_snapshot)
                if not self._matches_skill_filter(skills, report_type, skill_filter):
                    continue
                if matched_total >= page_offset and len(page_rows) < limit:
                    page_rows.append(
                        (
                            result,
                            stock_name,
                            trend_prediction,
                            summary,
                            bucket,
                            raw_result,
                            report_type,
                            analysis_sentiment_score,
                            skills,
                        )
                    )
                matched_total += 1
            if len(batch) < batch_limit:
                break

        items = [
            self._result_to_dict(
                result,
                stock_name,
                trend_prediction,
                market_phase_summary=summary,
                market_phase=bucket,
                raw_result=raw_result,
                report_type=report_type,
                analysis_sentiment_score=analysis_sentiment_score,
                skills=skills,
            )
            for result, stock_name, trend_prediction, summary, bucket, raw_result, report_type, analysis_sentiment_score, skills in page_rows
        ]
        return {"total": matched_total, "page": page, "limit": limit, "items": items}

    def get_pending_verifications(
        self,
        *,
        code: Optional[str] = None,
        codes: Optional[List[str]] = None,
        eval_window_days: int = 10,
        engine_version: str = "v1.1",
        skill_filter: Optional[str] = None,
        phase_bucket: Optional[str] = None,
        limit: int = 12,
    ) -> List[Dict[str, Any]]:
        """Return recent unmatured stock analyses with local trading-day progress (zero network I/O)."""
        candidates = self.repo.get_pending_candidates(
            code=code,
            codes=codes,
            eval_window_days=int(eval_window_days),
            engine_version=engine_version,
            limit=max(limit * 3, 24),
        )
        pending: List[Dict[str, Any]] = []
        for analysis in candidates:
            if len(pending) >= limit:
                break
            report_type = getattr(analysis, "report_type", None)
            snapshot = getattr(analysis, "context_snapshot", None)
            if phase_bucket is not None and self._phase_bucket_from_snapshot(snapshot) != phase_bucket:
                continue
            skills = self._extract_skills_from_snapshot(snapshot)
            if not self._matches_skill_filter(skills, report_type, skill_filter):
                continue

            analysis_date = self._resolve_analysis_date(analysis)
            elapsed_days = 0
            start_price: Optional[float] = None
            latest_close: Optional[float] = None
            floating_return_pct: Optional[float] = None

            if analysis_date is not None:
                try:
                    start_resolution = resolve_stock_daily_start(
                        stock_code=analysis.code,
                        context_snapshot=snapshot,
                        analysis_date=analysis_date,
                        engine_version=engine_version,
                    )
                    daily_identity = start_resolution.identity
                    local_start_date = start_resolution.backtest_start_date
                    if daily_identity is not None and local_start_date is not None:
                        daily_window = resolve_stock_daily_window(
                            stock_repo=self.stock_repo,
                            code_candidates=list(daily_identity.code_candidates),
                            expected_start_date=local_start_date,
                            eval_window_days=int(eval_window_days),
                        )
                        if daily_window is not None:
                            start_price = (
                                float(daily_window.start_bar.close)
                                if daily_window.start_bar.close is not None
                                else None
                            )
                            elapsed_days = min(len(daily_window.forward_bars), int(eval_window_days))
                            if daily_window.forward_bars and daily_window.forward_bars[-1].close is not None:
                                latest_close = float(daily_window.forward_bars[-1].close)
                            if start_price and start_price > 0 and latest_close is not None:
                                floating_return_pct = round(
                                    (latest_close - start_price) / start_price * 100, 2
                                )
                except Exception as exc:
                    logger.debug("Pending verification progress probe skipped for %s: %s", analysis.code, exc)

            parsed_raw = parse_json_field(getattr(analysis, "raw_result", None))
            raw = parsed_raw if isinstance(parsed_raw, dict) else {}
            action_fields = build_action_fields(
                operation_advice=raw.get("operation_advice") or getattr(analysis, "operation_advice", None),
                explicit_action=raw.get("action"),
                report_type=report_type,
                report_language=raw.get("report_language"),
                sentiment_score=(
                    raw.get("sentiment_score")
                    if raw.get("sentiment_score") is not None
                    else getattr(analysis, "sentiment_score", None)
                ),
                guardrail_reason=raw.get("guardrail_reason") or raw.get("downgrade_reason"),
                align_with_score=True,
            )
            position_rec = BacktestEngine.infer_position_recommendation(
                getattr(analysis, "operation_advice", None) or action_fields.get("action_label")
            )
            remaining_days = max(0, int(eval_window_days) - elapsed_days)
            pending.append(
                {
                    "analysis_history_id": int(analysis.id),
                    "code": str(analysis.code),
                    "stock_name": getattr(analysis, "name", None),
                    "analysis_date": analysis_date.isoformat() if analysis_date else None,
                    "eval_window_days": int(eval_window_days),
                    "elapsed_trading_days": elapsed_days,
                    "remaining_trading_days": remaining_days,
                    "operation_advice": getattr(analysis, "operation_advice", None),
                    "action_label": action_fields.get("action_label"),
                    "trend_prediction": getattr(analysis, "trend_prediction", None),
                    "position_recommendation": position_rec,
                    "report_type": report_type,
                    "skills": skills,
                    "start_price": start_price,
                    "latest_close": latest_close,
                    "floating_return_pct": floating_return_pct,
                }
            )
        return pending

    @classmethod
    def _compute_framework_breakdown(
        cls,
        *,
        rows_with_ctx_type: List[Tuple[BacktestResult, Optional[str], Optional[str]]],
        eval_window_days: int,
        engine_version: str,
    ) -> List[Dict[str, Any]]:
        buckets: Dict[str, List[BacktestResult]] = {}
        for row, snapshot, report_type in rows_with_ctx_type:
            if report_type == "market_review":
                continue
            if getattr(row, "engine_version", None) != engine_version:
                continue
            if getattr(row, "eval_window_days", None) != eval_window_days:
                continue
            skills = cls._extract_skills_from_snapshot(snapshot)
            if skills:
                for sid in skills:
                    buckets.setdefault(sid, []).append(row)
            else:
                buckets.setdefault("default", []).append(row)

        core_order = {
            "wyckoff_chan_dow": 0,
            "growth_quality": 1,
            "event_driven": 2,
            "hot_theme": 3,
            "default": 99,
        }
        items: List[Dict[str, Any]] = []
        for sid, bucket_rows in buckets.items():
            agg = BacktestEngine.compute_summary(
                results=bucket_rows,
                scope="framework",
                code=sid,
                eval_window_days=eval_window_days,
                engine_version=engine_version,
            )
            items.append(
                {
                    "id": sid,
                    "total_count": agg["total_evaluations"],
                    "completed_count": agg["completed_count"],
                    "insufficient_count": agg["insufficient_count"],
                    "long_count": agg["long_count"],
                    "cash_count": agg["cash_count"],
                    "win_count": agg["win_count"],
                    "loss_count": agg["loss_count"],
                    "neutral_count": agg["neutral_count"],
                    "direction_accuracy_pct": agg["direction_accuracy_pct"],
                    "win_rate_pct": agg["win_rate_pct"],
                    "avg_stock_return_pct": agg["avg_stock_return_pct"],
                    "avg_simulated_return_pct": agg["avg_simulated_return_pct"],
                    "excess_return_pct": agg["excess_return_pct"],
                    "avg_long_return_pct": agg["avg_long_return_pct"],
                    "cash_avoid_count": agg["cash_avoid_count"],
                    "cash_avoid_rate_pct": agg["cash_avoid_rate_pct"],
                    "avg_cash_avoided_pct": agg["avg_cash_avoided_pct"],
                    "stop_loss_trigger_rate": agg["stop_loss_trigger_rate"],
                    "take_profit_trigger_rate": agg["take_profit_trigger_rate"],
                }
            )
        items.sort(key=lambda x: (core_order.get(x["id"], 50), -int(x["completed_count"]), x["id"]))
        return items

    @classmethod
    def _normalize_codes_list(cls, codes: Optional[List[str]]) -> Optional[List[str]]:
        if codes is None:
            return None
        normalized: List[str] = []
        for raw in codes:
            token = str(raw or "").strip()
            if not token:
                continue
            normalized.append(cls._normalize_code(token))
        return list(dict.fromkeys(code for code in normalized if code))

    @staticmethod
    def _normalize_skill_filter(value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        text = str(value or "").strip()
        if not text or text.lower() == "all":
            return None
        return text

    @staticmethod
    def _matches_skill_filter(
        skills: Optional[List[str]],
        report_type: Optional[str],
        skill_filter: Optional[str],
    ) -> bool:
        if skill_filter is None:
            return True
        if report_type == "market_review":
            return False
        if skill_filter == "default":
            return not skills
        return bool(skills and skill_filter in skills)

    @staticmethod
    def _normalize_phase_filter(value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        text = str(value or "").strip().lower()
        if not text or text == "all":
            return None
        allowed = {"premarket", "intraday", "postmarket", "unknown"}
        if text not in allowed:
            raise ValueError("analysis_phase must be one of premarket, intraday, postmarket, unknown")
        return text

    @staticmethod
    def _phase_bucket_from_summary(summary: Optional[Dict[str, Any]]) -> str:
        if not isinstance(summary, dict):
            return "unknown"
        return normalize_analysis_phase_bucket(summary.get("phase"))

    @classmethod
    def _phase_bucket_from_snapshot(cls, context_snapshot: Optional[str]) -> str:
        return cls._phase_bucket_from_summary(extract_market_phase_summary(context_snapshot))

    @classmethod
    def _phase_counts_from_contexts(cls, snapshots: List[Optional[str]]) -> Dict[str, Dict[str, int]]:
        phase_breakdown = {"premarket": 0, "intraday": 0, "postmarket": 0, "unknown": 0}
        raw_phase_counts: Dict[str, int] = {}
        for snapshot in snapshots:
            summary = extract_market_phase_summary(snapshot)
            raw_phase = str(summary.get("phase")) if isinstance(summary, dict) and summary.get("phase") else "unknown"
            raw_phase_counts[raw_phase] = raw_phase_counts.get(raw_phase, 0) + 1
            bucket = cls._phase_bucket_from_summary(summary)
            phase_breakdown[bucket] = phase_breakdown.get(bucket, 0) + 1
        return {"phase_breakdown": phase_breakdown, "raw_phase_counts": raw_phase_counts}

    def _resolve_analysis_date(self, analysis) -> Optional[date]:
        parsed = self.repo.parse_analysis_date_from_snapshot(analysis.context_snapshot)
        if parsed:
            return parsed
        if getattr(analysis, "created_at", None):
            return analysis.created_at.date()
        logger.warning(
            f"Unable to determine analysis date, skipping record: "
            f"{analysis.code}#{getattr(analysis, 'id', '?')}"
        )
        return None

    @staticmethod
    def _has_enough_elapsed_weekdays(
        start_date: date,
        eval_window_days: int,
        today: Optional[date] = None,
    ) -> bool:
        """Return True if at least ``eval_window_days`` Mon-Fri weekdays have elapsed since ``start_date``.

        When fewer weekdays have elapsed than ``eval_window_days``, no exchange can
        possibly have a complete forward bar window yet, so network K-line backfill
        into future dates would be futile and slow.
        """
        end_date = today or date.today()
        delta_days = (end_date - start_date).days
        if delta_days < eval_window_days:
            return False
        if delta_days >= eval_window_days * 2 + 4:
            return True
        cursor = start_date + timedelta(days=1)
        weekdays = 0
        while cursor <= end_date:
            if cursor.weekday() < 5:
                weekdays += 1
                if weekdays >= eval_window_days:
                    return True
            cursor += timedelta(days=1)
        return False

    def _try_fill_daily_data(self, *, code: str, analysis_date: date, eval_window_days: int) -> None:
        refill_code = str(code or "").strip()
        if not refill_code:
            return

        try:
            from data_provider.base import DataFetcherManager

            # fetch a window that covers start + forward bars without querying future calendar dates
            today = date.today()
            raw_end_date = analysis_date + timedelta(days=max(eval_window_days * 2, 30))
            end_date = min(raw_end_date, today) if today >= analysis_date else raw_end_date
            manager = DataFetcherManager()
            df, source = manager.get_daily_data(
                stock_code=refill_code,
                start_date=analysis_date.strftime("%Y-%m-%d"),
                end_date=end_date.strftime("%Y-%m-%d"),
                days=eval_window_days * 2,
            )
            if df is None or df.empty:
                return
            self.db.save_daily_data(df, code=refill_code, data_source=source)
        except Exception as exc:
            logger.warning(f"Failed to backfill daily data ({refill_code}): {exc}")

    def _recompute_summaries(self, *, touched_codes: List[str], eval_window_days: int, engine_version: str) -> None:
        with self.db.get_session() as session:
            # overall
            overall_rows = session.execute(
                select(BacktestResult).where(
                    and_(
                        BacktestResult.eval_window_days == eval_window_days,
                        BacktestResult.engine_version == engine_version,
                    )
                )
            ).scalars().all()
            overall_data = BacktestEngine.compute_summary(
                results=overall_rows,
                scope="overall",
                code=OVERALL_SENTINEL_CODE,
                eval_window_days=eval_window_days,
                engine_version=engine_version,
            )
            overall_summary = self._build_summary_model(overall_data)
            self.repo.upsert_summary(overall_summary)

            for code in touched_codes:
                normalized_code = self._normalize_summary_code(code)
                if not normalized_code:
                    continue

                code_conditions = BacktestRepository._build_code_conditions(BacktestResult.code, normalized_code)
                rows = session.execute(
                    select(BacktestResult).where(
                        and_(
                            *code_conditions,
                            BacktestResult.eval_window_days == eval_window_days,
                            BacktestResult.engine_version == engine_version,
                        )
                    )
                ).scalars().all()
                data = BacktestEngine.compute_summary(
                    results=rows,
                    scope="stock",
                    code=normalized_code,
                    eval_window_days=eval_window_days,
                    engine_version=engine_version,
                )
                summary = self._build_summary_model(data)
                self.repo.upsert_summary(summary)

    @staticmethod
    def _build_summary_model(summary_data: Dict[str, Any]) -> BacktestSummary:
        return BacktestSummary(
            scope=summary_data.get("scope"),
            code=summary_data.get("code"),
            eval_window_days=summary_data.get("eval_window_days"),
            engine_version=summary_data.get("engine_version"),
            computed_at=datetime.now(),
            total_evaluations=summary_data.get("total_evaluations") or 0,
            completed_count=summary_data.get("completed_count") or 0,
            insufficient_count=summary_data.get("insufficient_count") or 0,
            long_count=summary_data.get("long_count") or 0,
            cash_count=summary_data.get("cash_count") or 0,
            win_count=summary_data.get("win_count") or 0,
            loss_count=summary_data.get("loss_count") or 0,
            neutral_count=summary_data.get("neutral_count") or 0,
            direction_accuracy_pct=summary_data.get("direction_accuracy_pct"),
            win_rate_pct=summary_data.get("win_rate_pct"),
            neutral_rate_pct=summary_data.get("neutral_rate_pct"),
            avg_stock_return_pct=summary_data.get("avg_stock_return_pct"),
            avg_simulated_return_pct=summary_data.get("avg_simulated_return_pct"),
            stop_loss_trigger_rate=summary_data.get("stop_loss_trigger_rate"),
            take_profit_trigger_rate=summary_data.get("take_profit_trigger_rate"),
            ambiguous_rate=summary_data.get("ambiguous_rate"),
            avg_days_to_first_hit=summary_data.get("avg_days_to_first_hit"),
            advice_breakdown_json=json.dumps(summary_data.get("advice_breakdown") or {}, ensure_ascii=False),
            diagnostics_json=json.dumps(summary_data.get("diagnostics") or {}, ensure_ascii=False),
        )

    @staticmethod
    def _extract_skills_from_snapshot(context_snapshot: Any) -> Optional[List[str]]:
        snapshot = parse_json_field(context_snapshot)
        if not isinstance(snapshot, dict):
            return None
        raw_skills = snapshot.get("skills")
        if not raw_skills and isinstance(snapshot.get("enhanced_context"), dict):
            raw_skills = snapshot["enhanced_context"].get("skills")
        if not isinstance(raw_skills, list):
            return None
        cleaned = [str(item).strip() for item in raw_skills if isinstance(item, str) and item.strip()]
        return cleaned or None

    @staticmethod
    def _result_to_dict(
        row: BacktestResult,
        stock_name: Optional[str] = None,
        trend_prediction: Optional[str] = None,
        market_phase_summary: Optional[Dict[str, Any]] = None,
        market_phase: Optional[str] = None,
        raw_result: Optional[Any] = None,
        report_type: Optional[str] = None,
        analysis_sentiment_score: Optional[int] = None,
        skills: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        parsed_raw_result = parse_json_field(raw_result)
        raw = parsed_raw_result if isinstance(parsed_raw_result, dict) else {}
        action_fields = build_action_fields(
            operation_advice=raw.get("operation_advice") or row.operation_advice,
            explicit_action=raw.get("action"),
            report_type=report_type or ("market_review" if row.code == "market_review" else None),
            report_language=raw.get("report_language"),
            sentiment_score=(
                raw.get("sentiment_score")
                if raw.get("sentiment_score") is not None
                else analysis_sentiment_score
            ),
            guardrail_reason=raw.get("guardrail_reason") or raw.get("downgrade_reason"),
            align_with_score=True,
        )
        return {
            "analysis_history_id": row.analysis_history_id,
            "code": row.code,
            "stock_name": stock_name,
            "analysis_date": row.analysis_date.isoformat() if row.analysis_date else None,
            "eval_window_days": row.eval_window_days,
            "engine_version": row.engine_version,
            "eval_status": row.eval_status,
            "evaluated_at": row.evaluated_at.isoformat() if row.evaluated_at else None,
            "operation_advice": row.operation_advice,
            "action": action_fields["action"],
            "action_label": action_fields["action_label"],
            "trend_prediction": trend_prediction,
            "market_phase": market_phase,
            "market_phase_summary": market_phase_summary,
            "position_recommendation": row.position_recommendation,
            "start_price": row.start_price,
            "end_close": row.end_close,
            "max_high": row.max_high,
            "min_low": row.min_low,
            "stock_return_pct": row.stock_return_pct,
            "actual_return_pct": row.stock_return_pct,
            "actual_movement": BacktestService._actual_movement_from_return(row.stock_return_pct),
            "direction_expected": row.direction_expected,
            "direction_correct": row.direction_correct,
            "outcome": row.outcome,
            "stop_loss": row.stop_loss,
            "take_profit": row.take_profit,
            "hit_stop_loss": row.hit_stop_loss,
            "hit_take_profit": row.hit_take_profit,
            "first_hit": row.first_hit,
            "first_hit_date": row.first_hit_date.isoformat() if row.first_hit_date else None,
            "first_hit_trading_days": row.first_hit_trading_days,
            "simulated_entry_price": row.simulated_entry_price,
            "simulated_exit_price": row.simulated_exit_price,
            "simulated_exit_reason": row.simulated_exit_reason,
            "simulated_return_pct": row.simulated_return_pct,
            "report_type": report_type,
            "skills": skills,
        }

    @staticmethod
    def _summary_to_dict(row: BacktestSummary) -> Dict[str, Any]:
        diagnostics = json.loads(row.diagnostics_json) if row.diagnostics_json else {}
        if not isinstance(diagnostics, dict):
            diagnostics = {}
        rb = diagnostics.get("return_breakdown")
        if not isinstance(rb, dict):
            rb = {}
        excess_return_pct = rb.get("excess_return_pct")
        if (
            excess_return_pct is None
            and row.avg_simulated_return_pct is not None
            and row.avg_stock_return_pct is not None
        ):
            excess_return_pct = round(
                float(row.avg_simulated_return_pct) - float(row.avg_stock_return_pct), 2
            )
        return {
            "scope": row.scope,
            "code": None if row.code == OVERALL_SENTINEL_CODE else row.code,
            "eval_window_days": row.eval_window_days,
            "engine_version": row.engine_version,
            "computed_at": row.computed_at.isoformat() if row.computed_at else None,
            "total_evaluations": row.total_evaluations,
            "completed_count": row.completed_count,
            "insufficient_count": row.insufficient_count,
            "long_count": row.long_count,
            "cash_count": row.cash_count,
            "win_count": row.win_count,
            "loss_count": row.loss_count,
            "neutral_count": row.neutral_count,
            "direction_accuracy_pct": row.direction_accuracy_pct,
            "win_rate_pct": row.win_rate_pct,
            "neutral_rate_pct": row.neutral_rate_pct,
            "avg_stock_return_pct": row.avg_stock_return_pct,
            "avg_simulated_return_pct": row.avg_simulated_return_pct,
            "excess_return_pct": excess_return_pct,
            "avg_long_return_pct": rb.get("avg_long_return_pct"),
            "cash_avoid_count": rb.get("cash_avoid_count"),
            "cash_avoid_rate_pct": rb.get("cash_avoid_rate_pct"),
            "avg_cash_avoided_pct": rb.get("avg_cash_avoided_pct"),
            "stop_loss_trigger_rate": row.stop_loss_trigger_rate,
            "take_profit_trigger_rate": row.take_profit_trigger_rate,
            "ambiguous_rate": row.ambiguous_rate,
            "avg_days_to_first_hit": row.avg_days_to_first_hit,
            "framework_breakdown": [],
            "advice_breakdown": json.loads(row.advice_breakdown_json) if row.advice_breakdown_json else {},
            "diagnostics": diagnostics,
        }

    @staticmethod
    def _normalize_learning_summary(summary: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
        """Normalize summary metrics to the ratio-based shape expected by Agent memory."""
        if summary is None:
            return None

        normalized = dict(summary)
        normalized["win_rate"] = BacktestService._pct_to_ratio(summary.get("win_rate_pct"), default=0.5)
        normalized["direction_accuracy"] = BacktestService._pct_to_ratio(
            summary.get("direction_accuracy_pct"),
            default=0.5,
        )

        avg_return_pct = summary.get("avg_simulated_return_pct")
        if avg_return_pct is None:
            avg_return_pct = summary.get("avg_stock_return_pct")
        normalized["avg_return"] = BacktestService._pct_to_ratio(avg_return_pct, default=0.0)
        return normalized

    @staticmethod
    def _pct_to_ratio(value: Optional[float], default: float = 0.0) -> float:
        try:
            return float(value) / 100.0
        except (TypeError, ValueError):
            return default

    @staticmethod
    def _actual_movement_from_return(value: Optional[float]) -> Optional[str]:
        if value is None:
            return None
        try:
            actual_return = float(value)
        except (TypeError, ValueError):
            return None
        if actual_return > 0:
            return "up"
        if actual_return < 0:
            return "down"
        return "flat"

    @staticmethod
    def _build_dynamic_summary(
        *,
        rows: List[BacktestResult],
        scope: str,
        code: Optional[str],
        eval_window_days: Optional[int],
        engine_version: str,
        max_rows: Optional[int] = None,
        phase_breakdown: Optional[Dict[str, int]] = None,
        raw_phase_counts: Optional[Dict[str, int]] = None,
    ) -> Dict[str, Any]:
        filtered_rows = [row for row in rows if getattr(row, "engine_version", None) == engine_version]
        if eval_window_days is not None:
            summary_window_days = int(eval_window_days)
        else:
            window_values = sorted({
                int(row.eval_window_days)
                for row in filtered_rows
                if getattr(row, "eval_window_days", None) is not None
            })
            if len(window_values) > 1:
                logger.warning(
                    "Multiple eval_window_days values found for dynamic summary; using %s for engine_version=%s, scope=%s, code=%s",
                    window_values[0],
                    engine_version,
                    scope,
                    code,
                )
            if window_values:
                summary_window_days = window_values[0]
            else:
                summary_window_days = int(getattr(get_config(), "backtest_eval_window_days", 10))

        filtered_rows = [
            row for row in filtered_rows if getattr(row, "eval_window_days", None) == summary_window_days
        ]

        if max_rows is not None and len(filtered_rows) > max_rows:
            raise ValueError(
                "Date-filtered summary matches too many rows; narrow the analysis date range or stock code."
            )

        summary = BacktestEngine.compute_summary(
            results=filtered_rows,
            scope=scope,
            code=code,
            eval_window_days=summary_window_days,
            engine_version=engine_version,
        )
        diagnostics = summary.get("diagnostics")
        if not isinstance(diagnostics, dict):
            diagnostics = {}
        if phase_breakdown is not None:
            diagnostics["phase_breakdown"] = phase_breakdown
        if raw_phase_counts is not None:
            diagnostics["raw_phase_counts"] = raw_phase_counts
        summary["diagnostics"] = diagnostics
        summary["code"] = None if summary.get("code") == OVERALL_SENTINEL_CODE else summary.get("code")
        summary["computed_at"] = datetime.now().isoformat()
        return summary
