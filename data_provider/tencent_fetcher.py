# -*- coding: utf-8 -*-
"""Tencent direct daily K-line fetcher for A-share fallback routing."""

from __future__ import annotations

import logging
import os
import socket
import sys
import threading
import time
from datetime import datetime, timedelta
from typing import Any, Dict, Iterable, List, Optional

import pandas as pd
import requests
from requests.adapters import HTTPAdapter
from urllib3.connection import HTTPConnection, HTTPSConnection
from urllib3.connectionpool import HTTPConnectionPool, HTTPSConnectionPool
from urllib3.exceptions import ConnectTimeoutError, NameResolutionError, NewConnectionError
from urllib3.poolmanager import PoolManager
from urllib3.util import connection as urllib3_connection

try:
    import exchange_calendars as xcals
except ImportError:  # pragma: no cover - dependency is present in supported installs
    xcals = None

from .base import BaseFetcher, DataFetchError, STANDARD_COLUMNS, normalize_stock_code, is_bse_code
from .realtime_types import RealtimeSource, UnifiedRealtimeQuote, safe_float

logger = logging.getLogger(__name__)

_MAX_KLINE_BARS = 800
_REALTIME_QUOTE_CACHE_TTL_SECONDS = 30.0
_REALTIME_BATCH_CHUNK_SIZE = 60
_realtime_quote_cache_lock = threading.Lock()
_realtime_quote_cache: dict[str, tuple[float, UnifiedRealtimeQuote]] = {}
_ORIG_REQUESTS_GET = requests.get
_tencent_http_session_lock = threading.Lock()
_tencent_http_session: Optional[requests.Session] = None


def _create_ipv4_preferred_connection(
    address: tuple[str, int],
    timeout: Any = socket._GLOBAL_DEFAULT_TIMEOUT,
    source_address: Any = None,
    socket_options: Any = None,
) -> socket.socket:
    """Resolve and connect IPv4 first to avoid 10-20s dead IPv6 timeouts on dual-stack hosts."""
    host, port = address
    if host.startswith("["):
        host = host.strip("[]")
    last_err: Optional[BaseException] = None
    for family in (socket.AF_INET, socket.AF_INET6):
        try:
            addrinfos = socket.getaddrinfo(host, port, family, socket.SOCK_STREAM)
        except socket.gaierror as exc:
            last_err = exc
            continue
        for af, socktype, proto, _, sa in addrinfos:
            sock: Optional[socket.socket] = None
            try:
                sock = socket.socket(af, socktype, proto)
                urllib3_connection._set_socket_options(sock, socket_options)
                if timeout is not socket._GLOBAL_DEFAULT_TIMEOUT:
                    sock.settimeout(timeout)
                if source_address:
                    sock.bind(source_address)
                sock.connect(sa)
                return sock
            except OSError as exc:
                last_err = exc
                if sock is not None:
                    sock.close()
    if last_err is not None:
        raise last_err
    raise OSError("getaddrinfo returns an empty list")


class _IPv4PreferredHTTPConnection(HTTPConnection):
    def _new_conn(self) -> socket.socket:
        try:
            sock = _create_ipv4_preferred_connection(
                (self._dns_host, self.port),
                self.timeout,
                source_address=self.source_address,
                socket_options=self.socket_options,
            )
        except socket.gaierror as exc:
            raise NameResolutionError(self.host, self, exc) from exc
        except socket.timeout as exc:
            raise ConnectTimeoutError(
                self,
                f"Connection to {self.host} timed out. (connect timeout={self.timeout})",
            ) from exc
        except OSError as exc:
            raise NewConnectionError(
                self, f"Failed to establish a new connection: {exc}"
            ) from exc
        sys.audit("http.client.connect", self, self.host, self.port)
        return sock


class _IPv4PreferredHTTPSConnection(HTTPSConnection):
    def _new_conn(self) -> socket.socket:
        try:
            sock = _create_ipv4_preferred_connection(
                (self._dns_host, self.port),
                self.timeout,
                source_address=self.source_address,
                socket_options=self.socket_options,
            )
        except socket.gaierror as exc:
            raise NameResolutionError(self.host, self, exc) from exc
        except socket.timeout as exc:
            raise ConnectTimeoutError(
                self,
                f"Connection to {self.host} timed out. (connect timeout={self.timeout})",
            ) from exc
        except OSError as exc:
            raise NewConnectionError(
                self, f"Failed to establish a new connection: {exc}"
            ) from exc
        sys.audit("http.client.connect", self, self.host, self.port)
        return sock


