import { Canvas, cleanup, Overlay, Path2D, signal, Text, View, type JSX, type ViewStyle } from "nsh";
import {
  Button,
  HoverCard,
  Input,
  Menu,
  MenuItem,
  MenuSeparator,
  Popover,
  type Align,
  type Placement,
} from "nsh/base";
import { GA } from "../theme/googleAccount";
import {
  formatCompactWan,
  formatPct,
  formatPlainAmount,
  formatSignedPct,
  parsePrincipalInput,
} from "../utils/format";

export function PastelIconBadge(props: {
  glyph: string;
  bg: string;
  fg: string;
  size?: number;
}) {
  const size = props.size ?? 32;
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: props.bg,
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
      }}
    >
      <Text
        style={{
          color: props.fg,
          fontSize: Math.round(size * 0.48),
          fontWeight: "600",
        }}
      >
        {props.glyph}
      </Text>
    </View>
  );
}

export const EXPAND_BADGE_SIZE = 18;
export const DROPDOWN_CHEVRON_SIZE = 14;

/**
 * Clean, borderless Card / Accordion Disclosure Chevron (no outer circle or fill).
 * Unified across Backtest details, Pending verification list, Screening candidates, and Hotspot panels.
 */
export function ExpandChevronBadge(props: {
  expanded: boolean | (() => boolean);
  tone?: "default" | "warning";
  size?: number;
  testID?: string;
  style?: ViewStyle;
}) {
  const size = props.size ?? EXPAND_BADGE_SIZE;
  const isExpanded = (): boolean =>
    typeof props.expanded === "function" ? props.expanded() : props.expanded;

  const strokeColor = (): string => {
    if (props.tone === "warning") {
      return GA.warning;
    }
    return isExpanded() ? GA.accent : GA.textSecondary;
  };

  return (
    <View
      testID={props.testID}
      style={[
        {
          width: size,
          height: size,
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
          pointerEvents: "none",
        },
        props.style,
      ]}
    >
      <Canvas
        style={{
          width: size,
          height: size,
          pointerEvents: "none",
        }}
        draw={(cx, dim) => {
          const w = dim.width || size;
          const h = dim.height || size;
          const open = isExpanded();
          cx.clearRect(0, 0, w, h);
          cx.save();
          cx.scale(w / 24, h / 24);
          cx.beginPath();
          if (open) {
            cx.moveTo(6.5, 14.5);
            cx.lineTo(12, 9);
            cx.lineTo(17.5, 14.5);
          } else {
            cx.moveTo(6.5, 9.5);
            cx.lineTo(12, 15);
            cx.lineTo(17.5, 9.5);
          }
          cx.strokeStyle = strokeColor();
          cx.lineWidth = 1.8;
          cx.lineCap = "round";
          cx.lineJoin = "round";
          cx.stroke();
          cx.restore();
        }}
      />
    </View>
  );
}

/**
 * Subtle typographic micro-chevron (14×14, 1.5px hairline stroke) reserved exclusively for dropdown select menus.
 */
function DropdownChevron(props: {
  open: () => boolean;
  color?: string | (() => string);
}) {
  const resolveColor = (): string => {
    if (props.open()) return GA.accent;
    const raw = typeof props.color === "function" ? props.color() : props.color;
    return raw || GA.textSecondary;
  };

  return (
    <Canvas
      style={{
        width: DROPDOWN_CHEVRON_SIZE,
        height: DROPDOWN_CHEVRON_SIZE,
        flexShrink: 0,
        pointerEvents: "none",
      }}
      draw={(cx, dim) => {
        const w = dim.width || DROPDOWN_CHEVRON_SIZE;
        const h = dim.height || DROPDOWN_CHEVRON_SIZE;
        const open = props.open();
        cx.clearRect(0, 0, w, h);
        cx.save();
        cx.scale(w / 14, h / 14);
        cx.beginPath();
        if (open) {
          cx.moveTo(3.8, 8.6);
          cx.lineTo(7, 5.4);
          cx.lineTo(10.2, 8.6);
        } else {
          cx.moveTo(3.8, 5.4);
          cx.lineTo(7, 8.6);
          cx.lineTo(10.2, 5.4);
        }
        cx.strokeStyle = resolveColor();
        cx.lineWidth = 1.55;
        cx.lineCap = "round";
        cx.lineJoin = "round";
        cx.stroke();
        cx.restore();
      }}
    />
  );
}

export function GoogleCard(props: {
  title?: string;
  subtitle?: string;
  right?: JSX.Element;
  padding?: number;
  testID?: string;
  style?: ViewStyle;
  children?: JSX.Element;
}) {
  const pad = props.padding ?? 20;
  return (
    <View
      testID={props.testID}
      style={[
        {
          backgroundColor: GA.surface,
          borderRadius: GA.radiusCard,
          borderWidth: 1,
          borderColor: GA.border,
          padding: pad,
          gap: 14,
        },
        props.style,
      ]}
    >
      <If when={Boolean(props.title || props.right)}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
          }}
        >
          <View style={{ flex: 1, gap: 3 }}>
            <If when={Boolean(props.title)}>
              <Text
                style={{
                  color: GA.textPrimary,
                  fontSize: 16,
                  fontWeight: "500",
                }}
              >
                {props.title}
              </Text>
            </If>
            <If when={Boolean(props.subtitle)}>
              <Text style={{ color: GA.textSecondary, fontSize: 12 }}>
                {props.subtitle}
              </Text>
            </If>
          </View>
          {props.right}
        </View>
      </If>
      {props.children}
    </View>
  );
}

export type GoogleButtonVariant = "filled" | "tonal" | "outlined" | "danger" | "ghost";

export function GoogleButton(props: {
  label: string;
  onPress: () => void;
  variant?: GoogleButtonVariant;
  disabled?: boolean;
  compact?: boolean;
  testID?: string;
  style?: ViewStyle;
}) {
  const variant = props.variant ?? "outlined";
  const compact = props.compact ?? false;

  const palette = () => {
    switch (variant) {
      case "filled":
        return { bg: GA.accent, fg: GA.accentOn, border: GA.accent };
      case "tonal":
        return { bg: GA.pillActiveBg, fg: GA.pillActiveText, border: GA.pillActiveBg };
      case "danger":
        return { bg: GA.dangerBg, fg: GA.danger, border: "rgba(242,139,130,0.4)" };
      case "ghost":
        return { bg: "transparent", fg: GA.accent, border: "transparent" };
      default:
        return { bg: "transparent", fg: GA.textPrimary, border: GA.borderStrong };
    }
  };

  const c = palette();
  return (
    <Button
      testID={props.testID}
      disabled={props.disabled}
      onPress={props.onPress}
      style={[
        {
          height: compact ? 32 : 40,
          paddingHorizontal: compact ? 12 : 18,
          borderRadius: GA.radiusPill,
          backgroundColor: c.bg,
          borderWidth: 1,
          borderColor: c.border,
          alignItems: "center",
          justifyContent: "center",
          cursor: "pointer",
          transitionProperty: "background-color",
          transitionDuration: 150,
          opacity: props.disabled ? 0.5 : 1,
        },
        props.style,
      ]}
      hoverStyle={{
        backgroundColor:
          variant === "filled"
            ? GA.accentHover
            : variant === "tonal"
              ? "#0a5788"
              : variant === "danger"
                ? "rgba(242, 139, 130, 0.26)"
                : "rgba(227, 227, 227, 0.08)",
      }}
      activeStyle={{
        backgroundColor:
          variant === "filled"
            ? GA.accent
            : variant === "tonal"
              ? "#106399"
              : "rgba(227, 227, 227, 0.14)",
      }}
    >
      <Text
        style={{
          color: c.fg,
          fontSize: compact ? 12 : 13,
          lineHeight: compact ? 15 : 16,
          fontWeight: "500",
        }}
      >
        {props.label}
      </Text>
    </Button>
  );
}

