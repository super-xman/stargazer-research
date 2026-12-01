# -*- coding: utf-8 -*-
"""
===================================
分析服务层
===================================

职责：
1. 封装股票分析逻辑
2. 调用 analyzer 和 pipeline 执行分析
3. 保存分析结果到数据库
"""

import json
import logging
import copy
import uuid
from datetime import datetime, timedelta
from typing import Optional, Dict, Any, Callable, List, Tuple

from src.repositories.analysis_repo import AnalysisRepository
from src.report_language import (
    get_sentiment_label,
    get_localized_stock_name,
    localize_operation_advice,
    localize_trend_prediction,
    normalize_report_language,
)
from src.market_phase_summary import extract_market_phase_summary
from src.schemas.decision_action import build_action_fields
from src.services.run_diagnostics import (
    activate_run_diagnostic_context,
    build_run_diagnostic_summary,
    get_current_diagnostic_context,
    reset_run_diagnostic_context,
)
from src.services.empty_news import empty_news_disclosure

logger = logging.getLogger(__name__)


def asset_type_from_canonical_code(code: Any) -> Optional[str]:
    """Derive the authoritative ``asset_type`` for a canonical stock/index code.

    Uses :func:`parse_analysis_target` — the single asset-type authority — on
    the *canonical* code, never the display code, so ``sh000016`` (index) and
    bare ``000016`` (stock) are distinguished by the parser rather than by
    display normalization. Returns ``None`` for market review / empty /
    unsupported codes, so legacy clients and market reviews simply omit the
    optional field.
    """
    text = str(code or "").strip()
    if not text:
        return None
    if text.upper() == "MARKET":
        return None

    from src.services.stock_list_parser import ParseStatus, parse_analysis_target

    target = parse_analysis_target(text)
    if target.asset_type == ParseStatus.INDEX:
        return "index"
    if target.asset_type == ParseStatus.STOCK:
        return "stock"
    return None