class _IPv4PreferredHTTPConnectionPool(HTTPConnectionPool):
    ConnectionCls = _IPv4PreferredHTTPConnection


class _IPv4PreferredHTTPSConnectionPool(HTTPSConnectionPool):
    ConnectionCls = _IPv4PreferredHTTPSConnection


class IPv4PreferredHTTPAdapter(HTTPAdapter):
    """Requests HTTPAdapter that prefers IPv4 over unreachable IPv6 AAAA records."""

    def init_poolmanager(self, connections: int, maxsize: int, block: bool = False, **pool_kwargs: Any) -> None:
        self.poolmanager = PoolManager(
            num_pools=connections,
            maxsize=maxsize,
            block=block,
            **pool_kwargs,
        )
        self.poolmanager.pool_classes_by_scheme = {
            "http": _IPv4PreferredHTTPConnectionPool,
            "https": _IPv4PreferredHTTPSConnectionPool,
        }


def get_tencent_http_session() -> requests.Session:
    """Return shared Keep-Alive requests.Session with IPv4-preferred connection pool."""
    global _tencent_http_session
    if _tencent_http_session is None:
        with _tencent_http_session_lock:
            if _tencent_http_session is None:
                session = requests.Session()
                adapter = IPv4PreferredHTTPAdapter(pool_connections=8, pool_maxsize=16)
                session.mount("http://", adapter)
                session.mount("https://", adapter)
                _tencent_http_session = session
    return _tencent_http_session


def _tencent_http_get(
    url: str,
    *,
    params: Optional[Dict[str, Any]] = None,
    headers: Optional[Dict[str, str]] = None,
    timeout: float = 8,
) -> requests.Response:
    # Preserve compatibility with unit tests that patch data_provider.tencent_fetcher.requests.get
    if requests.get is not _ORIG_REQUESTS_GET:
        return requests.get(url, params=params, headers=headers, timeout=timeout)
    return get_tencent_http_session().get(url, params=params, headers=headers, timeout=timeout)