/** Outlined rounded chip matching Google Account Home quick-action chips */
export function GoogleChip(props: {
  label: string;
  active?: boolean;
  testID?: string;
  onPress: () => void;
}) {
  return (
    <Button
      testID={props.testID}
      onPress={props.onPress}
      style={{
        height: 34,
        paddingHorizontal: 14,
        borderRadius: GA.radiusChip,
        backgroundColor: props.active ? GA.pillActiveBg : "transparent",
        borderWidth: 1,
        borderColor: props.active ? GA.pillActiveBg : GA.borderStrong,
        alignItems: "center",
        justifyContent: "center",
        cursor: "pointer",
        transitionProperty: "background-color",
        transitionDuration: 150,
      }}
      hoverStyle={{
        backgroundColor: props.active ? "#0a5788" : "rgba(227, 227, 227, 0.08)",
      }}
      activeStyle={{
        backgroundColor: props.active ? "#106399" : "rgba(227, 227, 227, 0.14)",
      }}
    >
      <Text
        style={{
          color: props.active ? GA.pillActiveText : GA.textPrimary,
          fontSize: 13,
          lineHeight: 16,
          fontWeight: "400",
        }}
      >
        {props.label}
      </Text>
    </Button>
  );
}

export interface GoogleSegmentedTabItem<T extends string = string> {
  id: T;
  label: string;
  testID?: string;
}

/**
 * Shared Pill Segmented Tab Switcher (extracted from ScreeningScreen sub-tab bar).
 * Reused identically across Screening sub-tabs, Reports sub-tabs, Multi-Strategy report switcher, and Markdown/News switcher.
 */
export function GoogleSegmentedTabs<T extends string = string>(props: {
  items: ReadonlyArray<GoogleSegmentedTabItem<T>>;
  activeId: T;
  onSelect: (id: T) => void;
  compact?: boolean;
  trackBackground?: string;
  testID?: string;
  style?: ViewStyle;
}) {
  return (
    <View
      testID={props.testID}
      style={[
        {
          flexDirection: "row",
          alignItems: "center",
          alignSelf: "flex-start",
          gap: props.compact ? 2 : 4,
          padding: props.compact ? 3 : 4,
          borderRadius: GA.radiusPill,
          backgroundColor: props.trackBackground ?? GA.surface,
          borderWidth: 1,
          borderColor: GA.border,
        },
        props.style,
      ]}
    >
      <Each of={props.items} key={(it) => it.id}>
        {(tab) => {
          const isSelected = () => props.activeId === tab().id;
          return (
            <Button
              testID={tab().testID}
              selected={isSelected()}
              onPress={() => {
                if (!isSelected()) {
                  props.onSelect(tab().id);
                }
              }}
              style={{
                height: props.compact ? 28 : 34,
                paddingHorizontal: props.compact ? 14 : 18,
                borderRadius: GA.radiusPill,
                backgroundColor: isSelected() ? GA.pillActiveBg : "transparent",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
                transitionProperty: "background-color",
                transitionDuration: 150,
              }}
              hoverStyle={{
                backgroundColor: isSelected()
                  ? "#0a5788"
                  : "rgba(227, 227, 227, 0.08)",
              }}
            >
              <Text
                style={{
                  color: isSelected() ? GA.pillActiveText : GA.textSecondary,
                  fontSize: props.compact ? 12.5 : 13,
                  lineHeight: 16,
                  fontWeight: isSelected() ? "600" : "500",
                }}
              >
                {tab().label}
              </Text>
            </Button>
          );
        }}
      </Each>
    </View>
  );
}

export interface GoogleMenuOption {
  id: string;
  label: string;
  description?: string;
  checked?: boolean;
  disabled?: boolean;
  dividerBefore?: boolean;
  bold?: boolean;
}

/**
 * Cross-platform dropdown menu built on NSH `<Menu>` + `<MenuItem>`.
 * Unlike `<MenuButton>` (which uses OS-native menus and opens nothing on Web),
 * `<GoogleSelectMenu>` renders a crisp floating popover on Web/desktop and a
 * bottom sheet on compact touch screens.
 */
export function GoogleSelectMenu(props: {
  items: GoogleMenuOption[];
  onSelect: (id: string) => void;
  disabled?: boolean;
  placement?: Placement;
  align?: Align;
  minMenuWidth?: number;
  maxMenuWidth?: number;
  accessibilityLabel?: string;
  testID?: string;
  style?: ViewStyle;
  hoverStyle?: ViewStyle;
  chevronColor?: string | (() => string);
  hideChevron?: boolean;
  children: JSX.Element;
}) {
  const isOpen = signal(false);

  return (
    <Menu
      placement={props.placement ?? "bottom"}
      align={props.align ?? "start"}
      offset={6}
      margin={12}
      onOpenChange={(e) => isOpen.set(e.open)}
      popupStyle={{
        backgroundColor: GA.surfaceElevated,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: GA.borderStrong,
        padding: 6,
        minWidth: props.minMenuWidth ?? 200,
        maxWidth: props.maxMenuWidth ?? 360,
        boxShadow: [{ x: 0, y: 10, blur: 28, color: "#00000080" }],
      }}
      backdropStyle={{
        backgroundColor: "rgba(0, 0, 0, 0.5)",
      }}
      trigger={
        <View
          testID={props.testID}
          accessibilityLabel={props.accessibilityLabel}
          disabled={props.disabled}
          style={[
            {
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              gap: 5,
              cursor: props.disabled ? "not-allowed" : "pointer",
              transitionProperty: "background-color, border-color",
              transitionDuration: 150,
            },
            props.style,
          ]}
          hoverStyle={props.hoverStyle ?? { backgroundColor: GA.surfaceHover }}
          activeStyle={{ backgroundColor: GA.border }}
          expandedStyle={{ borderColor: GA.accent }}
          disabledStyle={{ opacity: 0.45 }}
        >
          {props.children}
          <If when={!props.hideChevron}>
            <DropdownChevron open={() => isOpen()} color={props.chevronColor} />
          </If>
        </View>
      }
    >
      <Each of={props.items} key={(opt) => opt.id}>
        {(opt) => (
          <>
            <If when={Boolean(opt().dividerBefore)}>
              <MenuSeparator
                style={{
                  height: 1,
                  backgroundColor: "rgba(255, 255, 255, 0.14)",
                  marginVertical: 5,
                  marginHorizontal: 8,
                }}
              />
            </If>
            <MenuItem
              testID={props.testID ? `${props.testID}-item-${opt().id}` : undefined}
              role="menuitemradio"
              checked={Boolean(opt().checked)}
              disabled={Boolean(opt().disabled)}
              onSelect={() => props.onSelect(opt().id)}
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
                paddingHorizontal: 12,
                paddingVertical: 10,
                borderRadius: 10,
                cursor: opt().disabled ? "not-allowed" : "pointer",
              }}
              hoverStyle={{ backgroundColor: GA.surfaceHover }}
              focusStyle={{ backgroundColor: GA.surfaceHover }}
              activeStyle={{ backgroundColor: GA.border }}
              checkedStyle={{ backgroundColor: GA.pillActiveBg }}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <Text
                  style={{
                    color: opt().checked ? GA.pillActiveText : GA.textPrimary,
                    fontSize: 13,
                    fontWeight: opt().bold ? "700" : opt().checked ? "600" : "400",
                  }}
                >
                  {opt().label}
                </Text>
                <If when={Boolean(opt().description)}>
                  <Text
                    style={{
                      color: opt().checked ? GA.accent : GA.textSecondary,
                      fontSize: 11,
                    }}
                  >
                    {opt().description || ""}
                  </Text>
                </If>
              </View>
              <If when={Boolean(opt().checked)}>
                <Text style={{ color: GA.accent, fontSize: 13, fontWeight: "700" }}>
                  ✓
                </Text>
              </If>
            </MenuItem>
          </>
        )}
      </Each>
    </Menu>
  );
}

