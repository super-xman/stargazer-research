# -*- coding: utf-8 -*-
"""Natural-language custom stock screening parser and strategy synthesizer.

Translates user free-text screening descriptions into a transparent 3-layer
specification:
1. L1 deterministic ``HardFilterConfig`` fields (rendered as removable chips)
2. L1.5 optional ``board_keywords`` (industry / concept substring matching)
3. L2 ``factor_weights`` + ``ranking_hints`` for LLM candidate ranking
"""

from __future__ import annotations

import dataclasses
import json
import logging
import re
from typing import Any, Dict, List, Optional, Tuple

from src.services.screening.config import Config as ScreeningRuntimeConfig
from src.services.screening.models import (
    HardFilterConfig,
    ScreeningConfig,
    Strategy,
    StrategyStyle,
)

logger = logging.getLogger(__name__)

_ALLOWED_HARD_FILTER_FIELDS = {
    f.name: f for f in dataclasses.fields(HardFilterConfig)
}

_BOOL_FILTER_FIELDS = {
    "exclude_st",
    "require_ma_bullish",
    "require_price_above_ma20",
}

_WHITELIST_FILTER_FIELDS = {
    "macd_status_whitelist": {"bullish", "bearish", "neutral"},
    "rsi_status_whitelist": {"oversold", "overbought", "neutral"},
}

_INT_FILTER_FIELDS = {
    "signal_score_min",
    "consolidation_days_20d_min",
    "consolidation_days_20d_max",
}

_KNOWN_BOARD_KEYWORDS: Tuple[str, ...] = (
    "算力租赁",
    "AI算力",
    "算力",
    "人工智能",
    "光模块",
    "半导体",
    "芯片",
    "集成电路",
    "消费电子",
    "人形机器人",
    "机器人",
    "低空经济",
    "商业航天",
    "自动驾驶",
    "智能驾驶",
    "固态电池",
    "新能源车",
    "新能源",
    "光伏",
    "风电",
    "锂电",
    "储能",
    "电力",
    "电网设备",
    "高股息",
    "红利",
    "中特估",
    "央企",
    "银行",
    "券商",
    "保险",
    "创新药",
    "生物医药",
    "医药",
    "中药",
    "医疗器械",
    "白酒",
    "食品饮料",
    "家电",
    "消费",
    "煤炭",
    "有色金属",
    "有色",
    "黄金",
    "贵金属",
    "化工",
    "钢铁",
    "石油",
    "地产",
    "房地产",
    "基建",
    "军工",
    "国防军工",
    "信创",
    "计算机",
    "软件",
    "网络安全",
    "数据要素",
    "传媒",
    "游戏",
    "出海",
    "航运",
    "港口",
    "汽车零部件",
    "汽车",
)


def _fmt_num(val: float) -> str:
    if float(val).is_integer():
        return str(int(val))
    return f"{float(val):.2f}".rstrip("0").rstrip(".")


def _fmt_money_cn(val: float) -> str:
    if abs(val) >= 1e8:
        yi = val / 1e8
        return f"{_fmt_num(yi)}亿"
    if abs(val) >= 1e4:
        wan = val / 1e4
        return f"{_fmt_num(wan)}万"
    return _fmt_num(val)


def _parse_cn_money_value(num_str: str, unit_str: str | None, *, default_yi: bool = False) -> float:
    base = float(num_str)
    u = (unit_str or "").strip()
    if "万亿" in u:
        return base * 1e12
    if "亿" in u:
        return base * 1e8
    if "千万" in u:
        return base * 1e7
    if "百万" in u:
        return base * 1e6
    if "万" in u:
        return base * 1e4
    return base * 1e8 if default_yi else base


def sanitize_hard_filter_dict(raw: Any) -> Dict[str, Any]:
    """Validate and coerce an arbitrary dict into safe HardFilterConfig kwargs."""
    if not isinstance(raw, dict):
        return {}
    clean: Dict[str, Any] = {}
    for key, val in raw.items():
        if key not in _ALLOWED_HARD_FILTER_FIELDS or val is None:
            continue
        if key in _BOOL_FILTER_FIELDS:
            clean[key] = bool(val)
        elif key in _WHITELIST_FILTER_FIELDS:
            if isinstance(val, list):
                allowed = _WHITELIST_FILTER_FIELDS[key]
                items = [str(x).strip().lower() for x in val if str(x).strip().lower() in allowed]
                if items:
                    clean[key] = list(dict.fromkeys(items))
        elif key in _INT_FILTER_FIELDS:
            try:
                clean[key] = int(round(float(val)))
            except (TypeError, ValueError):
                continue
        else:
            try:
                fval = float(val)
                if fval == fval and abs(fval) != float("inf"):
                    clean[key] = fval
            except (TypeError, ValueError):
                continue
    return clean


