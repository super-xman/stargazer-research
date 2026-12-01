import { Text, View, type ViewStyle } from "nsh";
import { Input } from "nsh/base";
import { GA } from "../theme/googleAccount";
import { PORTFOLIO_CURRENCIES } from "../utils/format";
import { GoogleSelectMenu } from "./GooglePrimitives";

const CURRENCY_META: Record<string, { symbol: string; name: string }> = {
  CNY: { symbol: "¥", name: "人民币" },
  HKD: { symbol: "HK$", name: "港元" },
  USD: { symbol: "$", name: "美元" },
  JPY: { symbol: "¥", name: "日元" },
  KRW: { symbol: "₩", name: "韩元" },
  TWD: { symbol: "NT$", name: "新台币" },
};

/**
 * Unified composite input box:
 * Left segment = currency selector dropdown (CNY / HKD / USD / ...),
 * Right segment = seamless decimal amount input.
 */
export function CurrencyAmountInput(props: {
  currency: string;
  onCurrencyChange: (currency: string) => void;
  amount: string;
  onAmountChange: (amount: string) => void;
  placeholder?: string;
  compact?: boolean;
  disabled?: boolean;
  inputTestID?: string;
  onPasteImage?: (file: File) => void;
  style?: ViewStyle;
}) {
  const compact = props.compact ?? false;
  const height = compact ? 38 : 42;
  const curCode = () => (props.currency || "CNY").toUpperCase();
  const curMeta = () => CURRENCY_META[curCode()] ?? { symbol: "", name: curCode() };

  const menuItems = () =>
    PORTFOLIO_CURRENCIES.map((code) => {
      const meta = CURRENCY_META[code];
      return {
        id: code,
        label: meta ? `${code} · ${meta.name} (${meta.symbol})` : code,
        checked: curCode() === code,
      };
    });

  return (
    <View
      style={[
        {
          height,
          flexDirection: "row",
          alignItems: "center",
          borderRadius: compact ? 10 : GA.radiusInput,
          backgroundColor: compact ? GA.surface : GA.canvas,
          borderWidth: 1,
          borderColor: GA.border,
          overflow: "hidden",
        },
        props.style,
      ]}
    >
      {/* Left half/segment: Currency dropdown trigger */}
      <GoogleSelectMenu
        accessibilityLabel="选择计价货币"
        disabled={props.disabled}
        items={menuItems()}
        onSelect={(id) => props.onCurrencyChange(id.toUpperCase())}
        minMenuWidth={180}
        style={{
          height: height - 2,
          paddingHorizontal: compact ? 8 : 12,
          backgroundColor: GA.surfaceElevated,
          borderRightWidth: 1,
          borderColor: GA.border,
          gap: 4,
          flexShrink: 0,
        }}
      >
        <Text
          style={{
            color: GA.accent,
            fontSize: compact ? 11 : 12,
            fontWeight: "600",
          }}
        >
          {curMeta().symbol ? `${curMeta().symbol} ${curCode()}` : curCode()}
        </Text>
      </GoogleSelectMenu>

      {/* Right half/segment: Seamless numeric amount input */}
      <Input
        testID={props.inputTestID}
        value={props.amount}
        onChange={(e) => props.onAmountChange(e.value)}
        onPaste={(e) => {
          if (!props.onPasteImage) return;
          const img = (e.files || []).find((f) => (f.type || "").startsWith("image/"));
          if (img) {
            props.onPasteImage(img);
          }
        }}
        placeholder={props.placeholder ?? "请输入成本价"}
        keyboardType="decimal-pad"
        disabled={props.disabled}
        style={{
          flex: 1,
          height: height - 2,
          paddingHorizontal: compact ? 10 : 12,
          color: GA.textPrimary,
          placeholderColor: GA.textMuted,
          fontSize: compact ? 13 : 14,
          backgroundColor: "transparent",
        }}
      />
    </View>
  );
}