export function StatusPill(props: {
  label: string;
  tone?: "neutral" | "accent" | "gain" | "loss" | "warning";
  style?: ViewStyle;
}) {
  const tone = props.tone ?? "neutral";
  const styles =
    tone === "accent"
      ? { bg: GA.pillActiveBg, fg: GA.pillActiveText }
      : tone === "gain"
        ? { bg: GA.gainBg, fg: GA.gain }
        : tone === "loss"
          ? { bg: GA.lossBg, fg: GA.loss }
          : tone === "warning"
            ? { bg: GA.warningBg, fg: GA.warning }
            : { bg: GA.surfaceElevated, fg: GA.textSecondary };

  return (
    <View
      style={[
        {
          height: 24,
          paddingHorizontal: 10,
          borderRadius: GA.radiusPill,
          backgroundColor: styles.bg,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
        },
        props.style,
      ]}
    >
      <Text
        style={{
          color: styles.fg,
          fontSize: 11,
          lineHeight: 14,
          fontWeight: "500",
        }}
      >
        {props.label}
      </Text>
    </View>
  );
}

export function Banner(props: {
  tone: "info" | "success" | "warning" | "error";
  text: string;
  onDismiss?: () => void;
}) {
  const palette =
    props.tone === "success"
      ? { bg: GA.lossBg, fg: GA.loss, border: "rgba(129,201,149,0.35)" }
      : props.tone === "warning"
        ? { bg: GA.warningBg, fg: GA.warning, border: "rgba(253,214,99,0.35)" }
        : props.tone === "error"
          ? { bg: GA.dangerBg, fg: GA.danger, border: "rgba(242,139,130,0.4)" }
          : { bg: GA.infoBg, fg: GA.info, border: "rgba(127,207,255,0.35)" };

  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        paddingHorizontal: 16,
        paddingVertical: 11,
        borderRadius: 14,
        backgroundColor: palette.bg,
        borderWidth: 1,
        borderColor: palette.border,
      }}
    >
      <Text style={{ color: palette.fg, fontSize: 13, flex: 1 }}>
        {props.text}
      </Text>
      <If when={Boolean(props.onDismiss)}>
        <Button onPress={() => props.onDismiss?.()} style={{ paddingHorizontal: 6, paddingVertical: 2 }}>
          <Text style={{ color: palette.fg, fontSize: 12 }}>关闭</Text>
        </Button>
      </If>
    </View>
  );
}

export function CloseIconButton(props: {
  onPress: () => void;
  disabled?: boolean;
  size?: number;
  iconSize?: number;
  color?: string;
  testID?: string;
  accessibilityLabel?: string;
}) {
  const hovered = signal(false);
  const btnSize = props.size ?? 30;
  const glyphSize = props.iconSize ?? Math.round(btnSize * 0.46);

  return (
    <Button
      testID={props.testID}
      accessibilityLabel={props.accessibilityLabel ?? "关闭"}
      disabled={props.disabled}
      onPress={props.onPress}
      onMouseEnter={() => hovered.set(true)}
      onMouseLeave={() => hovered.set(false)}
      style={{
        width: btnSize,
        height: btnSize,
        borderRadius: btnSize / 2,
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
        cursor: props.disabled ? "not-allowed" : "pointer",
        opacity: props.disabled ? 0.45 : 1,
      }}
      hoverStyle={{ backgroundColor: "rgba(227, 227, 227, 0.1)" }}
      activeStyle={{ backgroundColor: "rgba(227, 227, 227, 0.18)" }}
    >
      <Canvas
        style={{ width: glyphSize, height: glyphSize }}
        draw={(cx, sz) => {
          const w = sz.width;
          const h = sz.height;
          if (w <= 0 || h <= 0) return;
          cx.clearRect(0, 0, w, h);
          const pad = Math.max(2, w * 0.18);
          cx.save();
          cx.strokeStyle = hovered() ? GA.textPrimary : (props.color ?? GA.textSecondary);
          cx.lineWidth = 1.65;
          cx.lineCap = "round";
          cx.beginPath();
          cx.moveTo(pad, pad);
          cx.lineTo(w - pad, h - pad);
          cx.moveTo(w - pad, pad);
          cx.lineTo(pad, h - pad);
          cx.stroke();
          cx.restore();
        }}
      />
    </Button>
  );
}

export const activeToastDialogDepth = signal<number>(0);

export interface FloatingToastAction {
  label: string;
  onPress: () => void | Promise<void>;
}

export function FloatingToast(props: {
  tone: "info" | "success" | "warning" | "error";
  text: string;
  action?: FloatingToastAction;
  onDismiss?: () => void;
}) {
  const palette =
    props.tone === "success"
      ? { dot: GA.loss, border: "rgba(129, 201, 149, 0.42)", bg: "rgba(26, 36, 30, 0.96)" }
      : props.tone === "warning"
        ? { dot: GA.warning, border: "rgba(253, 214, 99, 0.42)", bg: "rgba(38, 34, 24, 0.96)" }
        : props.tone === "error"
          ? { dot: GA.danger, border: "rgba(242, 139, 130, 0.48)", bg: "rgba(42, 26, 26, 0.96)" }
          : { dot: GA.info, border: "rgba(168, 199, 250, 0.42)", bg: "rgba(26, 31, 40, 0.96)" };

  return (
    <Overlay
      style={{
        top: 16,
        left: 16,
        right: 16,
        alignItems: "center",
        pointerEvents: "none",
      }}
    >
      <View
        testID="global-floating-toast"
        style={{
          pointerEvents: "auto",
          maxWidth: 600,
          flexDirection: "row",
          alignItems: "center",
          gap: 10,
          paddingLeft: 14,
          paddingRight: props.onDismiss ? 8 : 14,
          paddingVertical: 10,
          borderRadius: 14,
          backgroundColor: palette.bg,
          borderWidth: 1,
          borderColor: palette.border,
          boxShadow: [{ x: 0, y: 10, blur: 28, color: "#00000099" }],
        }}
      >
        <View
          style={{
            width: 8,
            height: 8,
            borderRadius: 4,
            backgroundColor: palette.dot,
            flexShrink: 0,
          }}
        />
        <Text
          style={{
            color: GA.textPrimary,
            fontSize: 13,
            fontWeight: "500",
            flexShrink: 1,
          }}
        >
          {props.text}
        </Text>
        <If when={Boolean(props.action)}>
          <Button
            testID="global-floating-toast-action"
            onPress={() => {
              const handler = props.action?.onPress;
              props.onDismiss?.();
              if (handler) {
                void handler();
              }
            }}
            style={{
              height: 26,
              paddingHorizontal: 10,
              borderRadius: 8,
              backgroundColor: "rgba(168, 199, 250, 0.16)",
              borderWidth: 1,
              borderColor: "rgba(168, 199, 250, 0.42)",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
              cursor: "pointer",
            }}
            hoverStyle={{ backgroundColor: "rgba(168, 199, 250, 0.28)" }}
          >
            <Text style={{ color: GA.accent, fontSize: 12, fontWeight: "600" }}>
              {props.action!.label}
            </Text>
          </Button>
        </If>
        <If when={Boolean(props.onDismiss)}>
          <CloseIconButton
            size={24}
            iconSize={11}
            accessibilityLabel="关闭提示"
            onPress={() => props.onDismiss?.()}
          />
        </If>
      </View>
    </Overlay>
  );
}

export function ModalToastHost(props: {
  notice: {
    tone: "info" | "success" | "warning" | "error";
    text: string;
    action?: FloatingToastAction;
  } | null;
  onDismiss: () => void;
}) {
  activeToastDialogDepth.update((n) => n + 1);
  cleanup(() => {
    activeToastDialogDepth.update((n) => Math.max(0, n - 1));
  });
  return (
    <If when={props.notice !== null}>
      <FloatingToast
        tone={props.notice!.tone}
        text={props.notice!.text}
        action={props.notice!.action}
        onDismiss={props.onDismiss}
      />
    </If>
  );
}