def build_chips_from_spec(
    hard_filters: Dict[str, Any],
    board_keywords: List[str],
) -> List[Dict[str, Any]]:
    """Build deterministic, individually removable UI chips from normalized filters."""
    hf = sanitize_hard_filter_dict(hard_filters)
    chips: List[Dict[str, Any]] = []

    if hf.get("exclude_st") is True:
        chips.append({
            "id": "exclude_st",
            "label": "剔除 ST",
            "kind": "hard_filter",
            "fields": {"exclude_st": True},
        })

    pe_min = hf.get("pe_ttm_min")
    pe_max = hf.get("pe_ttm_max")
    if pe_min is not None or pe_max is not None:
        fields: Dict[str, Any] = {}
        if pe_min is not None:
            fields["pe_ttm_min"] = pe_min
        if pe_max is not None:
            fields["pe_ttm_max"] = pe_max
        if pe_min is not None and pe_max is not None:
            lbl = f"{_fmt_num(pe_min)} < PE ≤ {_fmt_num(pe_max)}" if pe_min == 0 else f"PE {_fmt_num(pe_min)}~{_fmt_num(pe_max)}"
        elif pe_max is not None:
            lbl = f"PE ≤ {_fmt_num(pe_max)}"
        else:
            lbl = f"PE ≥ {_fmt_num(pe_min)}"
        chips.append({"id": "pe_ttm", "label": lbl, "kind": "hard_filter", "fields": fields})

    pb_min = hf.get("pb_min")
    pb_max = hf.get("pb_max")
    if pb_min is not None or pb_max is not None:
        fields = {}
        if pb_min is not None:
            fields["pb_min"] = pb_min
        if pb_max is not None:
            fields["pb_max"] = pb_max
        if pb_min is not None and pb_max is not None:
            lbl = f"{_fmt_num(pb_min)} < PB ≤ {_fmt_num(pb_max)}" if pb_min == 0 else f"PB {_fmt_num(pb_min)}~{_fmt_num(pb_max)}"
        elif pb_max is not None:
            lbl = f"PB ≤ {_fmt_num(pb_max)}"
        else:
            lbl = f"PB ≥ {_fmt_num(pb_min)}"
        chips.append({"id": "pb", "label": lbl, "kind": "hard_filter", "fields": fields})

    mv_min = hf.get("market_cap_min")
    mv_max = hf.get("market_cap_max")
    if mv_min is not None or mv_max is not None:
        fields = {}
        if mv_min is not None:
            fields["market_cap_min"] = mv_min
        if mv_max is not None:
            fields["market_cap_max"] = mv_max
        if mv_min is not None and mv_max is not None:
            lbl = f"市值 {_fmt_money_cn(mv_min)}~{_fmt_money_cn(mv_max)}"
        elif mv_min is not None:
            lbl = f"市值 ≥ {_fmt_money_cn(mv_min)}"
        else:
            lbl = f"市值 ≤ {_fmt_money_cn(mv_max)}"
        chips.append({"id": "market_cap", "label": lbl, "kind": "hard_filter", "fields": fields})

    p_min = hf.get("price_min")
    p_max = hf.get("price_max")
    if p_min is not None or p_max is not None:
        fields = {}
        if p_min is not None:
            fields["price_min"] = p_min
        if p_max is not None:
            fields["price_max"] = p_max
        if p_min is not None and p_max is not None:
            lbl = f"股价 {_fmt_num(p_min)}~{_fmt_num(p_max)}元"
        elif p_min is not None:
            lbl = f"股价 ≥ {_fmt_num(p_min)}元"
        else:
            lbl = f"股价 ≤ {_fmt_num(p_max)}元"
        chips.append({"id": "price", "label": lbl, "kind": "hard_filter", "fields": fields})

    if hf.get("amount_min") is not None:
        amt = hf["amount_min"]
        chips.append({
            "id": "amount_min",
            "label": f"成交额 ≥ {_fmt_money_cn(amt)}",
            "kind": "hard_filter",
            "fields": {"amount_min": amt},
        })

    if hf.get("turnover_rate_min") is not None:
        tr = hf["turnover_rate_min"]
        chips.append({
            "id": "turnover_rate_min",
            "label": f"换手 ≥ {_fmt_num(tr)}%",
            "kind": "hard_filter",
            "fields": {"turnover_rate_min": tr},
        })

    if hf.get("volume_ratio_min") is not None:
        vr = hf["volume_ratio_min"]
        chips.append({
            "id": "volume_ratio_min",
            "label": f"量比 ≥ {_fmt_num(vr)}",
            "kind": "hard_filter",
            "fields": {"volume_ratio_min": vr},
        })

    vr20_min = hf.get("volume_ratio_20d_min")
    vr20_max = hf.get("volume_ratio_20d_max")
    if vr20_min is not None or vr20_max is not None:
        fields = {}
        if vr20_min is not None:
            fields["volume_ratio_20d_min"] = vr20_min
        if vr20_max is not None:
            fields["volume_ratio_20d_max"] = vr20_max
        if vr20_min is not None and vr20_max is not None:
            lbl = f"20日量比 {_fmt_num(vr20_min)}~{_fmt_num(vr20_max)}"
        elif vr20_max is not None:
            lbl = (
                f"缩量（20日量比 ≤ {_fmt_num(vr20_max)}）"
                if vr20_max <= 1.5
                else f"20日量比 ≤ {_fmt_num(vr20_max)}"
            )
        else:
            lbl = f"20日量比 ≥ {_fmt_num(vr20_min)}"
        chips.append({"id": "volume_ratio_20d", "label": lbl, "kind": "hard_filter", "fields": fields})

    chg_min = hf.get("change_pct_min")
    chg_max = hf.get("change_pct_max")
    if chg_min is not None or chg_max is not None:
        fields = {}
        if chg_min is not None:
            fields["change_pct_min"] = chg_min
        if chg_max is not None:
            fields["change_pct_max"] = chg_max
        if chg_min is not None and chg_max is not None:
            lbl = f"当日涨跌 {_fmt_num(chg_min)}% ~ {_fmt_num(chg_max)}%"
        elif chg_min is not None:
            lbl = f"当日涨跌 ≥ {_fmt_num(chg_min)}%"
        else:
            lbl = f"当日涨跌 ≤ {_fmt_num(chg_max)}%"
        chips.append({"id": "change_pct", "label": lbl, "kind": "hard_filter", "fields": fields})

    c60_min = hf.get("change_60d_min")
    c60_max = hf.get("change_60d_max")
    if c60_min is not None or c60_max is not None:
        fields = {}
        if c60_min is not None:
            fields["change_60d_min"] = c60_min
        if c60_max is not None:
            fields["change_60d_max"] = c60_max
        lbl = (
            f"60日涨跌 {_fmt_num(c60_min)}% ~ {_fmt_num(c60_max)}%"
            if c60_min is not None and c60_max is not None
            else f"60日涨跌 ≥ {_fmt_num(c60_min)}%"
            if c60_min is not None
            else f"60日涨跌 ≤ {_fmt_num(c60_max)}%"
        )
        chips.append({"id": "change_60d", "label": lbl, "kind": "hard_filter", "fields": fields})

    if hf.get("require_ma_bullish") is True:
        chips.append({
            "id": "require_ma_bullish",
            "label": "均线多头排列",
            "kind": "hard_filter",
            "fields": {"require_ma_bullish": True},
        })

    if hf.get("require_price_above_ma20") is True:
        chips.append({
            "id": "require_price_above_ma20",
            "label": "收盘站上 MA20",
            "kind": "hard_filter",
            "fields": {"require_price_above_ma20": True},
        })

    pb_ma_min = hf.get("pullback_to_ma20_pct_min")
    pb_ma_max = hf.get("pullback_to_ma20_pct_max")
    if pb_ma_min is not None or pb_ma_max is not None:
        fields = {}
        if pb_ma_min is not None:
            fields["pullback_to_ma20_pct_min"] = pb_ma_min
        if pb_ma_max is not None:
            fields["pullback_to_ma20_pct_max"] = pb_ma_max
        lbl = f"偏离 MA20 {_fmt_num(pb_ma_min or -2)}% ~ {_fmt_num(pb_ma_max or 8)}%"
        chips.append({"id": "pullback_to_ma20", "label": lbl, "kind": "hard_filter", "fields": fields})

    if hf.get("breakout_20d_pct_min") is not None:
        chips.append({
            "id": "breakout_20d",
            "label": "突破近20日高点",
            "kind": "hard_filter",
            "fields": {"breakout_20d_pct_min": hf["breakout_20d_pct_min"]},
        })

    if hf.get("max_drawdown_20d_pct_min") is not None:
        dd = hf["max_drawdown_20d_pct_min"]
        chips.append({
            "id": "max_drawdown_20d",
            "label": f"20日回撤 ≥ {_fmt_num(dd)}%",
            "kind": "hard_filter",
            "fields": {"max_drawdown_20d_pct_min": dd},
        })

    if hf.get("macd_status_whitelist"):
        wl = hf["macd_status_whitelist"]
        chips.append({
            "id": "macd_status",
            "label": "MACD 多头",
            "kind": "hard_filter",
            "fields": {"macd_status_whitelist": wl},
        })

    if hf.get("rsi_status_whitelist"):
        wl = hf["rsi_status_whitelist"]
        lbl = "RSI 超卖" if "oversold" in wl else "RSI 非超买"
        chips.append({
            "id": "rsi_status",
            "label": lbl,
            "kind": "hard_filter",
            "fields": {"rsi_status_whitelist": wl},
        })

    for kw in board_keywords:
        clean_kw = str(kw).strip()
        if clean_kw:
            chips.append({
                "id": f"board:{clean_kw}",
                "label": f"板块/题材：{clean_kw}",
                "kind": "board_keyword",
                "fields": {},
                "keyword": clean_kw,
            })

    return chips


