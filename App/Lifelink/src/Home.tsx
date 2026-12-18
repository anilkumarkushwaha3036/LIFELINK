import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  AppState,
  BackHandler,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  Activity,
  ArrowLeftRight,
  Bell,
  ClipboardList,
  HeartPulse,
  LogOut,
  Radio,
  ShieldCheck,
  UserRound,
  type LucideIcon,
} from './icons';
import Donor from './Donor';
import Hospital from './Hospital';
import Admin from './Admin';
import { consumeHospitalUpdate } from './device';
import { useGrid } from './runtime';
import type { Role } from './transport';
import { Brand, colors as c, S, Notice } from './ui';

const navigation: Record<Role, [string, LucideIcon][]> = {
  donor: [
    ['Home', HeartPulse],
    ['Alerts', Bell],
    ['Profile', UserRound],
  ],
  hospital: [
    ['Response', Radio],
    ['Requests', ClipboardList],
    ['Verify', ShieldCheck],
  ],
  admin: [
    ['Overview', Activity],
    ['Verify', ShieldCheck],
    ['Transfers', ArrowLeftRight],
  ],
};
const roles = {
  donor: 'Blood donor',
  hospital: 'Hospital EOC',
  admin: 'Super admin',
};

export default function Home({ onLogout }: { onLogout: () => void }) {
  const { user, connected, profile, profileError, refreshProfile } = useGrid();
  const [tab, setTab] = useState(0);
  const home = useCallback(() => setTab(0), []);
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!tab) return false;
      home();
      return true;
    });
    return () => back.remove();
  }, [tab, home]);
  useEffect(() => {
    if (user.role !== 'hospital') return;
    const handler = AppState.addEventListener('change', state => {
      if (state === 'active' && consumeHospitalUpdate()) setTab(1);
    });
    return () => handler.remove();
  }, [user.role]);
  function confirmLogout() {
    const warning =
      user.role === 'donor' && profile?.isAvailable
        ? 'You are still marked available. Switch off availability first if you cannot respond.'
        : 'This device will stop receiving live updates.';
    Alert.alert(
      'Sign out of LIFELINK?',
      user.name + ' · ' + roles[user.role] + '\n\n' + warning,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Sign out', style: 'destructive', onPress: onLogout },
      ],
    );
  }
  const statusColor = connected ? c.green : c.amber;
  return (
    <>
      <View style={s.header}>
        <View style={S.flex}>
          <Brand size={24} />
          <Text style={s.role}>{roles[user.role]}</Text>
        </View>
        <View style={s.status}>
          <View style={[s.dot, { backgroundColor: statusColor }]} />
          <Text
            accessibilityLiveRegion="polite"
            style={[S.small, { color: statusColor }]}
          >
            {connected ? 'Live' : 'Reconnecting'}
          </Text>
        </View>
        <Pressable
          onPress={confirmLogout}
          style={s.logout}
          accessibilityRole="button"
          accessibilityLabel="Sign out"
        >
          <LogOut size={21} color={c.muted} />
        </Pressable>
      </View>
      {!!profileError && (
        <Notice
          tone="warning"
          text={'Profile update failed. ' + profileError}
          onRetry={refreshProfile}
        />
      )}
      {user.role === 'donor' ? (
        <Donor tab={tab} />
      ) : user.role === 'hospital' ? (
        <Hospital tab={tab} onResponse={home} />
      ) : (
        <Admin tab={tab} />
      )}
      <View style={s.nav}>
        {navigation[user.role].map(([name, Icon], index) => {
          const selected = tab === index;
          return (
            <Pressable
              key={name}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              onPress={() => setTab(index)}
              style={s.tab}
              android_ripple={{ color: c.raised }}
            >
              <View style={[s.pill, selected && s.chosen]}>
                <Icon size={22} color={selected ? c.red : c.muted} />
              </View>
              <Text style={[s.navLabel, selected && s.selected]}>{name}</Text>
            </Pressable>
          );
        })}
      </View>
    </>
  );
}
const s = StyleSheet.create({
  header: {
    ...S.row,
    paddingLeft: 20,
    paddingRight: 8,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: c.border,
    gap: 6,
  },
  role: { ...S.small, fontSize: 12, lineHeight: 16, marginTop: 2 },
  status: { ...S.row, gap: 6, flexShrink: 1 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  logout: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nav: { flexDirection: 'row', backgroundColor: c.surface, paddingVertical: 6 },
  tab: {
    flex: 1,
    minHeight: 60,
    gap: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pill: {
    width: 62,
    height: 32,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chosen: { backgroundColor: '#40212B' },
  selected: { color: c.text },
  navLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: c.muted,
    textAlign: 'center',
  },
});
