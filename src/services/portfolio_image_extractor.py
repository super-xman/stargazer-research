# -*- coding: utf-8 -*-
"""
Portfolio screenshot extractor (Vision LLM).

Extracts holding rows (symbol, name, quantity, avg_cost, currency, market)
from brokerage portfolio screenshots for review before committing.
"""

from __future__ import annotations

import base64
import json
import logging
import math
import random
import re
import time
from typing import Any, Dict, List, Optional, Tuple

from data_provider.base import canonical_stock_code, normalize_stock_code
from src.config import get_config
from src.market_context import detect_market
from src.services.image_stock_extractor import (
    ALLOWED_MIME,
    MAX_SIZE_BYTES,
    _call_litellm_vision,
    _get_api_keys_for_model,
    _resolve_vision_model,
    _verify_image_magic_bytes,
)

logger = logging.getLogger(__name__)

_VALID_CONFIDENCE = frozenset({"high", "medium", "low"})
_VALID_CURRENCIES = frozenset({"CNY", "HKD", "USD", "JPY", "KRW", "TWD"})
_FAKE_SYMBOLS = frozenset({"CODE", "SYMBOL", "NAME", "HIGH", "LOW", "MEDIUM", "CONFIDENCE", "JSON"})

PORTFOLIO_EXTRACT_PROMPT = """请分析这张券商持仓截图，提取账户可用剩余资金、当前实际持有（股数 > 0）的股票持仓记录，以及截图中显示已清仓（持仓股数为 0）的股票。

输出格式：仅返回有效的 JSON 对象，不要 markdown 围栏、不要任何额外说明：
{
  "available_cash": 49002.33,
  "available_cash_currency": "CNY",
  "items": [
    {
      "symbol": "股票代码",
      "name": "股票名称",
      "quantity": 1000,
      "avg_cost": 19.464,
      "currency": "CNY",
      "confidence": "high"
    }
  ],
  "cleared_items": [
    {
      "symbol": "股票代码",
      "name": "股票名称"
    }
  ]
}

提取规则：
1. available_cash：账户剩余可用资金/可用金额/现金余额（纯非负数字，去掉千分位逗号；务必只取“可用/可用资金/现金余额”，切勿误填“总资产”或“总市值”）。若截图中未展示可用资金，填 null。
2. available_cash_currency：可用资金币种，仅限 CNY / HKD / USD / JPY / KRW / TWD（内地券商如中信、华泰、东方财富、同花顺等默认 CNY）。
3. 严格过滤当日已清仓 / 零持仓股票（关键！）：
   - 许多券商（如中信证券等）当日清仓卖出的股票仍会暂留在列表中，特征为「持仓/可用」栏上方的「持仓」股数为 0（如 0 / 0），且「市值」为 0 或 0.00、「成本」为 0.000。
   - 凡是「持仓」股数为 0（或市值为 0.00）的已清仓股票，必须放入 cleared_items，严禁放入 items！更严禁把下方的「现价」（如 20.720）误填为 avg_cost！若截图中未直接印出该股票代码，cleared_items 中的 symbol 必须填 ""（严禁凭记忆猜测代码）。
   - 注意区分「当日新买入（A股 T+1）」与「已清仓」：若「持仓/可用」上方「持仓」> 0、仅下方「可用」为 0（如 200 / 0，且市值 > 0），属于正常实盘持仓，必须放入 items，quantity 取上方的「持仓」股数（如 200）！
4. items 中每条实际持仓（quantity 必须 > 0）：
   - symbol：截图中直接可见的股票代码（A股6位如 601166/688235、港股5位如 01810 或 HK01810、美股1-5字母如 AAPL、日韩台股带后缀如 7203.T）。若截图中该行只显示中文名称而未显示股票代码，symbol 必须填 ""，严禁凭记忆猜测或编造代码！
   - name：股票名称（如 百济神州、小米集团-W、阿里巴巴-W），与代码一一对应。
   - quantity：实际持仓股数（纯正数，去掉千分位逗号；「持仓/可用」双行栏只取上方的「持仓」总股数，切勿取下方「可用」或左侧「市值」）。若无法辨认填 null。
   - avg_cost：持仓成本价/均价（纯正数，去掉 ¥/HK$/$ 等币种符号；「成本/现价」双行栏只取上方的「成本价」，切勿取下方「现价」；若成本价为 0 或无法辨认填 null）。
   - currency：该持仓计价币种，仅限 CNY / HKD / USD / JPY / KRW / TWD。优先根据币种符号（¥/￥->CNY，HK$/港币->HKD，$/US$->USD）判断；无明确符号时按市场推断（A股 CNY、港股 HKD、美股 USD）。
   - confidence：high / medium / low。

若未找到任何持仓记录且无可用资金，返回：{"available_cash": null, "available_cash_currency": null, "items": [], "cleared_items": []}"""