def _extract_rules_deterministic(text: str) -> Tuple[Dict[str, Any], List[str], Dict[str, float]]:
    """Fast 0ms deterministic extraction of numeric thresholds, technical signals, and sector terms."""
    hf: Dict[str, Any] = {"exclude_st": True}
    if re.search(r"(?:包含|不剔除|允许|保留)\s*\*?ST", text, re.IGNORECASE):
        hf["exclude_st"] = False

    # 1. PE
    m_pe_range = re.search(
        r"(?:PE|市盈率)\s*(?:在|介于|:|：)?\s*(\d+(?:\.\d+)?)\s*(?:~|～|-|—|到|至)\s*(\d+(?:\.\d+)?)",
        text,
        re.IGNORECASE,
    )
    if m_pe_range:
        lo, hi = float(m_pe_range.group(1)), float(m_pe_range.group(2))
        hf["pe_ttm_min"], hf["pe_ttm_max"] = min(lo, hi), max(lo, hi)
    else:
        m_pe_max = re.search(
            r"(?:PE|市盈率)\s*(?:低于|小于等于|小于|不超过|不高于|以内|<=|<|≤)\s*(\d+(?:\.\d+)?)",
            text,
            re.IGNORECASE,
        )
        m_pe_min = re.search(
            r"(?:PE|市盈率)\s*(?:高于|大于等于|大于|超过|不低于|以上|>=|>|≥)\s*(\d+(?:\.\d+)?)",
            text,
            re.IGNORECASE,
        )
        if m_pe_max:
            hf["pe_ttm_max"] = float(m_pe_max.group(1))
            hf.setdefault("pe_ttm_min", 0.0)
        if m_pe_min:
            hf["pe_ttm_min"] = float(m_pe_min.group(1))
        if "pe_ttm_max" not in hf and re.search(r"低估值|低PE|低市盈率", text, re.IGNORECASE):
            hf["pe_ttm_min"] = 0.0
            hf["pe_ttm_max"] = 20.0
        if "亏损" not in text and "不限PE" not in text and re.search(r"盈利|正收益|业绩为正", text):
            hf.setdefault("pe_ttm_min", 0.0)

    # 2. PB
    if "破净" in text:
        hf["pb_min"] = 0.0
        hf["pb_max"] = 1.0
    else:
        m_pb_range = re.search(
            r"(?:PB|市净率)\s*(?:在|介于|:|：)?\s*(\d+(?:\.\d+)?)\s*(?:~|～|-|—|到|至)\s*(\d+(?:\.\d+)?)",
            text,
            re.IGNORECASE,
        )
        if m_pb_range:
            lo, hi = float(m_pb_range.group(1)), float(m_pb_range.group(2))
            hf["pb_min"], hf["pb_max"] = min(lo, hi), max(lo, hi)
        else:
            m_pb_max = re.search(
                r"(?:PB|市净率)\s*(?:低于|小于等于|小于|不超过|不高于|以内|<=|<|≤)\s*(\d+(?:\.\d+)?)",
                text,
                re.IGNORECASE,
            )
            m_pb_min = re.search(
                r"(?:PB|市净率)\s*(?:高于|大于等于|大于|超过|不低于|以上|>=|>|≥)\s*(\d+(?:\.\d+)?)",
                text,
                re.IGNORECASE,
            )
            if m_pb_max:
                hf["pb_max"] = float(m_pb_max.group(1))
                hf.setdefault("pb_min", 0.0)
            if m_pb_min:
                hf["pb_min"] = float(m_pb_min.group(1))

    # 3. Market Cap (市值)
    m_mv_range = re.search(
        r"(?:总?市值)\s*(?:在|介于)?\s*(\d+(?:\.\d+)?)\s*(万亿|亿|万)?\s*(?:~|～|-|—|到|至)\s*(\d+(?:\.\d+)?)\s*(万亿|亿|万)",
        text,
    )
    if m_mv_range:
        u2 = m_mv_range.group(4)
        u1 = m_mv_range.group(2) or u2
        v1 = _parse_cn_money_value(m_mv_range.group(1), u1, default_yi=True)
        v2 = _parse_cn_money_value(m_mv_range.group(3), u2, default_yi=True)
        hf["market_cap_min"], hf["market_cap_max"] = min(v1, v2), max(v1, v2)
    else:
        m_mv_min = re.search(
            r"(?:总?市值)\s*(?:大于等于|大于|高于|超过|不低于|不少于|>=|>|≥)?\s*(\d+(?:\.\d+)?)\s*(万亿|亿|万)\s*(?:以上|及以上)?",
            text,
        )
        m_mv_max = re.search(
            r"(?:总?市值)\s*(?:小于等于|小于|低于|不超过|不高于|不足|<=|<|≤)\s*(\d+(?:\.\d+)?)\s*(万亿|亿|万)",
            text,
        )
        if m_mv_max:
            hf["market_cap_max"] = _parse_cn_money_value(m_mv_max.group(1), m_mv_max.group(2), default_yi=True)
        elif m_mv_min and not re.search(
            r"(?:总?市值)\s*(\d+(?:\.\d+)?)\s*(?:万亿|亿|万)\s*(?:以下|以内)", text
        ):
            hf["market_cap_min"] = _parse_cn_money_value(m_mv_min.group(1), m_mv_min.group(2), default_yi=True)
        else:
            m_mv_below_suffix = re.search(
                r"(?:总?市值)\s*(\d+(?:\.\d+)?)\s*(万亿|亿|万)\s*(?:以下|以内)",
                text,
            )
            if m_mv_below_suffix:
                hf["market_cap_max"] = _parse_cn_money_value(
                    m_mv_below_suffix.group(1), m_mv_below_suffix.group(2), default_yi=True
                )

        if "market_cap_min" not in hf and "market_cap_max" not in hf:
            if re.search(r"大盘|蓝筹|白马|龙头大票", text):
                hf["market_cap_min"] = 300e8
            elif re.search(r"中小盘|小市值|小盘", text):
                hf["market_cap_max"] = 150e8

    # 4. Price (股价)
    m_price_range = re.search(
        r"(?:股价|价格|现价)\s*(?:在|介于)?\s*(\d+(?:\.\d+)?)\s*(?:~|～|-|—|到|至)\s*(\d+(?:\.\d+)?)\s*元?",
        text,
    )
    if m_price_range:
        p1, p2 = float(m_price_range.group(1)), float(m_price_range.group(2))
        hf["price_min"], hf["price_max"] = min(p1, p2), max(p1, p2)
    else:
        m_price_max = re.search(
            r"(?:股价|价格|现价)\s*(?:低于|小于等于|小于|不超过|<=|<|≤)?\s*(\d+(?:\.\d+)?)\s*元?\s*(?:以下|以内)",
            text,
        ) or re.search(
            r"(?:股价|价格|现价)\s*(?:低于|小于等于|小于|不超过|<=|<|≤)\s*(\d+(?:\.\d+)?)\s*元?",
            text,
        )
        m_price_min = re.search(
            r"(?:股价|价格|现价)\s*(?:高于|大于等于|大于|超过|不低于|>=|>|≥)\s*(\d+(?:\.\d+)?)\s*元?",
            text,
        ) or re.search(
            r"(?:股价|价格|现价)\s*(\d+(?:\.\d+)?)\s*元\s*以上",
            text,
        )
        if m_price_max:
            hf["price_max"] = float(m_price_max.group(1))
        if m_price_min:
            hf["price_min"] = float(m_price_min.group(1))
        if "price_max" not in hf and "低价股" in text:
            hf["price_max"] = 15.0

    # 5. Amount (成交额)
    m_amt = re.search(
        r"(?:成交额|成交量额)\s*(?:大于等于|大于|高于|超过|不低于|不少于|>=|>|≥)?\s*(\d+(?:\.\d+)?)\s*(亿|千万|百万|万)\s*(?:以上)?",
        text,
    )
    if m_amt:
        hf["amount_min"] = _parse_cn_money_value(m_amt.group(1), m_amt.group(2), default_yi=False)
    else:
        # Safe liquidity floor so custom queries avoid illiquid shells
        hf["amount_min"] = 50_000_000.0

    # 6. Turnover rate (换手率)
    m_tr = re.search(
        r"换手率?\s*(?:大于等于|大于|高于|超过|不低于|>=|>|≥)?\s*(\d+(?:\.\d+)?)\s*%?\s*(?:以上)?",
        text,
    )
    if m_tr and not re.search(r"换手率?\s*(?:小于|低于|不超过|<=|<|≤)", text):
        hf["turnover_rate_min"] = float(m_tr.group(1))

    # 7. Volume ratio / expansion / contraction
    m_vr = re.search(
        r"量比\s*(?:大于等于|大于|高于|超过|不低于|>=|>|≥)\s*(\d+(?:\.\d+)?)",
        text,
    )
    if m_vr:
        hf["volume_ratio_min"] = float(m_vr.group(1))
    elif "温和放量" in text:
        hf["volume_ratio_min"] = 1.2
        hf["volume_ratio_20d_max"] = 3.0
    elif re.search(r"明显放量|倍量|放量", text) and "缩量" not in text:
        hf["volume_ratio_min"] = 1.8
    elif "缩量" in text:
        hf["volume_ratio_20d_max"] = 1.3

    # 8. Daily change_pct
    m_chg_range = re.search(
        r"(?:今日|当日)?涨跌幅?\s*(?:在|介于)?\s*(-?\d+(?:\.\d+)?)\s*%?\s*(?:~|～|到|至)\s*(-?\d+(?:\.\d+)?)\s*%",
        text,
    )
    if m_chg_range:
        c1, c2 = float(m_chg_range.group(1)), float(m_chg_range.group(2))
        hf["change_pct_min"], hf["change_pct_max"] = min(c1, c2), max(c1, c2)
    else:
        m_gain_min = re.search(
            r"(?:今日|当日)?涨幅\s*(?:大于等于|大于|高于|超过|不低于|>=|>|≥)\s*(\d+(?:\.\d+)?)\s*%?",
            text,
        )
        m_gain_max = re.search(
            r"(?:今日|当日)?涨幅\s*(?:小于等于|小于|低于|不超过|以内|<=|<|≤)\s*(\d+(?:\.\d+)?)\s*%?",
            text,
        )
        m_drop_min = re.search(
            r"(?:今日|当日)?跌幅\s*(?:大于等于|大于|超过|>=|>|≥)\s*(\d+(?:\.\d+)?)\s*%?",
            text,
        )
        if m_gain_min:
            hf["change_pct_min"] = float(m_gain_min.group(1))
        if m_gain_max:
            hf["change_pct_max"] = float(m_gain_max.group(1))
        if m_drop_min:
            hf["change_pct_max"] = -abs(float(m_drop_min.group(1)))
        if "不追高" in text or "拒绝追高" in text:
            hf.setdefault("change_pct_max", 5.0)

    # 9. Moving averages & technical structure
    if re.search(r"均线多头|多头排列", text):
        hf["require_ma_bullish"] = True
    if re.search(r"站上\s*(?:20日均?线|MA20)|(?:20日均?线|MA20)\s*(?:上方|之上)", text, re.IGNORECASE):
        hf["require_price_above_ma20"] = True
    if re.search(r"回踩\s*(?:20日均?线|MA20|均线)", text, re.IGNORECASE):
        hf["require_price_above_ma20"] = True
        hf["pullback_to_ma20_pct_min"] = -2.0
        hf["pullback_to_ma20_pct_max"] = 6.0
    if re.search(r"突破\s*(?:近?20日高点|前高|平台)|创(?:近?20日)?新高", text):
        hf["breakout_20d_pct_min"] = -0.5
    m_dd = re.search(
        r"(?:20日)?回撤\s*(?:小于|低于|不超过|控制在|以内|<=|<|≤)\s*(\d+(?:\.\d+)?)\s*%?",
        text,
    )
    if m_dd:
        hf["max_drawdown_20d_pct_min"] = -abs(float(m_dd.group(1)))
    if re.search(r"MACD\s*(?:金叉|多头|翻红|向上)", text, re.IGNORECASE):
        hf["macd_status_whitelist"] = ["bullish"]
    if re.search(r"RSI\s*超卖|超跌", text, re.IGNORECASE):
        if "RSI" in text.upper():
            hf["rsi_status_whitelist"] = ["oversold"]

    # 10. Sector / theme keywords
    board_keywords: List[str] = []
    for kw in _KNOWN_BOARD_KEYWORDS:
        if kw.lower() in text.lower():
            # Avoid adding substring if a longer matched keyword already covers it (e.g. AI算力 vs 算力)
            if not any(kw in existing and kw != existing for existing in board_keywords):
                board_keywords.append(kw)

    # Explicit pattern like "XX板块" / "XX概念" / "XX题材" / "XX行业"
    for match in re.finditer(r"([\u4e00-\u9fa5A-Za-z]{2,8})(?:板块|概念|题材|行业|赛道)", text):
        cand_kw = match.group(1).strip()
        for prefix in ("的", "看", "选", "找", "属于", "聚焦", "偏好", "布局", "主线"):
            if cand_kw.startswith(prefix) and len(cand_kw) > len(prefix) + 1:
                cand_kw = cand_kw[len(prefix):]
        if cand_kw and cand_kw not in {"当前", "热门", "主流", "领涨", "核心", "细分", "相关", "景气"}:
            if not any(cand_kw in existing or existing in cand_kw for existing in board_keywords):
                board_keywords.append(cand_kw)

    # 11. Infer balanced factor weights from user intent
    weights: Dict[str, float] = {
        "value": 0.20,
        "momentum": 0.20,
        "stability": 0.20,
        "liquidity": 0.20,
        "activity": 0.12,
        "reversal": 0.08,
    }
    if "pe_ttm_max" in hf or "pb_max" in hf or re.search(r"价值|股息|红利|稳健|低估", text):
        weights["value"] += 0.22
        weights["stability"] += 0.10
    if "breakout_20d_pct_min" in hf or "volume_ratio_min" in hf or re.search(r"突破|强势|主升|领涨|动量", text):
        weights["momentum"] += 0.20
        weights["activity"] += 0.14
    if re.search(r"超跌|反转|错杀|抄底|修复", text):
        weights["reversal"] += 0.25
    if board_keywords:
        weights["theme_heat"] = 0.15

    total_w = sum(weights.values()) or 1.0
    norm_weights = {k: round(v / total_w, 4) for k, v in weights.items()}
    return hf, board_keywords[:4], norm_weights