export function EditIconButton(props: {
  onPress: () => void;
  testID?: string;
  accessibilityLabel?: string;
}) {
  const hovered = signal(false);
  return (
    <Button
      testID={props.testID}
      accessibilityLabel={props.accessibilityLabel ?? "编辑"}
      onPress={props.onPress}
      onMouseEnter={() => hovered.set(true)}
      onMouseLeave={() => hovered.set(false)}
      style={{
        width: 20,
        height: 20,
        borderRadius: 10,
        alignItems: "center",
        justifyContent: "center",
        cursor: "pointer",
      }}
      hoverStyle={{ backgroundColor: "rgba(168, 199, 250, 0.14)" }}
      activeStyle={{ backgroundColor: "rgba(168, 199, 250, 0.22)" }}
    >
      <Canvas
        style={{ width: 13, height: 13 }}
        draw={(cx, size) => {
          const w = size.width;
          const h = size.height;
          if (w <= 0 || h <= 0) return;
          cx.clearRect(0, 0, w, h);
          const stroke = hovered() ? GA.accent : GA.textSecondary;
          const s = Math.min(w, h) / 14;

          cx.save();
          cx.strokeStyle = stroke;
          cx.lineWidth = 1.45;
          cx.lineCap = "round";
          cx.lineJoin = "round";

          // Material 3 angled pencil body + nib
          cx.beginPath();
          cx.moveTo(9.4 * s, 2.2 * s);
          cx.lineTo(11.8 * s, 4.6 * s);
          cx.lineTo(5.1 * s, 11.3 * s);
          cx.lineTo(2.3 * s, 11.8 * s);
          cx.lineTo(2.8 * s, 9.0 * s);
          cx.closePath();
          cx.stroke();

          // Ferrule seam near eraser end
          cx.beginPath();
          cx.moveTo(8.1 * s, 3.5 * s);
          cx.lineTo(10.5 * s, 5.9 * s);
          cx.stroke();
          cx.restore();
        }}
      />
    </Button>
  );
}

export function InfoTooltipIcon(props: {
  title?: string;
  text: string;
  testID?: string;
  accessibilityLabel?: string;
}) {
  const active = signal(false);

  return (
    <HoverCard
      openDelay={80}
      closeDelay={140}
      placement="bottom"
      align="start"
      offset={8}
      margin={12}
      onOpenChange={(e) => active.set(e.open)}
      popupStyle={{
        backgroundColor: GA.surfaceElevated,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: GA.borderStrong,
        padding: 12,
        maxWidth: 300,
        gap: 5,
        boxShadow: [{ x: 0, y: 8, blur: 24, color: "#00000088" }],
      }}
      trigger={
        <View
          testID={props.testID}
          accessibilityLabel={
            props.accessibilityLabel ??
            (props.title ? `${props.title}说明` : "指标说明")
          }
          onMouseEnter={() => active.set(true)}
          onMouseLeave={() => active.set(false)}
          style={{
            width: 18,
            height: 18,
            alignItems: "center",
            justifyContent: "center",
            cursor: "pointer",
            flexShrink: 0,
          }}
        >
          <Canvas
            style={{ width: 14, height: 14, pointerEvents: "none" }}
            draw={(cx, dim) => {
              const w = dim.width || 14;
              const h = dim.height || 14;
              const s = Math.min(w, h) / 14;
              const color = active() ? GA.textPrimary : GA.textMuted;
              cx.clearRect(0, 0, w, h);
              cx.save();
              // Outer circle
              cx.beginPath();
              cx.arc(7 * s, 7 * s, 5.4 * s, 0, Math.PI * 2);
              cx.strokeStyle = color;
              cx.lineWidth = 1.3 * s;
              cx.stroke();
              // Top dot of 'i'
              cx.beginPath();
              cx.arc(7 * s, 4.4 * s, 0.85 * s, 0, Math.PI * 2);
              cx.fillStyle = color;
              cx.fill();
              // Vertical stem of 'i'
              cx.beginPath();
              cx.moveTo(7 * s, 6.4 * s);
              cx.lineTo(7 * s, 10.0 * s);
              cx.strokeStyle = color;
              cx.lineWidth = 1.35 * s;
              cx.lineCap = "round";
              cx.stroke();
              cx.restore();
            }}
          />
        </View>
      }
    >
      <>
        <If when={Boolean(props.title)}>
          <Text
            style={{
              color: GA.textPrimary,
              fontSize: 12,
              lineHeight: 16,
              fontWeight: "600",
            }}
          >
            {props.title}
          </Text>
        </If>
        <Text
          style={{
            color: GA.textSecondary,
            fontSize: 12,
            lineHeight: 18,
          }}
        >
          {props.text}
        </Text>
      </>
    </HoverCard>
  );
}

