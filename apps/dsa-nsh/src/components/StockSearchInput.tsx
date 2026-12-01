import { Overlay, signal, Text, View, type ViewRef, type ViewStyle } from "nsh";
import { Button, Input } from "nsh/base";
import { dsaApi, type StockSearchItem } from "../api/dsa";
import { GA } from "../theme/googleAccount";
import { formatMarketLabel } from "../utils/format";
import { GoogleButton, StatusPill, type GoogleButtonVariant } from "./GooglePrimitives";

const CJK_RE = /[\u4e00-\u9fff]/;

/**
 * Resolve a free-text stock query (code, Chinese/English name, alias, or pinyin)
 * into a concrete stock symbol using `/api/v1/stocks/search` when needed.
 */
export async function resolveStockQuery(
  raw: string,
  cachedSuggestions?: StockSearchItem[],
): Promise<{ symbol: string; item: StockSearchItem | null }> {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { symbol: "", item: null };
  }
  const upper = trimmed.toUpperCase();
  const list = cachedSuggestions || [];
  const exactInCache = list.find(
    (it) =>
      it.symbol.toUpperCase() === upper ||
      it.display_code.toUpperCase() === upper ||
      it.canonical_code.toUpperCase() === upper ||
      it.name.toUpperCase() === upper,
  );
  if (exactInCache) {
    return { symbol: exactInCache.symbol, item: exactInCache };
  }

  // If user typed Chinese characters or non-standard name/pinyin, resolve via backend search
  const looksLikeStandardCode =
    /^(?:\d{6}|(?:SH|SZ|BJ)\d{6}|HK\d{1,5}|\d{5}|\d{1,5}\.HK|\d{4,6}\.(?:T|KS|KQ|TW|TWO)|[A-Z]{1,5}(?:\.[A-Z]{1,2})?)$/i.test(
      trimmed,
    );

  if (!looksLikeStandardCode || CJK_RE.test(trimmed)) {
    if (list.length > 0) {
      return { symbol: list[0].symbol, item: list[0] };
    }
    try {
      const res = await dsaApi.searchStocks(trimmed, 5);
      if (res.items && res.items.length > 0) {
        return { symbol: res.items[0].symbol, item: res.items[0] };
      }
    } catch {
      // Fallback to raw trimmed value if search API fails
    }
  }

  return { symbol: trimmed, item: null };
}

/**
 * Reusable stock code / name autocomplete input in Google Account Dark style.
 * Works identically across Home, Portfolio, Reports, Backtest, and Alerts.
 */