def _try_llm_refine_custom_query(
    query: str,
    rule_hf: Dict[str, Any],
    rule_boards: List[str],
    pipeline_config: ScreeningRuntimeConfig,
) -> Optional[Dict[str, Any]]:
    """Optionally call fast LLM JSON parser (bounded 8s timeout) for nuanced phrasing."""
    if not pipeline_config.has_llm_config():
        return None
    try:
        from src.services.screening.llm_client import call_llm_json

        system_prompt = (
            "你是 A 股量化选股条件解析器。请将用户的自然语言选股需求解析为严格 JSON 对象，仅输出 JSON：\n"
            "{\n"
            '  "hard_filters": {\n'
            "    // 仅允许以下可选字段，用户未提及的字段不要输出：\n"
            "    // exclude_st(bool), pe_ttm_min(number), pe_ttm_max(number), pb_min(number), pb_max(number),\n"
            "    // market_cap_min(元,如100亿=10000000000), market_cap_max(元), price_min(元), price_max(元),\n"
            "    // amount_min(元,如8000万=80000000), turnover_rate_min(%), volume_ratio_min(number),\n"
            "    // volume_ratio_20d_max(number), change_pct_min(%), change_pct_max(%), change_60d_min(%), change_60d_max(%),\n"
            "    // require_ma_bullish(bool), require_price_above_ma20(bool),\n"
            "    // pullback_to_ma20_pct_min(%), pullback_to_ma20_pct_max(%), breakout_20d_pct_min(%),\n"
            "    // max_drawdown_20d_pct_min(负数%,如-12), macd_status_whitelist([\"bullish\"|\"neutral\"|\"bearish\"]),\n"
            "    // rsi_status_whitelist([\"oversold\"|\"neutral\"|\"overbought\"])\n"
            "  },\n"
            '  "board_keywords": ["行业或题材短词，最多3个，未提及则[]"],\n'
            '  "ranking_hints": "一句话提炼用户的定性择股偏好供L2排序参考"\n'
            "}"
        )
        user_prompt = f"用户选股描述：{query}"
        parsed, _meta = call_llm_json(
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            api_key=pipeline_config.llm_api_key,
            model=pipeline_config.llm_model,
            base_url=pipeline_config.llm_base_url,
            fallback_models=pipeline_config.llm_fallback_models,
            temperature=0.0,
            json_mode=pipeline_config.llm_json_mode,
            silent=True,
            channels=pipeline_config.llm_channels,
            config_path=str(pipeline_config.llm_config_path or ""),
            timeout_sec=min(8.0, float(pipeline_config.llm_timeout_sec or 8.0)),
            max_tokens=512,
        )
        if isinstance(parsed, dict):
            return parsed
    except Exception as exc:
        logger.debug("Custom screening LLM parse skipped, using deterministic rules: %s", exc)
    return None