export function MetricTile(props: {
  label: string;
  labelAction?: JSX.Element;
  helpTitle?: string;
  helpText?: string;
  helpTestID?: string;
  value: string;
  sub?: string;
  valueColor?: string;
  right?: JSX.Element;
  testID?: string;
  valueTestID?: string;
  style?: ViewStyle;
  customBody?: JSX.Element;
}) {
  return (
    <View
      testID={props.testID}
      style={[
        {
          flex: 1,
          minWidth: 168,
          backgroundColor: GA.surface,
          borderRadius: 20,
          borderWidth: 1,
          borderColor: GA.border,
          padding: 16,
          gap: 8,
        },
        props.style,
      ]}
    >
      <View
        style={{
          height: 20,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          <Text
            style={{
              color: GA.textSecondary,
              fontSize: 12,
              lineHeight: 16,
              numberOfLines: 1,
            }}
          >
            {props.label}
          </Text>
          <If when={Boolean(props.helpText)}>
            <InfoTooltipIcon
              title={props.helpTitle ?? props.label}
              text={props.helpText || ""}
              testID={props.helpTestID}
            />
          </If>
          {props.labelAction}
        </View>
        {props.right}
      </View>

      <If
        when={props.customBody !== undefined}
        else={
          <>
            <View testID={props.valueTestID} style={{ height: 28, justifyContent: "center" }}>
              <Text
                style={{
                  color: props.valueColor ?? GA.textPrimary,
                  fontSize: 21,
                  lineHeight: 26,
                  fontWeight: "600",
                  fontVariant: "tabular-nums",
                  numberOfLines: 1,
                }}
              >
                {props.value}
              </Text>
            </View>
            <View style={{ height: 16, justifyContent: "center" }}>
              <Text
                style={{
                  color: GA.textMuted,
                  fontSize: 11,
                  lineHeight: 16,
                  numberOfLines: 1,
                }}
              >
                {props.sub ?? ""}
              </Text>
            </View>
          </>
        }
      >
        {props.customBody}
      </If>
    </View>
  );
}

export interface AssetDistributionSegment {
  key: string;
  label: string;
  legendLabel: string;
  value: number;
  weightPct: number;
  marketSharePct: number;
  count: number;
  color: string;
}

export interface AssetDistributionMarketRow {
  market: string;
  label: string;
  value: number;
  weightPct: number;
  count: number;
  isStacked: boolean;
  segments: AssetDistributionSegment[];
}

const DONUT_SIZE = 144;
const DONUT_RING_WIDTH = 17;

function collectLegendSegments(rows: AssetDistributionMarketRow[]): AssetDistributionSegment[] {
  const result: AssetDistributionSegment[] = [];
  for (const row of rows) {
    for (const seg of row.segments) {
      result.push(seg);
    }
  }
  return result;
}

export function AssetDistributionChart(props: {
  rows: AssetDistributionMarketRow[];
  currency?: string;
  wide?: boolean;
  emptyText?: string;
}) {
  const legendItems = () => collectLegendSegments(props.rows);
  const hasCashRow = () => props.rows.some((r) => r.market === "cash");
  const stockPositionPct = () =>
    props.rows
      .filter((r) => r.market !== "cash")
      .reduce((sum, r) => sum + Math.max(0, r.weightPct), 0);

  return (
    <View
      style={{
        flex: 1,
        minWidth: 260,
        backgroundColor: GA.canvas,
        borderRadius: GA.radiusInner,
        borderWidth: 1,
        borderColor: GA.border,
        padding: 16,
        gap: 14,
        justifyContent: "space-between",
      }}
    >
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <Text style={{ color: GA.textPrimary, fontSize: 13, fontWeight: "500" }}>
          市场与板块分布
        </Text>
        <Text style={{ color: GA.textMuted, fontSize: 11 }}>
          {hasCashRow() ? "占总资产比例" : "占总市值比例"}
        </Text>
      </View>

      <If
        when={props.rows.length > 0}
        else={
          <View style={{ flex: 1, justifyContent: "center", paddingVertical: 24 }}>
            <Text style={{ color: GA.textMuted, fontSize: 12 }}>
              {props.emptyText ?? "暂无资产分布数据"}
            </Text>
          </View>
        }
      >
        <>
          {/* Donut Ring + Proportional Segmented Allocation Bars (No Money Amounts) */}
          <View
            style={{
              flexDirection: props.wide === false ? "column" : "row",
              alignItems: "center",
              gap: 18,
              paddingVertical: 4,
            }}
          >
            {/* Vector Multi-Segment Donut Ring */}
            <View
              style={{
                width: DONUT_SIZE,
                height: DONUT_SIZE,
                position: "relative",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
              }}
            >
              <Canvas
                style={{ width: DONUT_SIZE, height: DONUT_SIZE }}
                draw={(cx, size) => {
                  const w = size.width;
                  const h = size.height;
                  if (w <= 0 || h <= 0) return;
                  cx.clearRect(0, 0, w, h);

                  const cx0 = w / 2;
                  const cy0 = h / 2;
                  const radius = Math.max(24, Math.min(w, h) / 2 - DONUT_RING_WIDTH / 2 - 3);
                  const segs = collectLegendSegments(props.rows);

                  // Subtle dark ring track
                  cx.save();
                  cx.beginPath();
                  cx.arc(cx0, cy0, radius, 0, Math.PI * 2);
                  cx.strokeStyle = "rgba(227, 227, 227, 0.06)";
                  cx.lineWidth = DONUT_RING_WIDTH;
                  cx.stroke();
                  cx.restore();

                  // Subtle inner depth hairline
                  cx.save();
                  cx.beginPath();
                  cx.arc(
                    cx0,
                    cy0,
                    Math.max(10, radius - DONUT_RING_WIDTH / 2 - 4),
                    0,
                    Math.PI * 2,
                  );
                  cx.strokeStyle = "rgba(227, 227, 227, 0.06)";
                  cx.lineWidth = 1;
                  cx.stroke();
                  cx.restore();

                  if (segs.length === 0) return;

                  if (segs.length === 1) {
                    cx.save();
                    cx.beginPath();
                    cx.arc(cx0, cy0, radius, 0, Math.PI * 2);
                    cx.strokeStyle = segs[0].color;
                    cx.lineWidth = DONUT_RING_WIDTH;
                    cx.stroke();
                    cx.restore();
                    return;
                  }

                  const gapEach = Math.min(0.042, (Math.PI * 0.35) / segs.length);
                  const availableSweep = Math.PI * 2 - gapEach * segs.length;
                  const minSweep = Math.min(0.048, (availableSweep * 0.4) / segs.length);
                  const totalW =
                    segs.reduce((sum, s) => sum + Math.max(0, s.weightPct), 0) || 1;
                  const extraSweep = Math.max(0, availableSweep - minSweep * segs.length);

                  let cursor = -Math.PI / 2;
                  for (const seg of segs) {
                    const sweep =
                      minSweep + extraSweep * (Math.max(0, seg.weightPct) / totalW);
                    cx.save();
                    cx.beginPath();
                    cx.arc(cx0, cy0, radius, cursor, cursor + sweep);
                    cx.strokeStyle = seg.color;
                    cx.lineWidth = DONUT_RING_WIDTH;
                    cx.lineCap = "butt";
                    cx.stroke();
                    cx.restore();
                    cursor += sweep + gapEach;
                  }
                }}
              />

              {/* Donut Center Callout */}
              <View
                style={{
                  position: "absolute",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 2,
                  pointerEvents: "none",
                }}
              >
                <Text style={{ color: GA.textMuted, fontSize: 10 }}>
                  {hasCashRow() ? "股票仓位" : props.rows[0]?.label || "占比"}
                </Text>
                <Text style={{ color: GA.textPrimary, fontSize: 15, fontWeight: "600" }}>
                  {formatPct(
                    hasCashRow() ? stockPositionPct() : (props.rows[0]?.weightPct ?? 0),
                  )}
                </Text>
              </View>
            </View>

            {/* Right-Side Clean Proportional Segmented Bars */}
            <View
              style={{
                flex: 1,
                width: props.wide === false ? "100%" : undefined,
                gap: 11,
                justifyContent: "center",
              }}
            >
              <Each of={props.rows} key={(row) => row.market}>
                {(row) => (
                  <View style={{ gap: 5 }}>
                    <View
                      style={{
                        flexDirection: "row",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 8,
                      }}
                    >
                      <Text style={{ color: GA.textPrimary, fontSize: 12, fontWeight: "500" }}>
                        {row().label}
                      </Text>
                      <Text style={{ color: GA.textPrimary, fontSize: 12, fontWeight: "600" }}>
                        {formatPct(row().weightPct)}
                      </Text>
                    </View>

                    <View
                      style={{
                        height: 8,
                        borderRadius: 999,
                        backgroundColor: GA.surfaceElevated,
                        overflow: "hidden",
                        flexDirection: "row",
                      }}
                    >
                      <View
                        style={{
                          width: `${Math.max(4, Math.min(100, row().weightPct))}%`,
                          height: 8,
                          borderRadius: 999,
                          overflow: "hidden",
                          flexDirection: "row",
                          gap: 1.5,
                        }}
                      >
                        <Each of={row().segments} key={(seg) => seg.key}>
                          {(seg) => (
                            <View
                              style={{
                                flex: Math.max(1, seg().marketSharePct),
                                height: 8,
                                backgroundColor: seg().color,
                              }}
                            />
                          )}
                        </Each>
                      </View>
                    </View>
                  </View>
                )}
              </Each>
            </View>
          </View>

          {/* Minimalist Pure Color Legend (No Counts, No Percentages, No Money) */}
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              gap: 14,
              paddingTop: 10,
              borderTopWidth: 1,
              borderColor: GA.divider,
            }}
          >
            <Each of={legendItems()} key={(seg) => seg.key}>
              {(seg) => (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <View
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: 4,
                      backgroundColor: seg().color,
                    }}
                  />
                  <Text style={{ color: GA.textSecondary, fontSize: 11 }}>
                    {seg().legendLabel}
                  </Text>
                </View>
              )}
            </Each>
          </View>
        </>
      </If>
    </View>
  );
}

export interface PortfolioPnlChartPoint {
  date: string;
  shortDate: string;
  marketValue: number;
  pnl: number;
  pnlPct: number;
}

const LINE_CANVAS_HEIGHT = 150;
const LINE_PAD_Y = 10;
const LINE_PAD_X = 16;
const X_TICK_BOX_WIDTH = LINE_PAD_X * 2;
const HOVER_TOOLTIP_WIDTH = 158;

function computePnlDomain(
  points: PortfolioPnlChartPoint[],
  principal: number,
): { yMin: number; yMax: number } {
  if (points.length === 0) {
    const span = Math.max(10000, principal * 0.1);
    return { yMin: -span, yMax: span };
  }
  let dataMin = 0;
  let dataMax = 0;
  for (const pt of points) {
    if (pt.pnl < dataMin) dataMin = pt.pnl;
    if (pt.pnl > dataMax) dataMax = pt.pnl;
  }
  const rawSpan = Math.max(Math.abs(dataMax - dataMin), principal * 0.04, 5000);
  const pad = rawSpan * 0.14;
  const yMax = dataMax <= 0 ? pad * 0.65 : dataMax + pad;
  const yMin = dataMin >= 0 ? -pad * 0.65 : dataMin - pad;
  return { yMin, yMax };
}

