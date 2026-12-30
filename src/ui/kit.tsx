import type { ReactNode, Ref } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  type TextInputProps,
  type TextProps,
  type ColorValue,
  type ScrollViewProps,
} from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import Feather from "@expo/vector-icons/Feather";
import { useRouter } from "expo-router";
import { headingMetrics, type HeadingKind } from "./typography";
export const c = {
  canvas: "#F6F2E9",
  ink: "#202724",
  lime: "#C9F27C",
  sage: "#6D9865",
  coral: "#E3A887",
  white: "#FFFFFF",
  soft: "#E9EEDB",
  muted: "#545F55",
  line: "#DCD8CD",
  danger: "#9B3027",
};
export function Copy({
  kind = "body",
  style,
  ...props
}: TextProps & {
  kind?: HeadingKind | "body" | "small" | "label" | "inherit";
}) {
  const { fontScale } = useWindowDimensions();
  // React Native can lay out unchanged text with its old size after the text
  // size setting changes, which cuts it off. A new key measures it again.
  if (kind === "hero" || kind === "title" || kind === "sub") {
    return <HeadingText key={fontScale} {...props} kind={kind} style={style} />;
  }
  if (kind === "inherit")
    return <Text key={fontScale} {...props} style={style} />;
  return (
    <Text
      key={fontScale}
      {...props}
      style={[styles.copy, styles[kind], style]}
    />
  );
}