def parse_natural_language_screening_query(
    query: str,
    *,
    pipeline_config: Optional[ScreeningRuntimeConfig] = None,
    enable_llm: bool = True,
) -> Dict[str, Any]:
    """Parse natural-language screening text into a transparent CustomScreeningSpec."""
    clean_query = " ".join(str(query or "").strip().split())
    if not clean_query:
        raise ValueError("自定义选股描述不能为空。")

    rule_hf, rule_boards, weights = _extract_rules_deterministic(clean_query)
    parse_mode = "rule"
    ranking_hints = f"用户自定义选股诉求：{clean_query}"

    # Only invoke LLM if deterministic parser found few explicit constraints or query has rich prose
    explicit_rule_count = len([k for k in rule_hf if k not in {"exclude_st", "amount_min"}]) + len(rule_boards)
    if enable_llm and pipeline_config is not None and (explicit_rule_count == 0 or len(clean_query) >= 14):
        llm_out = _try_llm_refine_custom_query(clean_query, rule_hf, rule_boards, pipeline_config)
        if isinstance(llm_out, dict):
            llm_hf = sanitize_hard_filter_dict(llm_out.get("hard_filters"))
            # Deterministic regex wins on exact numbers it already extracted; LLM fills remaining fields
            merged_hf = {**llm_hf, **rule_hf}
            rule_hf = sanitize_hard_filter_dict(merged_hf)
            llm_boards = [
                str(b).strip()
                for b in (llm_out.get("board_keywords") or [])
                if isinstance(b, str) and 1 < len(b.strip()) <= 10
            ]
            for b in llm_boards:
                if not any(b in existing or existing in b for existing in rule_boards):
                    rule_boards.append(b)
            rule_boards = rule_boards[:4]
            hint_text = str(llm_out.get("ranking_hints") or "").strip()
            if hint_text:
                ranking_hints = f"{hint_text}（原始诉求：{clean_query}）"
            parse_mode = "llm+rule"

    chips = build_chips_from_spec(rule_hf, rule_boards)
    notes: List[str] = []
    non_baseline_chips = [c for c in chips if c["id"] not in {"exclude_st", "amount_min"}]
    if not non_baseline_chips:
        notes.append("未检测到明确数值硬门槛，已启用基础防雷流动性过滤，并将您的语义偏好交由 AI 排序精选。")

    short_q = clean_query if len(clean_query) <= 18 else f"{clean_query[:17]}…"
    return {
        "query": clean_query,
        "title": f"自定义：{short_q}",
        "chips": chips,
        "hard_filters": sanitize_hard_filter_dict(rule_hf),
        "board_keywords": rule_boards,
        "factor_weights": weights,
        "ranking_hints": ranking_hints,
        "parse_mode": parse_mode,
        "notes": notes,
    }


