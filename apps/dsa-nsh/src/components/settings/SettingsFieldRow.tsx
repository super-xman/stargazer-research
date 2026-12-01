import { signal, Text, View } from "nsh";
import { Button, Input, Switch } from "nsh/base";
import type { ConfigValidationIssue, SystemConfigItem } from "../../api/dsa";
import { GA } from "../../theme/googleAccount";
import {
  getFieldDescription,
  getFieldOptionLabel,
  getFieldTitle,
} from "../../utils/settingsI18n";
import { GoogleSelectMenu, StatusPill } from "../GooglePrimitives";

/**
 * Dynamic schema-driven field renderer mirroring original `SettingsField.tsx`,
 * rendered in Google Account Dark Mode.
 */
export function SettingsFieldRow(props: {
  item: SystemConfigItem;
  value: string;
  isDirty: boolean;
  disabled?: boolean;
  issues?: ConfigValidationIssue[];
  onChange: (key: string, value: string) => void;
}) {
  const revealed = signal(false);
  const schema = () => props.item.schema;
  const control = () => schema()?.ui_control || "text";
  const editable = () => (schema()?.is_editable ?? true) && !props.disabled;
  const title = () => getFieldTitle(props.item.key, schema()?.title);
  const description = () => getFieldDescription(props.item.key, schema()?.description);

  const normalizedOptions = () => {
    const raw = schema()?.options || [];
    return raw.map((opt) =>
      typeof opt === "string"
        ? { value: opt, label: getFieldOptionLabel(props.item.key, opt) }
        : {
            value: opt.value,
            label: getFieldOptionLabel(props.item.key, opt.value, opt.label),
          },
    );
  };

  const selectedOptionLabel = () => {
    const cur = props.value || schema()?.default_value || "";
    const found = normalizedOptions().find((o) => o.value === cur);
    return found ? found.label : cur ? getFieldOptionLabel(props.item.key, cur) : "请选择";
  };

  const isBoolChecked = () => props.value.trim().toLowerCase() === "true";

  return (
    <View
      style={{
        padding: 14,
        borderRadius: GA.radiusInner,
        backgroundColor: GA.canvas,
        borderWidth: 1,
        borderColor:
          (props.issues && props.issues.length > 0)
            ? GA.danger
            : props.isDirty
              ? GA.accent
              : GA.divider,
        gap: 8,
      }}
    >
      {/* Header: Title + Sensitive/Dirty/Readonly badge */}
      <View
        style={{
          flexDirection: "row",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 8,
          flexWrap: "wrap",
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap", flex: 1 }}>
          <Text style={{ color: GA.textPrimary, fontSize: 14, fontWeight: "500" }}>
            {title()}
          </Text>
          <If when={Boolean(schema()?.is_sensitive)}>
            <StatusPill label="敏感" />
          </If>
          <If when={props.isDirty}>
            <StatusPill label="已修改" tone="accent" />
          </If>
          <If when={!editable()}>
            <StatusPill label="只读" tone="warning" />
          </If>
        </View>

        <If when={control() === "switch"}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text style={{ color: isBoolChecked() ? GA.accent : GA.textMuted, fontSize: 12 }}>
              {isBoolChecked() ? "已开启" : "已关闭"}
            </Text>
            <Switch
              checked={isBoolChecked()}
              disabled={!editable()}
              onChange={(e) => props.onChange(props.item.key, e.checked ? "true" : "false")}
              trackStyle={{
                width: 44,
                height: 24,
                borderRadius: 12,
                padding: 2,
                backgroundColor: isBoolChecked() ? GA.pillActiveBg : GA.surfaceElevated,
                borderWidth: 1,
                borderColor: isBoolChecked() ? GA.accent : GA.borderStrong,
                justifyContent: "center",
              }}
              thumbStyle={{
                width: 18,
                height: 18,
                borderRadius: 9,
                backgroundColor: isBoolChecked() ? GA.accent : GA.textSecondary,
                alignSelf: isBoolChecked() ? "flex-end" : "flex-start",
              }}
            />
          </View>
        </If>
      </View>

      <If when={Boolean(description())}>
        <Text style={{ color: GA.textSecondary, fontSize: 12 }}>
          {description()}
        </Text>
      </If>

      {/* Control Body (for non-switch controls) */}
      <If when={control() === "select" && normalizedOptions().length > 0}>
        <GoogleSelectMenu
          accessibilityLabel={title()}
          disabled={!editable()}
          items={normalizedOptions().map((opt) => ({
            id: opt.value,
            label: opt.label,
            checked: (props.value || schema()?.default_value || "") === opt.value,
          }))}
          onSelect={(id) => props.onChange(props.item.key, id)}
          minMenuWidth={220}
          style={{
            height: 40,
            paddingHorizontal: 14,
            borderRadius: GA.radiusInput,
            backgroundColor: GA.surface,
            borderWidth: 1,
            borderColor: GA.border,
            justifyContent: "space-between",
          }}
        >
          <Text style={{ color: GA.textPrimary, fontSize: 13 }}>{selectedOptionLabel()}</Text>
        </GoogleSelectMenu>
      </If>

      <If when={control() === "password"}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Input
            value={props.value}
            onChange={(e) => props.onChange(props.item.key, e.value)}
            masked={!revealed()}
            readonly={!editable()}
            placeholder={
              props.item.raw_value_exists
                ? "已配置密钥（保留 ****** 不修改）"
                : "输入敏感密钥或 Token"
            }
            style={{
              flex: 1,
              height: 40,
              paddingHorizontal: 12,
              borderRadius: GA.radiusInput,
              backgroundColor: GA.surface,
              borderWidth: 1,
              borderColor: GA.border,
              color: GA.textPrimary,
              placeholderColor: GA.textMuted,
              fontSize: 13,
            }}
          />
          <Button
            onPress={() => revealed.set(!revealed())}
            style={{
              height: 40,
              paddingHorizontal: 12,
              borderRadius: GA.radiusInput,
              backgroundColor: GA.surfaceElevated,
              borderWidth: 1,
              borderColor: GA.border,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text style={{ color: GA.textSecondary, fontSize: 12 }}>
              {revealed() ? "隐藏" : "显示"}
            </Text>
          </Button>
        </View>
      </If>

      <If when={control() === "textarea"}>
        <Input
          value={props.value}
          onChange={(e) => props.onChange(props.item.key, e.value)}
          multiline
          readonly={!editable()}
          placeholder={schema()?.default_value ? `默认：${schema()!.default_value}` : `请输入${title()}`}
          style={{
            minHeight: 74,
            paddingHorizontal: 12,
            paddingVertical: 10,
            borderRadius: GA.radiusInput,
            backgroundColor: GA.surface,
            borderWidth: 1,
            borderColor: GA.border,
            color: GA.textPrimary,
            placeholderColor: GA.textMuted,
            fontSize: 13,
          }}
        />
      </If>

      <If
        when={
          control() !== "switch" &&
          control() !== "password" &&
          control() !== "textarea" &&
          !(control() === "select" && normalizedOptions().length > 0)
        }
      >
        <Input
          value={props.value}
          onChange={(e) => props.onChange(props.item.key, e.value)}
          readonly={!editable()}
          keyboardType={
            schema()?.data_type === "integer" || schema()?.data_type === "number"
              ? "decimal-pad"
              : "default"
          }
          placeholder={schema()?.default_value ? `默认：${schema()!.default_value}` : `请输入${title()}`}
          style={{
            height: 40,
            paddingHorizontal: 12,
            borderRadius: GA.radiusInput,
            backgroundColor: GA.surface,
            borderWidth: 1,
            borderColor: GA.border,
            color: GA.textPrimary,
            placeholderColor: GA.textMuted,
            fontSize: 13,
          }}
        />
      </If>

      {/* Per-field Validation Issues */}
      <If when={Boolean(props.issues && props.issues.length > 0)}>
        <View style={{ gap: 2 }}>
          <Each of={props.issues || []} key={(iss) => `${iss.key}-${iss.code}-${iss.message}`}>
            {(issue) => (
              <Text style={{ color: GA.danger, fontSize: 12 }}>
                • {issue().message}
              </Text>
            )}
          </Each>
        </View>
      </If>
    </View>
  );
}