export function PortfolioPnlLineChart(props: {
  points: PortfolioPnlChartPoint[];
  principal: number;
  currency?: string;
  loading?: boolean;
  lockedSnapshotCount?: number;
  onChangePrincipal?: (nextPrincipal: number) => void;
}) {
  const editingPrincipal = signal(false);
  const draftPrincipal = signal("");
  const hoverIdx = signal<number | null>(null);
  const plotWidth = signal<number>(0);

  const latestPoint = () =>
    props.points.length > 0 ? props.points[props.points.length - 1] : null;

  const domain = () => computePnlDomain(props.points, props.principal);

  const pnlToneColor = (val: number | null | undefined) => {
    if (val == null || !Number.isFinite(val) || val === 0) return GA.textPrimary;
    return val > 0 ? GA.gain : GA.loss;
  };

  const openEditPrincipal = () => {
    draftPrincipal.set(String(Math.round(props.principal)));
    editingPrincipal.set(true);
  };

  const commitPrincipal = () => {
    const parsed = parsePrincipalInput(draftPrincipal());
    if (parsed !== null && props.onChangePrincipal) {
      props.onChangePrincipal(parsed);
    }
    editingPrincipal.set(false);
  };

  const updateHoverByX = (localX: number) => {
    const pts = props.points;
    if (pts.length === 0) {
      hoverIdx.set(null);
      return;
    }
    if (pts.length === 1) {
      hoverIdx.set(0);
      return;
    }
    const w = plotWidth() > 0 ? plotWidth() : 280;
    const ratio = (localX - LINE_PAD_X) / Math.max(1, w - LINE_PAD_X * 2);
    const idx = Math.max(0, Math.min(pts.length - 1, Math.round(ratio * (pts.length - 1))));
    hoverIdx.set(idx);
  };

  const hoveredPoint = () => {
    const idx = hoverIdx();
    if (idx === null || idx < 0 || idx >= props.points.length) return null;
    return props.points[idx];
  };

  const hoverTooltipPosition = () => {
    const idx = hoverIdx();
    const pts = props.points;
    if (idx === null || idx < 0 || idx >= pts.length) {
      return { left: 8, placeBottom: false };
    }
    const w = plotWidth() > 0 ? plotWidth() : 280;
    const nodeX =
      pts.length <= 1
        ? w / 2
        : LINE_PAD_X + (idx / (pts.length - 1)) * Math.max(1, w - LINE_PAD_X * 2);
    const { yMin, yMax } = domain();
    const span = Math.max(1, yMax - yMin);
    const innerH = Math.max(10, LINE_CANVAS_HEIGHT - LINE_PAD_Y * 2);
    const nodeY = LINE_PAD_Y + ((yMax - pts[idx].pnl) / span) * innerH;
    const maxLeft = Math.max(6, w - HOVER_TOOLTIP_WIDTH - 6);
    const left = Math.max(6, Math.min(maxLeft, Math.round(nodeX - HOVER_TOOLTIP_WIDTH / 2)));
    return {
      left,
      placeBottom: nodeY < 68,
    };
  };

  // Show every node's date when <= 7 points so no vertex lacks an X-axis date; sample up to 6 evenly when denser
  const xLabels = () => {
    const pts = props.points;
    const n = pts.length;
    if (n === 0) return [];
    if (n <= 7) return pts.map((p) => p.shortDate);
    const maxTicks = 6;
    const labels: string[] = [];
    for (let j = 0; j < maxTicks; j += 1) {
      const idx = Math.round((j / (maxTicks - 1)) * (n - 1));
      labels.push(pts[idx].shortDate);
    }
    return labels;
  };

  return (
    <View
      style={{
        flex: 1,
        minWidth: 260,
        backgroundColor: GA.canvas,
        borderRadius: GA.radiusInner,
        borderWidth: 1,
        borderColor: GA.border,
        padding: 16,
        gap: 10,
        justifyContent: "space-between",
      }}
    >
      {/* Header + Baseline Editor */}
      <View
        style={{
          flexDirection: "row",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 8,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
          <Text style={{ color: GA.textPrimary, fontSize: 13, fontWeight: "500" }}>
            盈亏折线图
          </Text>
          <If when={Boolean(latestPoint())}>
            <Text
              style={{
                color: pnlToneColor(latestPoint()?.pnl),
                fontSize: 12,
                fontWeight: "600",
              }}
            >
              较本金 {formatCompactWan(latestPoint()?.pnl, true)} ({formatSignedPct(latestPoint()?.pnlPct)})
            </Text>
          </If>
        </View>

        <Popover
          open={editingPrincipal()}
          placement="bottom"
          align="end"
          offset={8}
          margin={12}
          closeOnEscape
          closeOnPressOutside
          onOpenChange={(e) => {
            if (e.open) {
              openEditPrincipal();
            } else {
              editingPrincipal.set(false);
            }
          }}
          popupStyle={{
            backgroundColor: GA.surfaceElevated,
            borderRadius: 14,
            borderWidth: 1,
            borderColor: GA.borderStrong,
            padding: 12,
            width: 236,
            boxShadow: [{ x: 0, y: 10, blur: 28, color: "#00000088" }],
          }}
          trigger={
            <View
              testID="edit-principal-btn"
              style={{
                height: 26,
                paddingHorizontal: 10,
                borderRadius: GA.radiusPill,
                backgroundColor: GA.surfaceElevated,
                borderWidth: 1,
                borderColor: editingPrincipal() ? GA.accent : GA.border,
                flexDirection: "row",
                alignItems: "center",
                gap: 4,
                cursor: "pointer",
              }}
              hoverStyle={{ backgroundColor: GA.surfaceHover }}
            >
              <Text style={{ color: GA.textSecondary, fontSize: 11, fontWeight: "500" }}>
                调整本金
              </Text>
            </View>
          }
        >
          <View style={{ gap: 10 }}>
            <Text style={{ color: GA.textSecondary, fontSize: 12, fontWeight: "500" }}>
              修改本金基线
            </Text>
            <Input
              testID="principal-input"
              value={draftPrincipal()}
              onChange={(e) => draftPrincipal.set(e.value)}
              placeholder="如 80w 或 800000"
              keyboardType="decimal-pad"
              style={{
                width: "100%",
                height: 34,
                paddingHorizontal: 10,
                borderRadius: 10,
                backgroundColor: GA.canvas,
                borderWidth: 1,
                borderColor: GA.borderStrong,
                color: GA.textPrimary,
                placeholderColor: GA.textMuted,
                fontSize: 13,
              }}
            />
            <View style={{ flexDirection: "row", justifyContent: "flex-end", alignItems: "center", gap: 6 }}>
              <GoogleButton
                label="取消"
                variant="ghost"
                compact
                onPress={() => editingPrincipal.set(false)}
              />
              <GoogleButton
                label="确定"
                variant="filled"
                compact
                onPress={commitPrincipal}
              />
            </View>
          </View>
        </Popover>
      </View>

      <If
        when={props.points.length > 0}
        else={
          <View style={{ flex: 1, justifyContent: "center", paddingVertical: 24 }}>
            <Text style={{ color: GA.textMuted, fontSize: 12 }}>
              暂无持仓盈亏曲线（录入持仓后自动生成）
            </Text>
          </View>
        }
      >
        <>
          <View style={{ gap: 6 }}>
            {/* Y-axis + Interactive Vector Line Canvas */}
            <View style={{ flexDirection: "row", alignItems: "stretch", height: LINE_CANVAS_HEIGHT }}>
              <View
                style={{
                  width: 52,
                  height: LINE_CANVAS_HEIGHT,
                  paddingVertical: LINE_PAD_Y - 4,
                  justifyContent: "space-between",
                  alignItems: "flex-end",
                  paddingRight: 8,
                }}
              >
                <Text style={{ color: GA.textMuted, fontSize: 10 }}>
                  {formatCompactWan(domain().yMax, true)}
                </Text>
                <Text style={{ color: GA.textMuted, fontSize: 10 }}>
                  {formatCompactWan((domain().yMax + domain().yMin) / 2, true)}
                </Text>
                <Text style={{ color: GA.textMuted, fontSize: 10 }}>
                  {formatCompactWan(domain().yMin, true)}
                </Text>
              </View>

              <View
                testID="pnl-chart-plot"
                onLayout={(e) => {
                  if (e.bounds.size.width > 0) {
                    plotWidth.set(e.bounds.size.width);
                  }
                }}
                onMouseEnter={(e) => updateHoverByX(e.position.x)}
                onMouseMove={(e) => updateHoverByX(e.position.x)}
                onMouseLeave={() => hoverIdx.set(null)}
                onPress={(e) => updateHoverByX(e.position.x)}
                style={{
                  flex: 1,
                  height: LINE_CANVAS_HEIGHT,
                  position: "relative",
                  borderBottomWidth: 1,
                  borderColor: GA.borderStrong,
                  cursor: "crosshair",
                }}
              >
                <Canvas
                  style={{
                    width: "100%",
                    height: LINE_CANVAS_HEIGHT,
                  }}
                  draw={(cx, size) => {
                    const w = size.width;
                    const h = size.height;
                    if (w <= 0 || h <= 0) return;
                    cx.clearRect(0, 0, w, h);

                    const pts = props.points;
                    const baseVal = props.principal;
                    const activeHover = hoverIdx();
                    const { yMin, yMax } = computePnlDomain(pts, baseVal);
                    const span = Math.max(1, yMax - yMin);
                    const innerH = Math.max(10, h - LINE_PAD_Y * 2);
                    const toY = (val: number) => LINE_PAD_Y + ((yMax - val) / span) * innerH;
                    const toX = (idx: number) => {
                      if (pts.length <= 1) return w / 2;
                      return LINE_PAD_X + (idx / (pts.length - 1)) * Math.max(1, w - LINE_PAD_X * 2);
                    };

                    // Subtle horizontal grid lines
                    cx.save();
                    cx.strokeStyle = "rgba(227, 227, 227, 0.06)";
                    cx.lineWidth = 1;
                    for (const gv of [yMax, (yMax + yMin) / 2, yMin]) {
                      const gy = toY(gv);
                      cx.beginPath();
                      cx.moveTo(0, gy);
                      cx.lineTo(w, gy);
                      cx.stroke();
                    }
                    cx.restore();

                    // Principal baseline dashed line (no duplicate text annotation under line)
                    const baseY = toY(0);
                    cx.save();
                    cx.beginPath();
                    cx.setLineDash([5, 4]);
                    cx.strokeStyle = "rgba(253, 214, 99, 0.8)";
                    cx.lineWidth = 1.5;
                    cx.moveTo(0, baseY);
                    cx.lineTo(w, baseY);
                    cx.stroke();
                    cx.restore();

                    if (pts.length === 0) return;

                    const coords = pts.map((p, i) => ({ x: toX(i), y: toY(p.pnl), pnl: p.pnl }));

                    if (coords.length >= 2) {
                      const linePath = new Path2D();
                      const areaPath = new Path2D();
                      linePath.moveTo(coords[0].x, coords[0].y);
                      areaPath.moveTo(coords[0].x, baseY);
                      areaPath.lineTo(coords[0].x, coords[0].y);
                      for (let i = 1; i < coords.length; i += 1) {
                        linePath.lineTo(coords[i].x, coords[i].y);
                        areaPath.lineTo(coords[i].x, coords[i].y);
                      }
                      areaPath.lineTo(coords[coords.length - 1].x, baseY);
                      areaPath.closePath();

                      // Profit zone (above baseline -> red)
                      if (baseY > 0) {
                        cx.save();
                        cx.beginPath();
                        cx.rect(0, 0, w, baseY);
                        cx.clip();
                        const gainGrad = cx.createLinearGradient(0, 0, 0, baseY);
                        gainGrad.addColorStop(0, "rgba(242, 139, 130, 0.28)");
                        gainGrad.addColorStop(1, "rgba(242, 139, 130, 0.02)");
                        cx.fillStyle = gainGrad;
                        cx.fill(areaPath);
                        cx.strokeStyle = GA.gain;
                        cx.lineWidth = 2.2;
                        cx.lineJoin = "round";
                        cx.lineCap = "round";
                        cx.stroke(linePath);
                        cx.restore();
                      }

                      // Drawdown/loss zone (below baseline -> green)
                      if (baseY < h) {
                        cx.save();
                        cx.beginPath();
                        cx.rect(0, baseY, w, h - baseY);
                        cx.clip();
                        const lossGrad = cx.createLinearGradient(0, baseY, 0, h);
                        lossGrad.addColorStop(0, "rgba(129, 201, 149, 0.02)");
                        lossGrad.addColorStop(1, "rgba(129, 201, 149, 0.26)");
                        cx.fillStyle = lossGrad;
                        cx.fill(areaPath);
                        cx.strokeStyle = GA.loss;
                        cx.lineWidth = 2.2;
                        cx.lineJoin = "round";
                        cx.lineCap = "round";
                        cx.stroke(linePath);
                        cx.restore();
                      }
                    } else {
                      // Single live snapshot point stem to baseline
                      const only = coords[0];
                      cx.save();
                      cx.beginPath();
                      cx.setLineDash([3, 3]);
                      cx.strokeStyle = only.pnl >= 0 ? GA.gain : GA.loss;
                      cx.lineWidth = 1.5;
                      cx.moveTo(only.x, baseY);
                      cx.lineTo(only.x, only.y);
                      cx.stroke();
                      cx.restore();
                    }

                    // Hover vertical crosshair guideline
                    if (activeHover !== null && activeHover >= 0 && activeHover < coords.length) {
                      const hc = coords[activeHover];
                      cx.save();
                      cx.beginPath();
                      cx.setLineDash([3, 3]);
                      cx.strokeStyle = "rgba(227, 227, 227, 0.28)";
                      cx.lineWidth = 1;
                      cx.moveTo(hc.x, LINE_PAD_Y - 2);
                      cx.lineTo(hc.x, h);
                      cx.stroke();
                      cx.restore();
                    }

                    // Vertex dots on all nodes + highlighted endpoint / hovered node
                    for (let i = 0; i < coords.length; i += 1) {
                      const pt = coords[i];
                      const isHovered = activeHover === i;
                      const isLast = i === coords.length - 1;
                      if (!isHovered && !isLast && coords.length > 10) continue;
                      const dotColor = pt.pnl > 0 ? GA.gain : pt.pnl < 0 ? GA.loss : GA.accent;
                      const outerR = isHovered ? 6 : isLast ? 5 : 3.5;
                      const innerR = isHovered ? 4 : isLast ? 3.5 : 2.3;
                      cx.save();
                      cx.beginPath();
                      cx.arc(pt.x, pt.y, outerR, 0, Math.PI * 2);
                      cx.fillStyle = isHovered ? "rgba(227, 227, 227, 0.22)" : GA.canvas;
                      cx.fill();
                      cx.beginPath();
                      cx.arc(pt.x, pt.y, innerR, 0, Math.PI * 2);
                      cx.fillStyle = dotColor;
                      cx.fill();
                      cx.restore();
                    }
                  }}
                />

                {/* Floating Hover Amount Tooltip */}
                <If when={hoveredPoint() !== null}>
                  <View
                    testID="pnl-hover-tooltip"
                    style={{
                      position: "absolute",
                      left: hoverTooltipPosition().left,
                      top: hoverTooltipPosition().placeBottom ? undefined : 6,
                      bottom: hoverTooltipPosition().placeBottom ? 8 : undefined,
                      width: HOVER_TOOLTIP_WIDTH,
                      paddingVertical: 6,
                      paddingHorizontal: 10,
                      borderRadius: 10,
                      backgroundColor: "rgba(30, 31, 32, 0.94)",
                      borderWidth: 1,
                      borderColor: GA.borderStrong,
                      gap: 2,
                      pointerEvents: "none",
                      boxShadow: [{ x: 0, y: 4, blur: 12, color: "#00000066" }],
                    }}
                  >
                    <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                      <Text style={{ color: GA.textSecondary, fontSize: 10 }}>
                        {hoveredPoint()!.date}
                      </Text>
                      <Text
                        style={{
                          color: pnlToneColor(hoveredPoint()!.pnl),
                          fontSize: 10,
                          fontWeight: "600",
                          fontVariant: "tabular-nums",
                        }}
                      >
                        {formatSignedPct(hoveredPoint()!.pnlPct)}
                      </Text>
                    </View>
                    <Text
                      style={{
                        color: pnlToneColor(hoveredPoint()!.pnl),
                        fontSize: 12,
                        fontWeight: "600",
                        fontVariant: "tabular-nums",
                      }}
                    >
                      {`盈亏 ${formatPlainAmount(hoveredPoint()!.pnl, true)}`}
                    </Text>
                    <Text
                      style={{
                        color: GA.textMuted,
                        fontSize: 10,
                        fontVariant: "tabular-nums",
                      }}
                    >
                      {`总资产 ${formatPlainAmount(hoveredPoint()!.marketValue)}`}
                    </Text>
                  </View>
                </If>
              </View>
            </View>

            {/* X-axis Date Labels (Exact Vertex Center Alignment via LINE_PAD_X = 16 & width = 32) */}
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <View style={{ width: 52 }} />
              <View
                style={{
                  flex: 1,
                  flexDirection: "row",
                  justifyContent: xLabels().length === 1 ? "center" : "space-between",
                }}
              >
                <Each of={xLabels()} key={(d, i) => `${i}-${d}`}>
                  {(d) => (
                    <View style={{ width: X_TICK_BOX_WIDTH, alignItems: "center" }}>
                      <Text style={{ color: GA.textMuted, fontSize: 10, numberOfLines: 1 }}>
                        {d()}
                      </Text>
                    </View>
                  )}
                </Each>
              </View>
            </View>
          </View>

          {/* Solid PnL Curve + Dashed Baseline Legend (No Currency Prefix, No Bottom-Right Range Text) */}
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 8,
              paddingTop: 10,
              borderTopWidth: 1,
              borderColor: GA.divider,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <View
                  style={{
                    width: 18,
                    height: 2.2,
                    borderRadius: 1.1,
                    backgroundColor: (() => {
                      const lp = latestPoint();
                      if (!lp || lp.pnl === 0) return GA.accent;
                      return lp.pnl > 0 ? GA.gain : GA.loss;
                    })(),
                  }}
                />
                <Text style={{ color: GA.textSecondary, fontSize: 11 }}>
                  盈亏走势
                </Text>
              </View>

              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
                  <View style={{ width: 4, height: 2, borderRadius: 1, backgroundColor: GA.warning }} />
                  <View style={{ width: 4, height: 2, borderRadius: 1, backgroundColor: GA.warning }} />
                  <View style={{ width: 4, height: 2, borderRadius: 1, backgroundColor: GA.warning }} />
                </View>
                <Text style={{ color: GA.textSecondary, fontSize: 11 }}>
                  本金基线
                </Text>
              </View>
            </View>
            <If when={Boolean(props.loading)}>
              <Text style={{ color: GA.textMuted, fontSize: 11 }}>
                正在同步历史日线...
              </Text>
            </If>
          </View>
        </>
      </If>
    </View>
  );
}

function buildPaginationTokens(
  current: number,
  total: number,
): Array<number | "ellipsis-left" | "ellipsis-right"> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const pages: Array<number | "ellipsis-left" | "ellipsis-right"> = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(total - 1, current + 1);
  if (left > 2) pages.push("ellipsis-left");
  for (let p = left; p <= right; p += 1) {
    pages.push(p);
  }
  if (right < total - 1) pages.push("ellipsis-right");
  pages.push(total);
  return pages;
}

export function GooglePagination(props: {
  page: number;
  pageSize: number;
  totalItems: number;
  disabled?: boolean;
  testID?: string;
  onPageChange: (nextPage: number) => void;
}) {
  const totalPages = () =>
    Math.max(1, Math.ceil(Math.max(0, props.totalItems) / Math.max(1, props.pageSize)));
  const currentPage = () => Math.min(Math.max(1, props.page), totalPages());
  const tokens = () => buildPaginationTokens(currentPage(), totalPages());

  return (
    <If when={props.totalItems > props.pageSize}>
      <View
        testID={props.testID}
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          paddingTop: 10,
          paddingHorizontal: 4,
          borderTopWidth: 1,
          borderColor: GA.divider,
        }}
      >
        <Text
          style={{
            color: GA.textMuted,
            fontSize: 12,
            lineHeight: 16,
            fontVariant: "tabular-nums",
          }}
        >
          {`第 ${currentPage()} / ${totalPages()} 页 · 共 ${props.totalItems} 条`}
        </Text>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <Button
            testID={props.testID ? `${props.testID}-prev` : undefined}
            disabled={Boolean(props.disabled) || currentPage() <= 1}
            onPress={() => {
              if (currentPage() > 1) props.onPageChange(currentPage() - 1);
            }}
            style={{
              height: 28,
              paddingHorizontal: 10,
              borderRadius: GA.radiusPill,
              backgroundColor: GA.surfaceElevated,
              borderWidth: 1,
              borderColor: GA.borderStrong,
              alignItems: "center",
              justifyContent: "center",
              cursor:
                Boolean(props.disabled) || currentPage() <= 1 ? "not-allowed" : "pointer",
              opacity: Boolean(props.disabled) || currentPage() <= 1 ? 0.4 : 1,
            }}
            hoverStyle={{ backgroundColor: GA.surfaceHover }}
          >
            <Text style={{ color: GA.textPrimary, fontSize: 12, lineHeight: 15 }}>
              上一页
            </Text>
          </Button>

          <Each of={tokens()} key={(tok) => String(tok)}>
            {(tok) => (
              <If
                when={typeof tok() === "number"}
                else={
                  <Text
                    style={{
                      color: GA.textMuted,
                      fontSize: 12,
                      paddingHorizontal: 2,
                    }}
                  >
                    …
                  </Text>
                }
              >
                <Button
                  testID={
                    props.testID ? `${props.testID}-page-${String(tok())}` : undefined
                  }
                  selected={currentPage() === Number(tok())}
                  disabled={Boolean(props.disabled)}
                  onPress={() => {
                    const target = Number(tok());
                    if (Number.isFinite(target) && target !== currentPage()) {
                      props.onPageChange(target);
                    }
                  }}
                  style={{
                    minWidth: 28,
                    height: 28,
                    paddingHorizontal: 8,
                    borderRadius: GA.radiusPill,
                    backgroundColor:
                      currentPage() === Number(tok())
                        ? GA.pillActiveBg
                        : "transparent",
                    borderWidth: 1,
                    borderColor:
                      currentPage() === Number(tok())
                        ? GA.pillActiveBg
                        : GA.border,
                    alignItems: "center",
                    justifyContent: "center",
                    cursor: Boolean(props.disabled) ? "not-allowed" : "pointer",
                  }}
                  hoverStyle={{
                    backgroundColor:
                      currentPage() === Number(tok())
                        ? "#0a5788"
                        : "rgba(227, 227, 227, 0.08)",
                  }}
                >
                  <Text
                    style={{
                      color:
                        currentPage() === Number(tok())
                          ? GA.pillActiveText
                          : GA.textSecondary,
                      fontSize: 12,
                      lineHeight: 15,
                      fontWeight: currentPage() === Number(tok()) ? "600" : "400",
                      fontVariant: "tabular-nums",
                    }}
                  >
                    {String(tok())}
                  </Text>
                </Button>
              </If>
            )}
          </Each>

          <Button
            testID={props.testID ? `${props.testID}-next` : undefined}
            disabled={Boolean(props.disabled) || currentPage() >= totalPages()}
            onPress={() => {
              if (currentPage() < totalPages()) props.onPageChange(currentPage() + 1);
            }}
            style={{
              height: 28,
              paddingHorizontal: 10,
              borderRadius: GA.radiusPill,
              backgroundColor: GA.surfaceElevated,
              borderWidth: 1,
              borderColor: GA.borderStrong,
              alignItems: "center",
              justifyContent: "center",
              cursor:
                Boolean(props.disabled) || currentPage() >= totalPages()
                  ? "not-allowed"
                  : "pointer",
              opacity:
                Boolean(props.disabled) || currentPage() >= totalPages() ? 0.4 : 1,
            }}
            hoverStyle={{ backgroundColor: GA.surfaceHover }}
          >
            <Text style={{ color: GA.textPrimary, fontSize: 12, lineHeight: 15 }}>
              下一页
            </Text>
          </Button>
        </View>
      </View>
    </If>
  );
}