def normalize_custom_spec_payload(raw_spec: Any) -> Optional[Dict[str, Any]]:
    """Normalize caller-supplied custom_spec (supporting chip-level edits from UI)."""
    if not isinstance(raw_spec, dict):
        return None

    query = " ".join(str(raw_spec.get("query") or "").strip().split())
    raw_chips = raw_spec.get("chips")
    if isinstance(raw_chips, list):
        rebuilt_hf: Dict[str, Any] = {}
        rebuilt_boards: List[str] = []
        for chip in raw_chips:
            if not isinstance(chip, dict):
                continue
            kind = str(chip.get("kind") or "hard_filter")
            if kind == "board_keyword":
                kw = str(chip.get("keyword") or "").strip()
                if kw and kw not in rebuilt_boards:
                    rebuilt_boards.append(kw)
            else:
                rebuilt_hf.update(sanitize_hard_filter_dict(chip.get("fields")))
        hf = rebuilt_hf
        boards = rebuilt_boards[:6]
    else:
        hf = sanitize_hard_filter_dict(raw_spec.get("hard_filters"))
        raw_boards = raw_spec.get("board_keywords") or []
        boards = [
            str(b).strip()
            for b in raw_boards
            if isinstance(b, str) and str(b).strip()
        ][:6]

    if not hf and not boards and not query:
        return None

    raw_weights = raw_spec.get("factor_weights")
    weights: Dict[str, float] = {}
    if isinstance(raw_weights, dict):
        for k, v in raw_weights.items():
            if isinstance(v, (int, float)) and v >= 0:
                weights[str(k)] = float(v)
    if not weights:
        weights = {
            "value": 0.22,
            "momentum": 0.22,
            "stability": 0.20,
            "liquidity": 0.20,
            "activity": 0.10,
            "reversal": 0.06,
        }

    short_q = query if len(query) <= 18 else f"{query[:17]}…"
    title = str(raw_spec.get("title") or (f"自定义：{short_q}" if short_q else "自定义条件")).strip()
    ranking_hints = str(
        raw_spec.get("ranking_hints")
        or (f"优先满足用户自定义选股诉求：{query}" if query else "")
    ).strip()

    return {
        "query": query,
        "title": title,
        "hard_filters": hf,
        "board_keywords": boards,
        "factor_weights": weights,
        "ranking_hints": ranking_hints,
        "chips": build_chips_from_spec(hf, boards),
    }