export function StockSearchInput(props: {
  value: string;
  onChange: (value: string) => void;
  onSelect?: (item: StockSearchItem) => void;
  onSubmitResolved?: (symbol: string, item: StockSearchItem | null) => void | Promise<void>;
  onClear?: () => void;
  placeholder?: string;
  variant?: "pill" | "field";
  showSearchIcon?: boolean;
  actionLabel?: string;
  actionVariant?: GoogleButtonVariant;
  actionDisabled?: boolean;
  maxWidth?: number;
  onPasteImage?: (file: File) => void;
  style?: ViewStyle;
}) {
  const variant = props.variant ?? "field";
  const isPill = variant === "pill";

  const anchorRef = signal<ViewRef | null>(null);
  const anchorWidth = signal<number>(320);
  const suggestions = signal<StockSearchItem[]>([]);
  const lastPicked = signal<StockSearchItem | null>(null);
  const open = signal(false);
  const searching = signal(false);
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let searchSeq = 0;

  const triggerSearch = (text: string) => {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    const q = text.trim();
    if (!q) {
      suggestions.set([]);
      open.set(false);
      searching.set(false);
      return;
    }

    const seq = ++searchSeq;
    debounceTimer = setTimeout(() => {
      searching.set(true);
      void dsaApi
        .searchStocks(q, 6)
        .then((res) => {
          if (seq !== searchSeq) return;
          const items = res.items || [];
          suggestions.set(items);
          open.set(items.length > 0);
        })
        .catch(() => {
          if (seq !== searchSeq) return;
          suggestions.set([]);
          open.set(false);
        })
        .finally(() => {
          if (seq === searchSeq) {
            searching.set(false);
          }
        });
    }, 160);
  };

  const handleTextChange = (nextVal: string) => {
    const picked = lastPicked();
    if (picked && picked.symbol.toUpperCase() !== nextVal.trim().toUpperCase()) {
      lastPicked.set(null);
    }
    props.onChange(nextVal);
    triggerSearch(nextVal);
  };

  const handleClear = () => {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    searchSeq += 1;
    suggestions.set([]);
    open.set(false);
    searching.set(false);
    lastPicked.set(null);
    props.onChange("");
    props.onClear?.();
  };

  const handlePick = (item: StockSearchItem) => {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    searchSeq += 1;
    lastPicked.set(item);
    props.onChange(item.symbol);
    suggestions.set([]);
    open.set(false);
    props.onSelect?.(item);
  };

  const handleSubmit = async () => {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    open.set(false);
    const picked = lastPicked();
    const cached = picked ? [picked, ...suggestions()] : suggestions();
    const resolved = await resolveStockQuery(props.value, cached);
    if (resolved.item) {
      lastPicked.set(resolved.item);
      props.onChange(resolved.symbol);
      props.onSelect?.(resolved.item);
    }
    if (props.onSubmitResolved) {
      await props.onSubmitResolved(resolved.symbol, resolved.item);
    }
  };

  return (
    <View
      style={[
        {
          width: "100%",
          ...(props.maxWidth ? { maxWidth: props.maxWidth } : {}),
        },
        props.style,
      ]}
    >
      <View
        ref={(node) => anchorRef.set(node)}
        onLayout={(e) => {
          if (e.bounds.size.width > 0) {
            anchorWidth.set(e.bounds.size.width);
          }
        }}
        style={{
          height: isPill ? 46 : 42,
          borderRadius: isPill ? GA.radiusPill : GA.radiusInput,
          backgroundColor: isPill ? GA.surfaceElevated : GA.canvas,
          borderWidth: 1,
          borderColor: GA.border,
          paddingLeft: isPill ? 16 : 12,
          paddingRight: props.actionLabel ? 6 : 10,
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
        }}
      >
        <If when={Boolean(props.showSearchIcon)}>
          <Text style={{ color: GA.textSecondary, fontSize: 15 }}>⌕</Text>
        </If>
        <Input
          value={props.value}
          onChange={(e) => handleTextChange(e.value)}
          onSubmit={() => void handleSubmit()}
          onPaste={(e) => {
            if (!props.onPasteImage) return;
            const img = (e.files || []).find((f) => (f.type || "").startsWith("image/"));
            if (img) {
              props.onPasteImage(img);
            }
          }}
          placeholder={props.placeholder ?? "输入股票代码或名称（如 601166 / 小米 / AAPL）"}
          style={{
            flex: 1,
            height: isPill ? 40 : 38,
            color: GA.textPrimary,
            placeholderColor: GA.textMuted,
            fontSize: isPill ? 14 : 13,
            backgroundColor: "transparent",
          }}
        />
        <If when={props.value.length > 0}>
          <Button
            accessibilityLabel="清空输入"
            onPress={handleClear}
            style={{
              width: 24,
              height: 24,
              borderRadius: 12,
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
            }}
            hoverStyle={{ backgroundColor: "rgba(227, 227, 227, 0.1)" }}
          >
            <Text style={{ color: GA.textSecondary, fontSize: 13 }}>×</Text>
          </Button>
        </If>
        <If when={Boolean(props.actionLabel)}>
          <GoogleButton
            label={props.actionLabel || ""}
            variant={props.actionVariant ?? "filled"}
            compact
            disabled={props.actionDisabled}
            onPress={() => void handleSubmit()}
          />
        </If>
      </View>

      {/* Floating Autocomplete Suggestions Overlay (Zero Layout Shift) */}
      <If when={open() && suggestions().length > 0 && anchorRef() !== null}>
        <Overlay
          anchor={anchorRef()}
          placement="bottom"
          align="start"
          offset={6}
          margin={12}
          onPressOutside={() => open.set(false)}
          onCancel={() => open.set(false)}
        >
          <View
            style={{
              width: Math.max(260, anchorWidth()),
              maxWidth: 580,
              borderRadius: 14,
              backgroundColor: GA.surfaceElevated,
              borderWidth: 1,
              borderColor: GA.borderStrong,
              boxShadow: [{ x: 0, y: 10, blur: 28, color: "#00000080" }],
              padding: 6,
              gap: 4,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                alignItems: "center",
                paddingHorizontal: 8,
                paddingVertical: 2,
              }}
            >
              <Text style={{ color: GA.textMuted, fontSize: 11 }}>
                {searching() ? "匹配中..." : "匹配结果（点击选择）"}
              </Text>
              <Button
                onPress={() => open.set(false)}
                style={{ paddingHorizontal: 4, cursor: "pointer" }}
              >
                <Text style={{ color: GA.textMuted, fontSize: 11 }}>收起</Text>
              </Button>
            </View>

            <Each of={suggestions()} key={(it) => `${it.market}-${it.canonical_code}`}>
              {(item) => (
                <Button
                  onPress={() => handlePick(item())}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    paddingHorizontal: 10,
                    paddingVertical: 8,
                    borderRadius: 10,
                    backgroundColor: GA.canvas,
                    gap: 8,
                    cursor: "pointer",
                  }}
                  hoverStyle={{ backgroundColor: GA.surfaceHover }}
                  activeStyle={{ backgroundColor: GA.border }}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1 }}>
                    <Text style={{ color: GA.textPrimary, fontSize: 13, fontWeight: "600" }}>
                      {item().name}
                    </Text>
                    <Text style={{ color: GA.accent, fontSize: 12, fontWeight: "500" }}>
                      {item().symbol}
                    </Text>
                  </View>
                  <StatusPill label={`${formatMarketLabel(item().market)} · ${item().currency}`} />
                </Button>
              )}
            </Each>
          </View>
        </Overlay>
      </If>
    </View>
  );
}