class TencentFetcher(BaseFetcher):
    """Fetch qfq daily K-line data from Tencent's direct quote endpoint."""

    name = "TencentFetcher"
    # This direct endpoint is the last-resort A-share daily fallback. Keeping
    # it at priority 0 made a single Efinance failure skip the richer built-in
    # fallback chain and try Tencent before AkShare/PyTDX/Baostock/YFinance.
    priority = 5
    allow_empty_daily_data = True

    _KLINE_ENDPOINT = "https://web.ifzq.gtimg.cn/appstock/app/fqkline/get"
    _QUOTE_ENDPOINT = "https://qt.gtimg.cn/q"
    _HTTP_TIMEOUT_SECONDS = 8

    def __init__(self) -> None:
        self.priority = _read_tencent_priority()

    def _fetch_raw_data(self, stock_code: str, start_date: str, end_date: str) -> pd.DataFrame:
        symbol = _to_tencent_symbol(stock_code)
        if not symbol:
            raise DataFetchError(f"TencentFetcher unsupported stock code: {stock_code}")

        lookback = _estimate_lookback_days(start_date=start_date, end_date=end_date)
        explicit_start = _format_tencent_date(start_date)
        explicit_end = _format_tencent_date(end_date)
        explicit_window = (
            f"{explicit_start},{explicit_end}"
            if explicit_start and explicit_end
            else ","
        )
        response = _tencent_http_get(
            self._KLINE_ENDPOINT,
            params={"param": f"{symbol},day,{explicit_window},{lookback},qfq"},
            headers={"User-Agent": "Mozilla/5.0", "Accept": "application/json,text/plain,*/*"},
            timeout=self._HTTP_TIMEOUT_SECONDS,
        )
        response.raise_for_status()
        payload = response.json()
        rows = _extract_kline_rows(payload, symbol=symbol)
        if not rows:
            logger.info("TencentFetcher empty daily history for %s", stock_code)
            return _empty_daily_frame()

        df = pd.DataFrame(rows)
        first_returned_date = _first_returned_date(df)
        if first_returned_date and _is_capped_history_incomplete(
            first_returned_date=first_returned_date,
            start_date=start_date,
            lookback=lookback,
            returned_rows=len(rows),
        ):
            logger.info(
                "TencentFetcher incomplete capped daily history for %s: first_date=%s requested_start=%s",
                stock_code,
                first_returned_date,
                start_date,
            )
            return _empty_daily_frame()

        df = df[(df["date"] >= start_date) & (df["date"] <= end_date)]
        if df.empty:
            logger.info(
                "TencentFetcher daily history outside requested range for %s: %s~%s",
                stock_code,
                start_date,
                end_date,
            )
            return _empty_daily_frame()
        return df

    def _normalize_data(self, df: pd.DataFrame, stock_code: str) -> pd.DataFrame:
        normalized = df.copy()
        for column in ("open", "high", "low", "close", "volume", "amount"):
            if column in normalized.columns:
                normalized[column] = pd.to_numeric(normalized[column], errors="coerce")
        if "pct_chg" not in normalized.columns:
            normalized["pct_chg"] = normalized["close"].pct_change().fillna(0.0) * 100
        normalized = normalized[["date", "open", "high", "low", "close", "volume", "amount", "pct_chg"]]
        return normalized

    def get_stock_name(self, stock_code: str) -> Optional[str]:
        symbol = _to_tencent_symbol(stock_code)
        if not symbol:
            return None
        try:
            response = _tencent_http_get(
                f"{self._QUOTE_ENDPOINT}={symbol}",
                headers={"Referer": "https://finance.qq.com", "User-Agent": "Mozilla/5.0"},
                timeout=self._HTTP_TIMEOUT_SECONDS,
            )
            response.raise_for_status()
            response.encoding = "gbk"
            content = response.text.strip()
            data_start = content.find('"')
            data_end = content.rfind('"')
            if data_start == -1 or data_end <= data_start:
                return None
            fields = content[data_start + 1:data_end].split("~")
            if len(fields) <= 2 or fields[2].strip() != symbol[2:]:
                return None
            name = fields[1].strip()
            return name or None
        except Exception:
            logger.debug(
                "TencentFetcher stock name lookup failed for %s",
                stock_code,
                exc_info=True,
            )
            return None

    @staticmethod
    def _parse_quote_payload(stock_code: str, payload: str) -> Optional[UnifiedRealtimeQuote]:
        data_start = payload.find('"')
        data_end = payload.rfind('"')
        if data_start == -1 or data_end <= data_start:
            return None
        fields = payload[data_start + 1 : data_end].split("~")
        if len(fields) < 35:
            return None

        price = safe_float(fields[3])
        pre_close = safe_float(fields[4])
        if (price is None or price <= 0) and pre_close is not None and pre_close > 0:
            price = pre_close
        if price is None or price <= 0:
            return None

        return UnifiedRealtimeQuote(
            code=stock_code,
            name=fields[1].strip(),
            source=RealtimeSource.TENCENT,
            price=price,
            change_pct=safe_float(fields[32]),
            change_amount=safe_float(fields[31]),
            volume=safe_float(fields[6]),
            amount=safe_float(fields[37]) if len(fields) > 37 else None,
            open_price=safe_float(fields[5]),
            high=safe_float(fields[33]),
            low=safe_float(fields[34]),
            pre_close=pre_close,
        )

    def prefetch_realtime_quotes(
        self,
        stock_codes: Iterable[str],
    ) -> Dict[str, UnifiedRealtimeQuote]:
        """Batch-fetch CN & HK realtime quotes in one Keep-Alive IPv4 request and warm cache."""
        now = time.monotonic()
        symbol_to_codes: Dict[str, List[str]] = {}
        results: Dict[str, UnifiedRealtimeQuote] = {}

        with _realtime_quote_cache_lock:
            for code in stock_codes:
                sym = _to_tencent_hk_symbol(code) or _to_tencent_symbol(code)
                if not sym:
                    continue
                cached = _realtime_quote_cache.get(sym)
                if cached and cached[0] > now:
                    results[code] = cached[1]
                    continue
                symbol_to_codes.setdefault(sym, []).append(code)

        missing_symbols = list(symbol_to_codes.keys())
        if not missing_symbols:
            return results

        for start in range(0, len(missing_symbols), _REALTIME_BATCH_CHUNK_SIZE):
            chunk = missing_symbols[start : start + _REALTIME_BATCH_CHUNK_SIZE]
            try:
                response = _tencent_http_get(
                    f"{self._QUOTE_ENDPOINT}={','.join(chunk)}",
                    headers={"Referer": "https://finance.qq.com", "User-Agent": "Mozilla/5.0"},
                    timeout=self._HTTP_TIMEOUT_SECONDS,
                )
                response.raise_for_status()
                response.encoding = "gbk"
                expires_at = time.monotonic() + _REALTIME_QUOTE_CACHE_TTL_SECONDS
                parsed_entries: List[tuple[str, UnifiedRealtimeQuote]] = []
                for raw_line in response.text.splitlines():
                    line = raw_line.strip()
                    if not line.startswith("v_"):
                        continue
                    eq_idx = line.find("=")
                    if eq_idx <= 2:
                        continue
                    sym = line[2:eq_idx].strip()
                    codes = symbol_to_codes.get(sym)
                    if not codes:
                        continue
                    quote = self._parse_quote_payload(codes[0], line[eq_idx + 1 :])
                    if quote is not None:
                        parsed_entries.append((sym, quote))
                        for c in codes:
                            results[c] = quote
                if parsed_entries:
                    with _realtime_quote_cache_lock:
                        for sym, quote in parsed_entries:
                            _realtime_quote_cache[sym] = (expires_at, quote)
            except Exception as exc:
                logger.warning(
                    "TencentFetcher batch realtime quote failed for %d symbols: %s",
                    len(chunk),
                    exc,
                )

        return results

    def get_realtime_quote(self, stock_code: str) -> Optional[UnifiedRealtimeQuote]:
        """Fetch single-stock realtime quote via Tencent qt.gtimg.cn (CN & HK)."""
        symbol = _to_tencent_hk_symbol(stock_code) or _to_tencent_symbol(stock_code)
        if not symbol:
            return None

        now = time.monotonic()
        with _realtime_quote_cache_lock:
            cached = _realtime_quote_cache.get(symbol)
            if cached and cached[0] > now:
                return cached[1]

        try:
            response = _tencent_http_get(
                f"{self._QUOTE_ENDPOINT}={symbol}",
                headers={"Referer": "https://finance.qq.com", "User-Agent": "Mozilla/5.0"},
                timeout=self._HTTP_TIMEOUT_SECONDS,
            )
            response.raise_for_status()
            response.encoding = "gbk"
            quote = self._parse_quote_payload(stock_code, response.text.strip())
            if quote is None:
                return None
            with _realtime_quote_cache_lock:
                _realtime_quote_cache[symbol] = (
                    time.monotonic() + _REALTIME_QUOTE_CACHE_TTL_SECONDS,
                    quote,
                )
            return quote
        except Exception as exc:
            logger.warning("TencentFetcher realtime quote failed for %s: %s", stock_code, exc)
            return None