def _default_currency_for_market(market: str) -> str:
    mapping = {
        "hk": "HKD",
        "us": "USD",
        "jp": "JPY",
        "kr": "KRW",
        "tw": "TWD",
    }
    return mapping.get((market or "").strip().lower(), "CNY")


def _infer_currency_from_text(raw_value: Any) -> Optional[str]:
    if not isinstance(raw_value, str):
        return None
    text = raw_value.strip().upper()
    if not text:
        return None
    if text in _VALID_CURRENCIES:
        return text
    if "HK$" in text or "HKD" in text or "港币" in text or "港元" in text:
        return "HKD"
    if "US$" in text or "USD" in text or "美元" in text:
        return "USD"
    if "RMB" in text or "CNY" in text or "人民币" in text or "¥" in text or "￥" in text:
        return "CNY"
    if "JPY" in text or "日元" in text:
        return "JPY"
    if "KRW" in text or "韩元" in text:
        return "KRW"
    if "TWD" in text or "NT$" in text or "台币" in text:
        return "TWD"
    if "$" in text:
        return "USD"
    return None


def _parse_positive_number(raw_value: Any) -> Optional[float]:
    if raw_value is None or isinstance(raw_value, bool):
        return None
    if isinstance(raw_value, (int, float)):
        val = float(raw_value)
        return val if math.isfinite(val) and val > 0 else None
    if isinstance(raw_value, str):
        cleaned = raw_value.strip()
        if not cleaned:
            return None
        cleaned = re.sub(r"^(?:HK\$|US\$|NT\$|CNY|HKD|USD|JPY|KRW|TWD|RMB|[¥￥$])\s*", "", cleaned, flags=re.IGNORECASE)
        cleaned = cleaned.replace(",", "").replace(" ", "")
        cleaned = re.sub(r"(?:股|手)$", "", cleaned)
        try:
            val = float(cleaned)
        except ValueError:
            return None
        return val if math.isfinite(val) and val > 0 else None
    return None


def _normalize_extracted_symbol(raw_symbol: str) -> Tuple[str, str]:
    """Return (normalized_symbol, market) or ('', '') when invalid."""
    text = (raw_symbol or "").strip().upper()
    if not text or text in _FAKE_SYMBOLS:
        return "", ""

    market = detect_market(text)
    if market == "hk":
        digits = text
        if digits.startswith("HK"):
            digits = digits[2:]
        elif digits.endswith(".HK"):
            digits = digits[:-3]
        if digits.isdigit() and 1 <= len(digits) <= 5:
            return f"HK{digits.zfill(5)}", "hk"
        return "", ""

    normalized = canonical_stock_code(normalize_stock_code(text))
    if not normalized or normalized in _FAKE_SYMBOLS:
        return "", ""

    if market == "cn":
        if normalized.isdigit() and len(normalized) == 6:
            return normalized, "cn"
        return "", ""

    if market == "us":
        if re.match(r"^[A-Z]{1,5}(\.[A-Z]{1,2})?$", normalized):
            return normalized, "us"
        return "", ""

    if market in {"jp", "kr", "tw"}:
        return normalized, market

    return "", ""


def _clean_stock_name_for_match(name: str) -> str:
    cleaned = re.sub(r"-(?:W|SW|S|B|U|UW|WR|R)$", "", (name or "").strip(), flags=re.IGNORECASE)
    cleaned = re.sub(r"^\*?ST", "", cleaned, flags=re.IGNORECASE)
    return re.sub(r"\s+", "", cleaned).upper()


def _resolve_symbol_by_name(name: str) -> Optional[str]:
    clean_query = (name or "").strip()
    if not clean_query:
        return None
    try:
        from src.data.stock_index_loader import search_stocks

        target_clean = _clean_stock_name_for_match(clean_query)
        candidates = search_stocks(clean_query, limit=5)
        for cand in candidates:
            if cand.get("asset_type") != "stock":
                continue
            cand_clean = _clean_stock_name_for_match(str(cand.get("name") or ""))
            if cand_clean and (cand_clean == target_clean or target_clean in cand_clean or cand_clean in target_clean):
                return str(cand["symbol"])
    except Exception as exc:
        logger.debug("[PortfolioImageExtractor] Local index lookup skipped for %s: %s", name, exc)

    try:
        from src.services.name_to_code_resolver import resolve_name_to_code

        return resolve_name_to_code(clean_query)
    except Exception as exc:
        logger.debug("[PortfolioImageExtractor] Name resolution skipped for %s: %s", name, exc)
        return None