class AnalysisService:
    """
    分析服务
    
    封装股票分析相关的业务逻辑
    """
    
    _REUSE_RECENT_WINDOW_SECONDS = 600.0

    def __init__(self):
        """初始化分析服务"""
        self.repo = AnalysisRepository()
        self.last_error: Optional[str] = None

    @staticmethod
    def _normalize_skills_signature(skills: Optional[List[str]]) -> Tuple[str, ...]:
        if not skills:
            return ()
        return tuple(sorted({s.strip() for s in skills if isinstance(s, str) and s.strip()}))

    @staticmethod
    def _extract_record_skills(record: Any) -> Tuple[str, ...]:
        from src.services.history_service import HistoryService

        extracted = HistoryService._extract_analysis_skills(getattr(record, "context_snapshot", None))
        return AnalysisService._normalize_skills_signature(extracted)

    def _try_reuse_cached_report(
        self,
        *,
        stock_code: str,
        skills: Optional[List[str]],
        report_type: str,
        report_language: Optional[str],
        query_id: str,
        trace_id: str,
        progress_callback: Optional[Callable[[int, str], None]] = None,
        now: Optional[datetime] = None,
    ) -> Optional[Dict[str, Any]]:
        """
        Reuse the latest same-strategy report when either:
        1. The same stock + strategy was analyzed within the last 10 minutes, OR
        2. The stock's specific market (CN/HK/US/JP/KR/TW) is currently closed
           (postmarket / non-trading / premarket) AND a same-strategy report was
           already produced after that market's latest session close.
        """
        clean_code = str(stock_code or "").strip()
        if not clean_code or clean_code.upper() == "MARKET":
            return None

        from data_provider.base import normalize_stock_code
        from src.core.trading_calendar import (
            MarketPhase,
            build_market_phase_context,
            get_market_for_stock,
        )

        normalized_code = normalize_stock_code(clean_code) or clean_code
        candidate_codes = [normalized_code]
        if clean_code not in candidate_codes:
            candidate_codes.append(clean_code)

        records: List[Any] = []
        seen_ids: set[Any] = set()
        for candidate in candidate_codes:
            for item in self.repo.get_list(code=candidate, days=7, limit=30) or []:
                rec_id = getattr(item, "id", None)
                key = rec_id if rec_id is not None else id(item)
                if key in seen_ids:
                    continue
                seen_ids.add(key)
                records.append(item)

        if not records:
            return None

        requested_sig = self._normalize_skills_signature(skills)
        matching_records = []
        for rec in records:
            if self._extract_record_skills(rec) != requested_sig:
                continue
            if getattr(rec, "created_at", None) is None:
                continue
            has_content = bool(
                getattr(rec, "raw_result", None)
                or getattr(rec, "analysis_summary", None)
                or getattr(rec, "operation_advice", None)
            )
            if not has_content:
                continue
            matching_records.append(rec)

        if not matching_records:
            return None

        matching_records.sort(
            key=lambda r: getattr(r, "created_at", datetime.min),
            reverse=True,
        )
        latest = matching_records[0]
        rec_created_at: datetime = latest.created_at

        now_aware = (
            now.astimezone()
            if isinstance(now, datetime) and now.tzinfo is not None
            else (now.replace(tzinfo=datetime.now().astimezone().tzinfo) if isinstance(now, datetime) else datetime.now().astimezone())
        )
        rec_aware = (
            rec_created_at.astimezone()
            if rec_created_at.tzinfo is not None
            else rec_created_at.replace(tzinfo=now_aware.tzinfo)
        )

        reused_reason: Optional[str] = None
        age_seconds = (now_aware - rec_aware).total_seconds()
        if 0 <= age_seconds <= self._REUSE_RECENT_WINDOW_SECONDS:
            reused_reason = "recent_10m"
        else:
            market = get_market_for_stock(normalized_code) or get_market_for_stock(clean_code)
            if market:
                now_phase_ctx = build_market_phase_context(market=market, current_time=now_aware)
                closed_phases = (
                    MarketPhase.POSTMARKET,
                    MarketPhase.NON_TRADING,
                    MarketPhase.PREMARKET,
                )
                if now_phase_ctx.phase in closed_phases:
                    rec_phase_ctx = build_market_phase_context(market=market, current_time=rec_aware)
                    if (
                        rec_phase_ctx.phase in closed_phases
                        and rec_phase_ctx.effective_daily_bar_date == now_phase_ctx.effective_daily_bar_date
                    ):
                        reused_reason = "market_closed"

        if not reused_reason:
            return None

        logger.info(
            "[AnalysisService] Reusing cached same-strategy report: code=%s skills=%s reason=%s record_id=%s",
            normalized_code,
            list(requested_sig),
            reused_reason,
            getattr(latest, "id", None),
        )
        if progress_callback is not None:
            try:
                msg = (
                    "已复用 10 分钟内同策略研报"
                    if reused_reason == "recent_10m"
                    else "当前市场已收盘，已复用最新同策略研报"
                )
                progress_callback(99, msg)
            except Exception:
                pass
        return self._build_cached_analysis_response(
            record=latest,
            query_id=query_id,
            trace_id=trace_id,
            report_type=report_type,
            report_language=report_language,
            reused_reason=reused_reason,
        )

    def _build_cached_analysis_response(
        self,
        *,
        record: Any,
        query_id: str,
        trace_id: str,
        report_type: str,
        report_language: Optional[str],
        reused_reason: str,
    ) -> Dict[str, Any]:
        raw_payload: Dict[str, Any] = {}
        raw_str = getattr(record, "raw_result", None)
        if isinstance(raw_str, str) and raw_str.strip():
            try:
                parsed = json.loads(raw_str)
                if isinstance(parsed, dict):
                    raw_payload = parsed
            except Exception:
                raw_payload = {}
        elif isinstance(raw_str, dict):
            raw_payload = dict(raw_str)

        ctx_snapshot = None
        ctx_raw = getattr(record, "context_snapshot", None)
        if isinstance(ctx_raw, str) and ctx_raw.strip():
            try:
                parsed_ctx = json.loads(ctx_raw)
                if isinstance(parsed_ctx, dict):
                    ctx_snapshot = parsed_ctx
            except Exception:
                ctx_snapshot = None
        elif isinstance(ctx_raw, dict):
            ctx_snapshot = dict(ctx_raw)

        lang = normalize_report_language(
            report_language or raw_payload.get("report_language") or "zh"
        )
        code = getattr(record, "code", None) or raw_payload.get("code") or ""
        stock_name = get_localized_stock_name(
            getattr(record, "name", None) or raw_payload.get("name"),
            code,
            lang,
        )
        sentiment_score = getattr(record, "sentiment_score", None)
        if sentiment_score is None:
            sentiment_score = raw_payload.get("sentiment_score")
        operation_advice = getattr(record, "operation_advice", None) or raw_payload.get("operation_advice")
        trend_prediction = getattr(record, "trend_prediction", None) or raw_payload.get("trend_prediction")
        analysis_summary = getattr(record, "analysis_summary", None) or raw_payload.get("analysis_summary")
        sentiment_label = get_sentiment_label(sentiment_score, lang) if sentiment_score is not None else None
        action_fields = build_action_fields(
            operation_advice=operation_advice,
            explicit_action=raw_payload.get("action"),
            report_type=report_type,
            report_language=lang,
            sentiment_score=sentiment_score,
            guardrail_reason=raw_payload.get("guardrail_reason"),
            align_with_score=True,
        )
        market_phase_summary = extract_market_phase_summary(ctx_snapshot)
        reused_query_id = getattr(record, "query_id", None) or query_id
        reused_report_id = getattr(record, "id", None)

        report = {
            "meta": {
                "query_id": reused_query_id,
                "trace_id": trace_id,
                "stock_code": code,
                "stock_name": stock_name,
                "report_type": getattr(record, "report_type", None) or report_type,
                "report_language": lang,
                "current_price": getattr(record, "current_price", None),
                "change_pct": getattr(record, "change_pct", None),
                "model_used": getattr(record, "model_used", None) or raw_payload.get("model_used"),
                "market_phase_summary": market_phase_summary,
                "asset_type": asset_type_from_canonical_code(code),
                "reused_cached_report": True,
                "reused_reason": reused_reason,
                "reused_report_id": reused_report_id,
            },
            "summary": {
                "analysis_summary": analysis_summary,
                "operation_advice": localize_operation_advice(operation_advice, lang) if operation_advice else None,
                "action": action_fields["action"],
                "action_label": action_fields["action_label"],
                "trend_prediction": localize_trend_prediction(trend_prediction, lang) if trend_prediction else None,
                "sentiment_score": sentiment_score,
                "sentiment_label": sentiment_label,
            },
            "strategy": {
                "ideal_buy": getattr(record, "ideal_buy", None),
                "secondary_buy": getattr(record, "secondary_buy", None),
                "stop_loss": getattr(record, "stop_loss", None),
                "take_profit": getattr(record, "take_profit", None),
            },
            "details": {
                "news_summary": getattr(record, "news_summary", None) or raw_payload.get("news_summary"),
                "technical_analysis": getattr(record, "technical_analysis", None) or raw_payload.get("technical_analysis"),
                "fundamental_analysis": getattr(record, "fundamental_analysis", None) or raw_payload.get("fundamental_analysis"),
                "risk_warning": raw_payload.get("risk_warning"),
                **({"raw_result": raw_payload} if raw_payload else {}),
            },
        }
        return {
            "query_id": reused_query_id,
            "trace_id": trace_id,
            "stock_code": code,
            "stock_name": stock_name,
            "report": report,
            "reused_cached_report": True,
            "reused_reason": reused_reason,
            "reused_report_id": reused_report_id,
            "reused_query_id": reused_query_id,
        }

    def analyze_stock(
        self,
        stock_code: str,
        report_type: str = "detailed",
        force_refresh: bool = False,
        query_id: Optional[str] = None,
        trace_id: Optional[str] = None,
        send_notification: bool = True,
        progress_callback: Optional[Callable[[int, str], None]] = None,
        skills: Optional[List[str]] = None,
        analysis_phase: str = "auto",
        query_source: str = "api",
        portfolio_context: Optional[Dict[str, Any]] = None,
        report_language: Optional[str] = None,
        analysis_target: Optional[Any] = None,
        allow_cached_reuse: bool = False,
    ) -> Optional[Dict[str, Any]]:
        """
        执行股票分析
        
        Args:
            stock_code: 股票代码
            report_type: 报告类型 (simple/detailed)
            force_refresh: 是否强制刷新
            query_id: 查询 ID（可选）
            send_notification: 是否发送通知（API 触发默认发送）
            analysis_phase: 请求的分析阶段覆盖（auto/premarket/intraday/postmarket）
            analysis_target: 可选的结构化分析目标（指数目标贯穿到 pipeline，
                否则指数会退化为股票语义）
            
        Returns:
            分析结果字典，包含:
            - stock_code: 股票代码
            - stock_name: 股票名称
            - report: 分析报告
        """
        try:
            self.last_error = None
            # 导入分析相关模块
            from src.config import get_config
            from src.core.pipeline import StockAnalysisPipeline
            from src.enums import ReportType
            
            # 生成 query_id
            if query_id is None:
                query_id = uuid.uuid4().hex
            effective_trace_id = trace_id or query_id

            if allow_cached_reuse and not force_refresh:
                try:
                    reused = self._try_reuse_cached_report(
                        stock_code=stock_code,
                        skills=skills,
                        report_type=report_type,
                        report_language=report_language,
                        query_id=query_id,
                        trace_id=effective_trace_id,
                        progress_callback=progress_callback,
                    )
                    if reused is not None:
                        return reused
                except Exception as reuse_exc:
                    logger.debug(
                        "[AnalysisService] Cached report reuse check failed (fail-open): code=%s err=%s",
                        stock_code,
                        reuse_exc,
                    )

            diag_token = None
            if get_current_diagnostic_context() is None:
                diag_token = activate_run_diagnostic_context(
                    trace_id=effective_trace_id,
                    query_id=query_id,
                    stock_code=stock_code,
                    trigger_source=query_source or "api",
                )
            
            # 获取配置
            config = get_config()
            normalized_report_language = normalize_report_language(report_language, default="")
            if normalized_report_language:
                config = copy.copy(config)
                config.report_language = normalized_report_language
            
            # 创建分析流水线
            pipeline = StockAnalysisPipeline(
                config=config,
                query_id=query_id,
                trace_id=effective_trace_id,
                query_source=query_source or "api",
                progress_callback=progress_callback,
                analysis_skills=skills,
                analysis_phase=analysis_phase,
                portfolio_context=portfolio_context,
            )
            
            # 确定报告类型 (API: simple/detailed/full/brief -> ReportType)
            rt = ReportType.from_str(report_type)
            
            # 执行分析
            result = pipeline.process_single_stock(
                code=stock_code,
                skip_analysis=False,
                single_stock_notify=send_notification,
                report_type=rt,
                force_refresh=force_refresh,
                analysis_target=analysis_target,
            )
            
            if result is None:
                logger.warning(f"Stock analysis for {stock_code} returned empty result")
                self.last_error = self.last_error or f"分析股票 {stock_code} 返回空结果"
                return None

            if not getattr(result, "success", True):
                err_msg = getattr(result, "error_message", None)
                self.last_error = err_msg or f"分析股票 {stock_code} 失败"
                logger.warning(
                    "Stock analysis for %s did not complete successfully: %s",
                    stock_code,
                    err_msg or "analysis failed",
                )
                return None
            
            # 构建响应
            return self._build_analysis_response(result, query_id, report_type=rt.value)
            
        except Exception as e:
            self.last_error = str(e)
            logger.error(f"Stock analysis for {stock_code} failed: {e}", exc_info=True)
            return None
        finally:
            reset_run_diagnostic_context(locals().get("diag_token"))
    
    def _build_analysis_response(
        self, 
        result: Any, 
        query_id: str,
        report_type: str = "detailed",
    ) -> Dict[str, Any]:
        """
        构建分析响应
        
        Args:
            result: AnalysisResult 对象
            query_id: 查询 ID
            report_type: 归一化后的报告类型
            
        Returns:
            格式化的响应字典
        """
        # 获取狙击点位
        sniper_points = {}
        if hasattr(result, 'get_sniper_points'):
            sniper_points = result.get_sniper_points() or {}
        
        # 计算情绪标签
        report_language = normalize_report_language(getattr(result, "report_language", "zh"))
        sentiment_label = get_sentiment_label(result.sentiment_score, report_language)
        stock_name = get_localized_stock_name(getattr(result, "name", None), result.code, report_language)
        action_fields = build_action_fields(
            operation_advice=getattr(result, "operation_advice", None),
            explicit_action=getattr(result, "action", None),
            report_type=report_type,
            report_language=report_language,
            sentiment_score=getattr(result, "sentiment_score", None),
            guardrail_reason=getattr(result, "guardrail_reason", None),
            align_with_score=True,
        )
        diagnostic_context = get_current_diagnostic_context()
        trace_id = diagnostic_context.trace_id if diagnostic_context is not None else query_id
        diagnostic_snapshot = diagnostic_context.snapshot() if diagnostic_context is not None else None
        diagnostic_context_snapshot = getattr(result, "diagnostic_context_snapshot", None)
        market_phase_summary = extract_market_phase_summary(diagnostic_context_snapshot)
        if isinstance(diagnostic_context_snapshot, dict):
            context_snapshot = dict(diagnostic_context_snapshot)
            if diagnostic_snapshot is not None:
                context_snapshot["diagnostics"] = diagnostic_snapshot
        elif diagnostic_snapshot is not None:
            context_snapshot = {"diagnostics": diagnostic_snapshot}
        else:
            context_snapshot = None
        diagnostic_summary = build_run_diagnostic_summary(
            context_snapshot=context_snapshot,
            raw_result=result.to_dict() if hasattr(result, "to_dict") else None,
            report_saved=True,
            query_id=query_id,
            stock_code=result.code,
        )
        
        # 构建报告结构
        report = {
            "meta": {
                "query_id": query_id,
                "trace_id": trace_id,
                "stock_code": result.code,
                "stock_name": stock_name,
                "report_type": report_type,
                "report_language": report_language,
                "current_price": result.current_price,
                "change_pct": result.change_pct,
                "model_used": getattr(result, "model_used", None),
                "market_phase_summary": market_phase_summary,
                "asset_type": asset_type_from_canonical_code(result.code),
            },
            "summary": {
                "analysis_summary": result.analysis_summary,
                "operation_advice": localize_operation_advice(result.operation_advice, report_language),
                "action": action_fields["action"],
                "action_label": action_fields["action_label"],
                "trend_prediction": localize_trend_prediction(result.trend_prediction, report_language),
                "sentiment_score": result.sentiment_score,
                "sentiment_label": sentiment_label,
            },
            "strategy": {
                "ideal_buy": sniper_points.get("ideal_buy"),
                "secondary_buy": sniper_points.get("secondary_buy"),
                "stop_loss": sniper_points.get("stop_loss"),
                "take_profit": sniper_points.get("take_profit"),
            },
            "details": {
                "news_summary": result.news_summary,
                "empty_news_disclosure": empty_news_disclosure(result, report_language),
                "technical_analysis": result.technical_analysis,
                "fundamental_analysis": result.fundamental_analysis,
                "risk_warning": result.risk_warning,
            }
        }
        if hasattr(result, "to_dict"):
            raw_result_payload = result.to_dict()
            if isinstance(raw_result_payload, dict):
                report["details"]["raw_result"] = raw_result_payload

        return {
            "query_id": query_id,
            "trace_id": trace_id,
            "stock_code": result.code,
            "stock_name": stock_name,
            "report": report,
            "diagnostic_summary": diagnostic_summary,
        }