def build_strategy_from_custom_spec(
    spec: Dict[str, Any],
    *,
    market: str = "cn",
) -> Strategy:
    """Synthesize an in-memory Strategy object from a normalized custom_spec."""
    hf_kwargs = sanitize_hard_filter_dict(spec.get("hard_filters"))
    if "exclude_st" not in hf_kwargs:
        hf_kwargs["exclude_st"] = True
    boards = list(spec.get("board_keywords") or [])
    hints = str(spec.get("ranking_hints") or "").strip()
    if boards:
        board_line = f"重点聚焦板块/题材关键词：{'、'.join(boards)}"
        hints = f"{hints}\n{board_line}".strip() if hints else board_line

    title = str(spec.get("title") or "自定义选股").strip()
    return Strategy(
        name=title,
        display_name=title,
        description=str(spec.get("query") or title),
        version="custom-1.0",
        category="custom",
        tags=["custom"],
        analysis_skills=[],
        style=StrategyStyle(
            risk_profile="balanced",
            holding_period="swing",
            execution_style="custom",
            market_regime=["all"],
            capital_profile="medium_liquidity",
            ui_badge="自定义",
        ),
        screening=ScreeningConfig(
            enabled=True,
            market_scope=[market or "cn"],
            hard_filters=HardFilterConfig(**hf_kwargs),
            tech_weight=0.4,
            factor_weights=dict(spec.get("factor_weights") or {}),
            ranking_hints=hints,
            max_output=5,
        ),
    )