def _resolve_symbol_and_market(symbol_text: str, name_text: Optional[str]) -> Tuple[str, str]:
    """Normalize symbol and cross-check against authoritative stock index when CJK name is given."""
    symbol_norm, market = _normalize_extracted_symbol(symbol_text)
    if symbol_norm and name_text and any("\u4e00" <= ch <= "\u9fff" for ch in name_text):
        try:
            from src.data.stock_index_loader import get_index_stock_name

            official_name = get_index_stock_name(symbol_norm)
            if official_name:
                off_clean = _clean_stock_name_for_match(official_name)
                ext_clean = _clean_stock_name_for_match(name_text)
                if off_clean and ext_clean and off_clean not in ext_clean and ext_clean not in off_clean:
                    resolved = _resolve_symbol_by_name(name_text)
                    if resolved:
                        corrected_sym, corrected_mkt = _normalize_extracted_symbol(resolved)
                        if corrected_sym:
                            logger.info(
                                "[PortfolioImageExtractor] Corrected hallucinated symbol %s (%s) -> %s for name %s",
                                symbol_norm,
                                official_name,
                                corrected_sym,
                                name_text,
                            )
                            return corrected_sym, corrected_mkt
        except Exception as exc:
            logger.debug("[PortfolioImageExtractor] Symbol/name cross-check skipped: %s", exc)

    if not symbol_norm and name_text:
        resolved = _resolve_symbol_by_name(name_text)
        if resolved:
            symbol_norm, market = _normalize_extracted_symbol(resolved)
    return symbol_norm, market


def _strip_markdown_fences(text: str) -> str:
    cleaned = (text or "").strip()
    for start in ("```json", "```"):
        if cleaned.startswith(start):
            cleaned = cleaned[len(start) :].strip()
            break
    end_idx = cleaned.rfind("```")
    if end_idx >= 0:
        cleaned = cleaned[:end_idx].strip()
    return cleaned


def _parse_non_negative_number(raw_value: Any) -> Optional[float]:
    if raw_value is None or isinstance(raw_value, bool):
        return None
    if isinstance(raw_value, (int, float)):
        val = float(raw_value)
        return val if math.isfinite(val) and val >= 0 else None
    if isinstance(raw_value, str):
        cleaned = raw_value.strip()
        if not cleaned:
            return None
        cleaned = re.sub(
            r"^(?:HK\$|US\$|NT\$|CNY|HKD|USD|JPY|KRW|TWD|RMB|[¥￥$])\s*",
            "",
            cleaned,
            flags=re.IGNORECASE,
        )
        cleaned = cleaned.replace(",", "").replace(" ", "")
        cleaned = re.sub(r"(?:元|港币|港元|美元)$", "", cleaned)
        try:
            val = float(cleaned)
        except ValueError:
            return None
        return val if math.isfinite(val) and val >= 0 else None
    return None


def extract_available_cash_from_text(text: str) -> Tuple[Optional[float], Optional[str]]:
    """Extract optional (available_cash, currency) from raw Vision LLM JSON response."""
    cleaned = _strip_markdown_fences(text)
    if not cleaned:
        return None, None
    parsed_data: Any = None
    try:
        parsed_data = json.loads(cleaned)
    except json.JSONDecodeError:
        try:
            from json_repair import repair_json

            parsed_data = repair_json(cleaned, return_objects=True)
        except Exception:
            parsed_data = None

    if not isinstance(parsed_data, dict):
        return None, None

    raw_cash = parsed_data.get("available_cash")
    if raw_cash is None:
        raw_cash = parsed_data.get("cash")
    if raw_cash is None:
        raw_cash = parsed_data.get("available_funds")

    cash_val = _parse_non_negative_number(raw_cash)
    if cash_val is None:
        return None, None

    currency = (
        _infer_currency_from_text(parsed_data.get("available_cash_currency"))
        or _infer_currency_from_text(raw_cash)
        or "CNY"
    )
    return round(cash_val, 6), currency