function HeadingText({
  kind,
  style,
  ...props
}: TextProps & { kind: HeadingKind }) {
  const { width, fontScale } = useWindowDimensions();
  const { left, right } = useSafeAreaInsets();
  const metrics = headingMetrics(
    kind,
    Math.min(pageWidth, width - left - right),
    props.allowFontScaling === false ? 1 : fontScale,
  );
  return (
    <Text {...props} style={[styles.copy, styles[kind], metrics, style]} />
  );
}
export function Icon({
  name,
  size = 20,
  color = c.ink,
}: {
  name: React.ComponentProps<typeof Feather>["name"];
  size?: number;
  color?: ColorValue;
}) {
  return (
    <Feather
      name={name}
      size={size}
      color={color}
      accessibilityElementsHidden
      importantForAccessibility="no"
      aria-hidden
    />
  );
}
export function Button({
  title,
  onPress,
  tone = "dark",
  icon,
  disabled,
  busy,
}: {
  title: string;
  onPress: () => void;
  tone?: "dark" | "lime" | "outline" | "plain" | "danger";
  icon?: React.ComponentProps<typeof Icon>["name"];
  disabled?: boolean;
  busy?: boolean;
}) {
  const foreground = tone === "dark" || tone === "danger" ? c.white : c.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        styles[tone],
        (pressed || disabled || busy) && { opacity: 0.65 },
      ]}
    >
      {busy ? (
        <ActivityIndicator color={foreground} />
      ) : icon ? (
        <Icon name={icon} color={foreground} />
      ) : null}
      <Copy
        kind="label"
        style={{ color: foreground, textAlign: "center", flexShrink: 1 }}
      >
        {title}
      </Copy>
    </Pressable>
  );
}
export function IconButton({
  label,
  name,
  onPress,
  disabled,
  busy,
  tone = "outline",
}: {
  label: string;
  name: React.ComponentProps<typeof Icon>["name"];
  onPress: () => void;
  disabled?: boolean;
  busy?: boolean;
  tone?: "outline" | "lime";
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        styles.iconButton,
        tone === "lime" && { backgroundColor: c.lime },
        (pressed || disabled || busy) && { opacity: 0.65 },
      ]}
    >
      {busy ? <ActivityIndicator color={c.ink} /> : <Icon name={name} />}
    </Pressable>
  );
}
export function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
}) {
  const contents = (
    <Copy kind="small" style={{ color: c.ink }}>
      {label}
    </Copy>
  );
  const style = [
    styles.chip,
    selected && { backgroundColor: c.lime, borderColor: c.ink },
  ];
  return onPress ? (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={style}
    >
      {contents}
    </Pressable>
  ) : (
    <View style={[...style, { minHeight: 32 }]}>{contents}</View>
  );
}
export function Choices({
  values,
  current,
  onSelect,
}: {
  values: readonly string[];
  current: string | string[];
  onSelect: (value: string) => void;
}) {
  return (
    <View style={styles.wrap}>
      {values.map((value) => (
        <Chip
          key={value}
          label={value}
          selected={
            Array.isArray(current) ? current.includes(value) : current === value
          }
          onPress={() => onSelect(value)}
        />
      ))}
    </View>
  );
}
export function Field({
  label,
  ...props
}: TextInputProps & { label: string; ref?: Ref<TextInput> }) {
  return (
    <View style={{ gap: 7 }}>
      <Copy kind="label">{label}</Copy>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={c.muted}
        {...props}
        style={[
          styles.input,
          props.multiline && { minHeight: 100, textAlignVertical: "top" },
          props.style,
        ]}
      />
    </View>
  );
}
export function Page({
  children,
  tab = false,
  refresh,
  footer,
  compact = false,
  scrollRef,
  scrollProps,
}: {
  children: ReactNode;
  tab?: boolean;
  refresh?: ScrollViewProps["refreshControl"];
  footer?: ReactNode;
  compact?: boolean;
  scrollRef?: Ref<ScrollView>;
  scrollProps?: Pick<
    ScrollViewProps,
    | "onScroll"
    | "scrollEventThrottle"
    | "onLayout"
    | "onContentSizeChange"
    | "maintainVisibleContentPosition"
  >;
}) {
  return (
    <SafeAreaView
      edges={
        tab ? ["top", "left", "right"] : ["top", "left", "right", "bottom"]
      }
      style={styles.safe}
    >
      <KeyboardAvoidingView
        style={styles.pageBody}
        behavior={Platform.OS === "web" ? undefined : "padding"}
      >
        <ScrollView
          {...scrollProps}
          ref={scrollRef}
          style={styles.pageBody}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[
            styles.scroll,
            compact && styles.compactScroll,
          ]}
          refreshControl={refresh}
        >
          {children}
        </ScrollView>
        {footer ? (
          <View style={[styles.footer, compact && styles.compactFooter]}>
            {footer}
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
export function Header({
  title,
  subtitle,
  back = false,
  right,
}: {
  title: string;
  subtitle?: string;
  back?: boolean;
  right?: ReactNode;
}) {
  const router = useRouter();
  return (
    <View style={{ gap: 12 }}>
      {back && (
        <View style={styles.row}>
          <IconButton
            label="Go back"
            name="arrow-left"
            onPress={() =>
              router.canGoBack() ? router.back() : router.replace("/")
            }
          />
          {right}
        </View>
      )}
      <View style={styles.row}>
        <Copy accessibilityRole="header" kind="title" style={{ flex: 1 }}>
          {title}
        </Copy>
        {!back && right}
      </View>
      {!!subtitle && <Copy>{subtitle}</Copy>}
    </View>
  );
}
export function Card({
  children,
  style,
}: {
  children: ReactNode;
  style?: React.ComponentProps<typeof View>["style"];
}) {
  return <View style={[styles.card, style]}>{children}</View>;
}
export function Notice({
  title,
  body,
  error = false,
}: {
  title?: string;
  body: string;
  error?: boolean;
}) {
  return (
    <View
      accessibilityLiveRegion="polite"
      style={[styles.notice, error && { backgroundColor: "#F9E0D8" }]}
    >
      {!!title && <Copy kind="label">{title}</Copy>}
      <Copy style={error ? { color: c.danger } : undefined}>{body}</Copy>
    </View>
  );
}
export const pageWidth = 540;
export const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: c.canvas },
  pageBody: { flex: 1, minHeight: 0 },
  scroll: {
    padding: 20,
    paddingBottom: 32,
    gap: 20,
    width: "100%",
    maxWidth: pageWidth,
    alignSelf: "center",
    flexGrow: 1,
  },
  compactScroll: { paddingTop: 12, paddingBottom: 16, gap: 12 },
  footer: {
    flexShrink: 0,
    width: "100%",
    maxWidth: pageWidth,
    alignSelf: "center",
    paddingHorizontal: 20,
    paddingBottom: 12,
    gap: 8,
    backgroundColor: c.canvas,
  },
  compactFooter: { paddingBottom: 8 },
  copy: { color: c.ink, fontFamily: "Inter", fontSize: 15, lineHeight: 23 },
  hero: {
    fontFamily: "JakartaExtra",
    letterSpacing: -1.4,
  },
  title: {
    fontFamily: "JakartaExtra",
    letterSpacing: -0.9,
  },
  sub: {
    fontFamily: "Jakarta",

    letterSpacing: -0.5,
  },
  body: { color: c.muted },
  small: { fontSize: 13, lineHeight: 19, color: c.muted },
  label: { fontFamily: "Jakarta", fontSize: 15, lineHeight: 21 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  wrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    alignItems: "center",
  },
  button: {
    minHeight: 52,
    borderRadius: 16,
    paddingVertical: 11,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  dark: { backgroundColor: c.ink },
  lime: { backgroundColor: c.lime },
  outline: { borderWidth: 1, borderColor: c.line, backgroundColor: c.white },
  plain: { backgroundColor: "transparent" },
  danger: { backgroundColor: c.danger },
  iconButton: {
    height: 48,
    width: 48,
    flexShrink: 0,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 24,
    backgroundColor: c.white,
    borderWidth: 1,
    borderColor: c.line,
  },
  chip: {
    minHeight: 48,
    maxWidth: "100%",
    paddingHorizontal: 11,
    justifyContent: "center",
    borderRadius: 18,
    backgroundColor: c.white,
    borderWidth: 1,
    borderColor: c.line,
  },
  input: {
    minHeight: 50,
    borderWidth: 1,
    borderColor: c.line,
    backgroundColor: c.white,
    borderRadius: 14,
    padding: 12,
    fontFamily: "Inter",
    fontSize: 16,
    color: c.ink,
  },
  card: {
    backgroundColor: c.white,
    borderColor: c.line,
    borderWidth: 1,
    borderRadius: 24,
    padding: 16,
    gap: 12,
  },
  notice: { backgroundColor: c.soft, borderRadius: 16, padding: 14, gap: 4 },
});
