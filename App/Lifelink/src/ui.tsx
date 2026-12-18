import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import {
  CircleAlert,
  CircleCheck,
  Info,
  RotateCw,
  type LucideIcon,
} from './icons';
import Svg, { Path } from 'react-native-svg';

export const colors = {
  bg: '#111318',
  surface: '#1B1E25',
  raised: '#272B34',
  border: '#373D48',
  text: '#F6F7FB',
  muted: '#AFB7C5',
  red: '#FF6575',
  green: '#63DCAB',
  blue: '#8ABEFF',
  amber: '#F9C56D',
};
const c = colors;

export const S = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  flex: { flex: 1 },
  stack: { gap: 12 },
  content: {
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
    padding: 20,
    gap: 20,
    paddingBottom: 32,
  },
  panel: { backgroundColor: c.surface, borderRadius: 20, padding: 18, gap: 14 },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: c.border },
  title: {
    fontSize: 28,
    lineHeight: 35,
    letterSpacing: -0.8,
    fontWeight: '700',
    color: c.text,
  },
  heading: {
    fontSize: 19,
    lineHeight: 25,
    letterSpacing: -0.35,
    fontWeight: '700',
    color: c.text,
  },
  body: { color: c.text, fontSize: 16, lineHeight: 23 },
  small: { color: c.muted, fontSize: 14, lineHeight: 20 },
  label: { fontWeight: '600', fontSize: 14, lineHeight: 20, color: c.text },
});

export function Brand({ size = 32 }: { size?: number }) {
  return (
    <View style={s.logo}>
      <Svg
        width={size * 0.88}
        height={size}
        viewBox="0 0 44 50"
        accessible={false}
      >
        <Path
          fill={c.red}
          d="M22 1C19 5 3 20 3 30a19 19 0 0 0 38 0C41 20 25 5 22 1Z"
        />
        <Path
          d="M1 30h12l4-7 6 14 5-10 3 3h12"
          stroke={c.bg}
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      </Svg>
      <Text style={[s.brand, { fontSize: size * 0.65 }]}>
        LIFE<Text style={s.brandAccent}>LINK</Text>
      </Text>
    </View>
  );
}

type PageProps = React.PropsWithChildren<{
  refreshing?: boolean;
  onRefresh?: () => void;
}>;
export function Page({ children, refreshing = false, onRefresh }: PageProps) {
  return (
    <KeyboardAvoidingView
      style={S.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={S.content}
        refreshControl={
          onRefresh ? (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              colors={[c.red]}
              progressBackgroundColor={c.surface}
              tintColor={c.red}
            />
          ) : undefined
        }
      >
        {children}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

type ButtonProps = {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'quiet' | 'danger';
  icon?: LucideIcon;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
};
export function Button({
  label,
  onPress,
  variant = 'primary',
  icon: Icon,
  loading,
  disabled,
  style,
}: ButtonProps) {
  const ink =
    variant === 'primary' ? '#29060D' : variant === 'danger' ? c.red : c.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{
        disabled: !!(disabled || loading),
        busy: !!loading,
      }}
      disabled={disabled || loading}
      onPress={onPress}
      android_ripple={{ color: '#FFFFFF28' }}
      style={({ pressed }) => [
        s.button,
        s[variant],
        style,
        pressed && s.pressed,
        (loading || disabled) && s.disabled,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={ink} />
      ) : Icon ? (
        <Icon size={20} color={ink} strokeWidth={2.2} />
      ) : null}
      <Text style={[s.buttonLabel, { color: ink }]}>{label}</Text>
    </Pressable>
  );
}

export function Field({
  label,
  style,
  ...props
}: TextInputProps & { label: string }) {
  const [focus, setFocus] = useState(false);
  return (
    <View style={s.field}>
      <Text style={S.label}>{label}</Text>
      <TextInput
        autoCorrect={false}
        placeholderTextColor="#8F98A8"
        selectionColor={c.red}
        accessibilityLabel={label}
        {...props}
        onFocus={e => {
          setFocus(true);
          props.onFocus?.(e);
        }}
        onBlur={e => {
          setFocus(false);
          props.onBlur?.(e);
        }}
        style={[s.input, focus && s.focus, style]}
      />
    </View>
  );
}

export function Notice({
  text,
  tone = 'info',
  onRetry,
}: {
  text: string;
  tone?: 'info' | 'error' | 'warning' | 'success';
  onRetry?: () => void;
}) {
  const color = {
    info: c.blue,
    error: c.red,
    warning: c.amber,
    success: c.green,
  }[tone];
  const Icon =
    tone === 'success' ? CircleCheck : tone === 'info' ? Info : CircleAlert;
  return (
    <View
      style={[S.row, s.notice, { backgroundColor: color + '13' }]}
      accessibilityLiveRegion="polite"
    >
      <Icon size={19} color={color} />
      <Text style={[S.small, S.flex, s.noticeText]}>{text}</Text>
      {onRetry && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Retry"
          onPress={onRetry}
          style={s.retry}
        >
          <RotateCw size={19} color={color} />
        </Pressable>
      )}
    </View>
  );
}

export function Badge({
  label,
  color = c.blue,
}: {
  label: string;
  color?: string;
}) {
  return (
    <View style={[s.badge, { backgroundColor: color + '1B' }]}>
      <Text style={[s.badgeText, { color }]}>{label}</Text>
    </View>
  );
}

export const GROUPS = ['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'];
export function GroupPicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (group: string) => void;
}) {
  return (
    <View style={s.groups}>
      {[0, 4].map(start => (
        <View key={start} style={s.band}>
          {GROUPS.slice(start, start + 4).map(group => {
            const active = value === group;
            return (
              <Pressable
                key={group}
                accessibilityRole="radio"
                accessibilityState={{ checked: active }}
                onPress={() => onChange(group)}
                style={[s.group, active && s.chosen]}
              >
                <Text style={[s.groupLabel, active && s.brandAccent]}>
                  {group}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  logo: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  brand: { fontWeight: '900', letterSpacing: 0.6, color: c.text },
  brandAccent: { color: c.red },
  button: {
    minHeight: 52,
    paddingVertical: 12,
    paddingHorizontal: 16,
    flexDirection: 'row',
    gap: 9,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderRadius: 16,
  },
  buttonLabel: {
    fontWeight: '700',
    textAlign: 'center',
    fontSize: 16,
    flexShrink: 1,
  },
  primary: { backgroundColor: c.red },
  secondary: { backgroundColor: c.raised },
  quiet: { backgroundColor: 'transparent' },
  danger: { backgroundColor: '#40212B' },
  disabled: { opacity: 0.56 },
  pressed: { opacity: 0.8 },
  field: { gap: 7 },
  input: {
    ...S.body,
    minHeight: 54,
    backgroundColor: c.surface,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  focus: { borderColor: c.red },
  notice: { paddingHorizontal: 14, borderRadius: 14, minHeight: 52 },
  noticeText: { paddingVertical: 12, color: c.text },
  retry: {
    width: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: -10,
  },
  badge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 20,
    flexShrink: 1,
  },
  badgeText: { fontSize: 13, fontWeight: '600' },
  groups: { gap: 8 },
  band: { flexDirection: 'row', gap: 8 },
  group: {
    flex: 1,
    minHeight: 50,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: c.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: c.border,
  },
  chosen: { backgroundColor: '#38202A', borderColor: c.red },
  groupLabel: { color: c.text, fontSize: 17, fontWeight: '700' },
});