def _is_explicit_zero_holding(raw_item: Dict[str, Any]) -> bool:
    """Return True when a raw Vision item represents a cleared (0-share / 0-market-value) position."""
    if raw_item.get("cleared") is True:
        return True
    status_str = str(raw_item.get("status") or "").strip().lower()
    if status_str in {"cleared", "closed", "sold", "zero"}:
        return True

    raw_qty = raw_item.get("quantity")
    if raw_qty is None:
        raw_qty = raw_item.get("shares")
    if raw_qty is not None and not isinstance(raw_qty, bool):
        if isinstance(raw_qty, (int, float)):
            if math.isfinite(float(raw_qty)) and float(raw_qty) <= 0:
                return True
        elif isinstance(raw_qty, str):
            qty_clean = raw_qty.strip()
            # Handle both "0" and stacked "0/0" strings if returned raw by LLM
            if "/" in qty_clean:
                qty_clean = qty_clean.split("/", 1)[0].strip()
            parsed_non_neg = _parse_non_negative_number(qty_clean)
            if parsed_non_neg is not None and parsed_non_neg == 0.0:
                return True

    raw_mv = raw_item.get("market_value")
    if raw_mv is not None:
        mv_val = _parse_non_negative_number(raw_mv)
        if mv_val is not None and mv_val == 0.0 and _parse_positive_number(raw_qty) is None:
            return True

    return False


def extract_cleared_holdings_from_text(text: str) -> List[Dict[str, Any]]:
    """Extract normalized cleared (0-share) stock items from Vision LLM JSON output."""
    cleaned = _strip_markdown_fences(text)
    if not cleaned:
        return []
    parsed_data: Any = None
    try:
        parsed_data = json.loads(cleaned)
    except json.JSONDecodeError:
        try:
            from json_repair import repair_json

            parsed_data = repair_json(cleaned, return_objects=True)
        except Exception:
            parsed_data = None

    candidates: List[Any] = []
    if isinstance(parsed_data, dict):
        for key in ("cleared_items", "cleared", "closed_items"):
            if isinstance(parsed_data.get(key), list):
                candidates.extend(parsed_data[key])
        for key in ("items", "holdings", "positions", "data"):
            if isinstance(parsed_data.get(key), list):
                for item in parsed_data[key]:
                    if isinstance(item, dict) and _is_explicit_zero_holding(item):
                        candidates.append(item)
                break
    elif isinstance(parsed_data, list):
        for item in parsed_data:
            if isinstance(item, dict) and _is_explicit_zero_holding(item):
                candidates.append(item)

    by_symbol: Dict[str, Dict[str, Any]] = {}
    ordered: List[str] = []
    for raw_item in candidates:
        if not isinstance(raw_item, dict):
            continue
        raw_symbol = raw_item.get("symbol") or raw_item.get("code") or ""
        symbol_text = str(raw_symbol).strip() if raw_symbol is not None else ""
        raw_name = raw_item.get("name")
        name_text = str(raw_name).strip() if isinstance(raw_name, str) and raw_name.strip() else None

        symbol_norm, market = _resolve_symbol_and_market(symbol_text, name_text)
        if not symbol_norm:
            continue
        if symbol_norm not in by_symbol:
            ordered.append(symbol_norm)
        by_symbol[symbol_norm] = {
            "symbol": symbol_norm,
            "name": name_text,
            "market": market,
        }
    return [by_symbol[k] for k in ordered]