def _to_tencent_hk_symbol(stock_code: str) -> str:
    raw = (stock_code or "").strip().upper()
    if not raw:
        return ""
    if raw.startswith("HK"):
        digits = raw[2:]
    elif raw.endswith(".HK"):
        digits = raw[:-3]
    elif raw.isdigit() and len(raw) == 5:
        digits = raw
    else:
        return ""
    if digits.isdigit() and 1 <= len(digits) <= 5:
        return f"hk{digits.zfill(5)}"
    return ""


def _to_tencent_symbol(stock_code: str) -> str:
    raw_code = (stock_code or "").strip().upper()
    code = normalize_stock_code(stock_code)
    if not code or not code.isdigit() or len(code) != 6:
        return ""
    if raw_code.startswith(("SH", "SS")) or raw_code.endswith((".SH", ".SS")):
        return f"sh{code}"
    if raw_code.startswith("SZ") or raw_code.endswith(".SZ"):
        return f"sz{code}"
    if raw_code.startswith("BJ") or raw_code.endswith(".BJ"):
        return f"bj{code}"
    if is_bse_code(code):
        return f"bj{code}"
    if code.startswith(("6", "5", "9")):
        return f"sh{code}"
    return f"sz{code}"


def _read_tencent_priority() -> int:
    raw_value = os.getenv("TENCENT_PRIORITY", "5")
    try:
        return int(str(raw_value).strip())
    except (TypeError, ValueError):
        logger.warning(
            "TENCENT_PRIORITY=%r is not a valid integer; falling back to 5",
            raw_value,
        )
        return 5