def _parse_holdings_from_text(text: str) -> Tuple[List[Dict[str, Any]], List[str]]:
    """Parse Vision LLM response text into normalized holding preview items."""
    cleaned = _strip_markdown_fences(text)
    parsed_data: Any = None
    try:
        parsed_data = json.loads(cleaned)
    except json.JSONDecodeError:
        try:
            from json_repair import repair_json

            parsed_data = repair_json(cleaned, return_objects=True)
            logger.debug("[PortfolioImageExtractor] Repaired malformed JSON response")
        except Exception:
            parsed_data = None

    if isinstance(parsed_data, dict):
        for key in ("items", "holdings", "positions", "data"):
            if isinstance(parsed_data.get(key), list):
                parsed_data = parsed_data[key]
                break

    if not isinstance(parsed_data, list):
        logger.info("[PortfolioImageExtractor] Parsed Vision response is not a list")
        return [], ["无法解析截图中的持仓结构，请尝试更清晰的持仓明细截图或改用手动录入。"]

    warnings: List[str] = []
    by_symbol: Dict[str, Dict[str, Any]] = {}
    ordered_keys: List[str] = []

    for index, raw_item in enumerate(parsed_data, start=1):
        if not isinstance(raw_item, dict):
            continue

        # Skip intraday cleared / 0-share positions so they never pollute active holdings
        if _is_explicit_zero_holding(raw_item):
            continue

        raw_symbol = raw_item.get("symbol") or raw_item.get("code") or ""
        symbol_text = str(raw_symbol).strip() if raw_symbol is not None else ""
        raw_name = raw_item.get("name")
        name_text = str(raw_name).strip() if isinstance(raw_name, str) and raw_name.strip() else None

        symbol_norm, market = _resolve_symbol_and_market(symbol_text, name_text)

        if not symbol_norm:
            label = name_text or symbol_text or f"第 {index} 条"
            warnings.append(f"未能识别「{label}」的有效股票代码，已跳过。")
            continue

        raw_qty = raw_item.get("quantity")
        if raw_qty is None:
            raw_qty = raw_item.get("shares")
        if isinstance(raw_qty, str) and "/" in raw_qty:
            # Handle "200/0" stacked 持仓/可用 text by taking top/left 持仓 shares
            raw_qty = raw_qty.split("/", 1)[0].strip()
        quantity = _parse_positive_number(raw_qty)

        raw_cost = raw_item.get("avg_cost")
        if raw_cost is None:
            raw_cost = raw_item.get("cost")
        if raw_cost is None:
            raw_cost = raw_item.get("price")
        if isinstance(raw_cost, str) and "/" in raw_cost:
            raw_cost = raw_cost.split("/", 1)[0].strip()
        avg_cost = _parse_positive_number(raw_cost)

        currency = (
            _infer_currency_from_text(raw_item.get("currency"))
            or _infer_currency_from_text(raw_cost)
            or _default_currency_for_market(market)
        )

        conf_raw = raw_item.get("confidence")
        confidence = (
            conf_raw.strip().lower()
            if isinstance(conf_raw, str) and conf_raw.strip().lower() in _VALID_CONFIDENCE
            else "medium"
        )

        row_warnings: List[str] = []
        if quantity is None:
            row_warnings.append("数量未识别，请手动补填")
        if avg_cost is None:
            row_warnings.append("成本价未识别，请手动补填")

        item_payload = {
            "symbol": symbol_norm,
            "name": name_text,
            "market": market,
            "quantity": quantity,
            "avg_cost": avg_cost,
            "currency": currency,
            "confidence": confidence,
            "warning": "；".join(row_warnings) if row_warnings else None,
        }

        if symbol_norm not in by_symbol:
            ordered_keys.append(symbol_norm)
        by_symbol[symbol_norm] = item_payload

    items = [by_symbol[key] for key in ordered_keys]
    return items, warnings


def extract_portfolio_holdings_from_image(
    image_bytes: bytes,
    mime_type: str,
) -> Tuple[List[Dict[str, Any]], List[str], str]:
    """
    Extract portfolio holdings from a brokerage screenshot using Vision LLM.

    Returns:
        (items, warnings, raw_text)
    """
    normalized_mime = (mime_type or "image/jpeg").strip().lower().split(";")[0].strip()
    if normalized_mime not in ALLOWED_MIME:
        raise ValueError(f"不支持的图片类型: {normalized_mime}。允许: {sorted(ALLOWED_MIME)}")

    if not image_bytes:
        raise ValueError("图片内容为空")

    if len(image_bytes) > MAX_SIZE_BYTES:
        raise ValueError(f"图片过大（最大 {MAX_SIZE_BYTES // (1024 * 1024)}MB）")

    _verify_image_magic_bytes(image_bytes, normalized_mime)

    image_b64 = base64.b64encode(image_bytes).decode("ascii")
    model = _resolve_vision_model()
    keys = _get_api_keys_for_model(model, get_config())

    last_error: Optional[Exception] = None
    for attempt in range(3):
        try:
            key = random.choice(keys) if keys else None
            raw = _call_litellm_vision(
                image_b64,
                normalized_mime,
                api_key=key,
                prompt=PORTFOLIO_EXTRACT_PROMPT,
                max_tokens=2048,
            )
            logger.debug("[PortfolioImageExtractor] raw LLM response:\n%s", raw)
            items, warnings = _parse_holdings_from_text(raw)
            logger.info(
                "[PortfolioImageExtractor] %s extracted %d holding(s) with %d warning(s)",
                model,
                len(items),
                len(warnings),
            )
            return items, warnings, raw
        except Exception as exc:
            last_error = exc
            if attempt < 2:
                delay = 2**attempt
                logger.warning(
                    "[PortfolioImageExtractor] Attempt %d/3 failed, retrying in %ds: %s",
                    attempt + 1,
                    delay,
                    exc,
                )
                time.sleep(delay)

    raise ValueError(f"Vision API 调用失败，请检查模型多模态能力、API Key 与网络: {last_error}") from last_error