def _estimate_lookback_days(*, start_date: str, end_date: str) -> int:
    try:
        start = datetime.strptime(start_date, "%Y-%m-%d")
        end = datetime.strptime(end_date, "%Y-%m-%d")
        calendar_days = max(1, (end - start).days + 1)
    except ValueError:
        calendar_days = 90
    # Trading days are sparse over calendar days; add margin for holidays/suspensions.
    return max(30, min(_MAX_KLINE_BARS, int(calendar_days * 1.8) + 20))


def _empty_daily_frame() -> pd.DataFrame:
    return pd.DataFrame(columns=STANDARD_COLUMNS)


def _first_returned_date(df: pd.DataFrame) -> Optional[str]:
    if "date" not in df.columns or df.empty:
        return None
    dates = pd.to_datetime(df["date"], errors="coerce").dropna()
    if dates.empty:
        return None
    return dates.min().strftime("%Y-%m-%d")


def _is_capped_history_incomplete(
    *,
    first_returned_date: str,
    start_date: str,
    lookback: int,
    returned_rows: int,
) -> bool:
    hit_cap = lookback >= _MAX_KLINE_BARS and returned_rows >= _MAX_KLINE_BARS
    if not hit_cap:
        return False
    try:
        first = datetime.strptime(first_returned_date, "%Y-%m-%d")
        requested_start = datetime.strptime(start_date, "%Y-%m-%d")
    except ValueError:
        return False
    return first > _first_trading_date_on_or_after(requested_start)


def _first_trading_date_on_or_after(start_date: datetime) -> datetime:
    if xcals is not None:
        try:
            cal = xcals.get_calendar("XSHG")
            session = cal.date_to_session(start_date.date(), direction="next")
            return datetime.combine(session.date(), datetime.min.time())
        except Exception:
            pass

    current = start_date
    while current.weekday() >= 5:
        current += timedelta(days=1)
    return current


def _format_tencent_date(date_text: str) -> Optional[str]:
    try:
        return datetime.strptime(date_text, "%Y-%m-%d").strftime("%Y-%m-%d")
    except ValueError:
        return None


def _is_star_market(symbol: str) -> bool:
    """Return True for STAR Market codes (688xxx, and 689xxx CDRs).

    Accepts Tencent symbols (``sh688111``), bare codes (``688111``) and
    suffixed codes (``688111.SH``).
    """
    code = (symbol or "").strip().lower()
    if code[:2] in ("sh", "sz", "bj"):
        code = code[2:]
    return code.startswith(("688", "689"))


def _lots_to_shares(volume: Any, symbol: str = "") -> Any:
    """Convert Tencent daily K-line volume to shares.

    Tencent reports volume in lots (手, 100 shares) for most A-shares, but in
    shares (股) for STAR Market stocks (688/689). Multiplying STAR Market volume
    by 100 inflates it 100x (Refs #2350).
    """
    try:
        value = float(volume)
    except (TypeError, ValueError):
        return volume
    return value if _is_star_market(symbol) else value * 100


def _extract_kline_rows(payload: dict[str, Any], *, symbol: str) -> list[dict[str, Any]]:
    data = payload.get("data") if isinstance(payload, dict) else None
    item = data.get(symbol) if isinstance(data, dict) else None
    if not isinstance(item, dict):
        return []
    rows = item.get("qfqday") or item.get("day") or []
    result: list[dict[str, Any]] = []
    for row in rows:
        if not isinstance(row, list) or len(row) < 6:
            continue
        amount: Optional[Any] = row[6] if len(row) > 6 else None
        result.append(
            {
                "date": str(row[0]),
                "open": row[1],
                "close": row[2],
                "high": row[3],
                "low": row[4],
                "volume": _lots_to_shares(row[5], symbol),
                "amount": amount,
            }
        )
    return result
