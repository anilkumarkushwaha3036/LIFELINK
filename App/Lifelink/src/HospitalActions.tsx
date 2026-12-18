import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Bell, FileText, MapPin, Radio, ShieldCheck, X } from './icons';
import { enableNotifications, notificationsEnabled } from './device';
import { broadcastBody, HospitalRequest, Urgency } from './hospitalRequests';
import { message, openReport, useGrid } from './runtime';
import { Badge, Button, colors, Field, GroupPicker, Notice, S } from './ui';

function validCoordinates(coords?: number[]): coords is number[] {
  return (
    !!coords &&
    coords.length === 2 &&
    coords.every(Number.isFinite) &&
    Math.abs(coords[0]) <= 180 &&
    Math.abs(coords[1]) <= 90
  );
}

export function HospitalSite() {
  const { profile, user } = useGrid();
  const gps = profile?.location?.coordinates;
  return (
    <View style={S.row}>
      <MapPin size={20} color={colors.muted} />
      <View style={S.flex}>
        <Text style={S.heading}>{user.name}</Text>
        <Text style={S.small}>
          {validCoordinates(gps)
            ? 'Registered site · ' +
              gps[1].toFixed(4) +
              ', ' +
              gps[0].toFixed(4)
            : profile
            ? 'Matching unavailable. Contact an administrator about missing site coordinates.'
            : 'Registered hospital location'}
        </Text>
      </View>
    </View>
  );
}

const urgencyLevels: Urgency[] = ['Normal', 'High', 'Critical'];

export function BroadcastSheet({
  close,
  onCreated,
}: {
  close: () => void;
  onCreated: (request: HospitalRequest) => void;
}) {
  const { api, connected, revision, profile, profileError, refreshProfile } =
    useGrid();
  const missingLocation = !validCoordinates(profile?.location?.coordinates);
  const insets = useSafeAreaInsets();
  const [group, setGroup] = useState('');
  const [urgency, setUrgency] = useState<Urgency>('High');
  const [units, setUnits] = useState('1');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [notify, setNotify] = useState<boolean>();
  const [asked, setAsked] = useState(false);
  const submitted = useRef(false);
  const validUnits =
    /^[1-9]\d*$/.test(units) && Number.isSafeInteger(Number(units));
  useEffect(() => {
    notificationsEnabled()
      .then(setNotify)
      .catch(() => setNotify(false));
  }, [revision]);

  async function submit() {
    if (submitted.current || !group || !validUnits || missingLocation) {
      return;
    }
    submitted.current = true;
    Keyboard.dismiss();
    setSending(true);
    try {
      // No retries. Replaying this write could trigger a second cascade.
      const request = await api<HospitalRequest>(
        '/hospital/request',
        'POST',
        broadcastBody(group, urgency),
      );
      onCreated({ ...request, unitsNote: Number(units) });
    } catch (e) {
      setError(message(e));
      setSending(false);
    }
  }

  return (
    <Modal
      transparent
      visible
      animationType="slide"
      onRequestClose={() => {
        if (!sending) {
          close();
        }
      }}
    >
      <KeyboardAvoidingView
        style={[styles.scrim, { paddingTop: insets.top + 12 }]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.sheet}>
          <View style={[S.row, styles.header]}>
            <Text style={[S.title, S.flex]}>Blood request</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close form"
              onPress={close}
              disabled={sending}
              style={styles.close}
            >
              <X size={22} color={colors.text} />
            </Pressable>
          </View>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={[S.content, styles.form]}
            pointerEvents={sending || error ? 'none' : 'auto'}
          >
            <HospitalSite />
            {!profile &&
              (profileError ? (
                <Notice
                  tone="warning"
                  text="Verify the hospital location before broadcasting."
                  onRetry={refreshProfile}
                />
              ) : (
                <Text style={S.small}>Checking hospital location…</Text>
              ))}
            <View style={S.stack}>
              <Text style={S.label}>Blood group needed</Text>
              <GroupPicker value={group} onChange={setGroup} />
            </View>
            <View style={S.stack}>
              <Text style={S.label}>Urgency</Text>
              <View style={S.row}>
                {urgencyLevels.map(level => {
                  const selected = urgency === level;
                  return (
                    <Pressable
                      key={level}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: selected }}
                      onPress={() => setUrgency(level)}
                      style={[styles.option, selected && styles.selected]}
                    >
                      <Text style={[S.body, selected && styles.selectedText]}>
                        {level}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
            <View style={S.stack}>
              <Field
                label="Units needed · session note"
                keyboardType="number-pad"
                selectTextOnFocus
                value={units}
                onChangeText={setUnits}
              />
              {!validUnits && (
                <Text style={styles.validation}>
                  Enter a positive whole number.
                </Text>
              )}
              <Text style={S.small}>
                Units are a local note for this session only. Each request can
                match one donor.
              </Text>
            </View>
            {notify === false &&
              (asked ? (
                <Text style={S.small}>
                  Notifications are off. Check Android settings for match
                  alerts.
                </Text>
              ) : (
                <Button
                  icon={Bell}
                  variant="quiet"
                  label="Enable match notifications"
                  onPress={async () => {
                    setAsked(true);
                    setNotify(await enableNotifications().catch(() => false));
                  }}
                />
              ))}
            {!connected && (
              <Notice
                tone="warning"
                text="Live updates are disconnected. Check Requests after sending."
              />
            )}
          </ScrollView>
          <View
            style={[
              styles.actions,
              S.stack,
              { paddingBottom: insets.bottom + 12 },
            ]}
          >
            {error ? (
              <>
                <Notice tone="error" text={error} />
                <Button
                  variant="secondary"
                  label="Close form"
                  onPress={close}
                />
              </>
            ) : (
              <Button
                icon={Radio}
                label={
                  group
                    ? 'Broadcast ' + group + ' · ' + urgency
                    : 'Broadcast request'
                }
                disabled={!group || !validUnits || missingLocation}
                loading={sending}
                onPress={submit}
              />
            )}
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

type PendingDonor = {
  _id: string;
  name: string;
  bloodGroup?: string;
  phone: string;
  verificationDocument?: string;
};

export function VerifyDonors() {
  const { api, revision } = useGrid();
  const [donors, setDonors] = useState<PendingDonor[]>();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const sequence = useRef(0);

  const refresh = useCallback(async () => {
    const id = ++sequence.current;
    setRefreshing(true);
    setError('');
    try {
      const data = await api<PendingDonor[]>('/hospital/pending-donors');
      if (sequence.current === id) {
        setDonors(data);
      }
    } catch (e) {
      if (sequence.current === id) {
        setError(message(e));
      }
    } finally {
      if (sequence.current === id) {
        setRefreshing(false);
      }
    }
  }, [api]);

  useEffect(() => {
    refresh();
  }, [refresh, revision]);

  async function approve(donor: PendingDonor) {
    setBusy(donor._id);
    setSuccess('');
    try {
      await api('/hospital/verify-donor/' + donor._id, 'PUT');
      setDonors(current => current?.filter(item => item._id !== donor._id));
      setSuccess(donor.name + ' verified.');
      refresh();
    } catch (e) {
      Alert.alert('Verification could not be confirmed', message(e));
    } finally {
      setBusy('');
    }
  }

  function confirm(donor: PendingDonor) {
    Alert.alert(
      'Verify ' + donor.name + '?',
      'Confirm you reviewed the ' +
        (donor.verificationDocument ? 'uploaded report' : 'in-person test') +
        ' and blood group' +
        (donor.bloodGroup ? ' ' + donor.bloodGroup : '') +
        '. The donor can then receive alerts.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Verify', onPress: () => approve(donor) },
      ],
    );
  }

  return (
    <FlatList
      data={donors ?? []}
      keyExtractor={item => item._id}
      contentContainerStyle={S.content}
      onRefresh={refresh}
      refreshing={refreshing && !!donors}
      ListHeaderComponent={
        <View style={S.stack}>
          <Text style={S.title}>Donor verification</Text>
          {!!success && <Notice text={success} tone="success" />}
          {!!error && <Notice text={error} tone="error" onRetry={refresh} />}
        </View>
      }
      ListEmptyComponent={
        donors ? (
          <Text style={S.body}>No donors waiting for verification.</Text>
        ) : refreshing ? (
          <ActivityIndicator color={colors.red} />
        ) : undefined
      }
      renderItem={({ item }) => (
        <View style={S.stack}>
          <View style={S.row}>
            <View style={S.flex}>
              <Text style={S.heading}>{item.name}</Text>
              <Text selectable style={S.small}>
                {item.phone}
              </Text>
            </View>
            {item.bloodGroup && <Badge label={item.bloodGroup} />}
          </View>
          <View style={S.row}>
            {item.verificationDocument ? (
              <Button
                icon={FileText}
                style={S.flex}
                label="Report"
                variant="secondary"
                onPress={() => openReport(item.verificationDocument!)}
              />
            ) : (
              <Text style={[S.small, S.flex]}>In-person test</Text>
            )}
            <Button
              label="Verify"
              icon={ShieldCheck}
              style={S.flex}
              variant="secondary"
              loading={busy === item._id}
              disabled={!!busy || !!error || refreshing}
              onPress={() => confirm(item)}
            />
          </View>
          <View style={S.divider} />
        </View>
      )}
    />
  );
}

const styles = StyleSheet.create({
  scrim: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  sheet: {
    backgroundColor: colors.bg,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    maxHeight: '100%',
    width: '100%',
    maxWidth: 620,
    alignSelf: 'center',
  },
  header: { paddingLeft: 20, paddingRight: 8, paddingTop: 8 },
  form: { paddingBottom: 16 },
  validation: { color: colors.red, fontSize: 14 },
  actions: { paddingHorizontal: 20, paddingTop: 8 },
  close: {
    height: 48,
    width: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  option: {
    flex: 1,
    minHeight: 48,
    borderRadius: 14,
    borderColor: colors.border,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selected: { backgroundColor: colors.raised, borderColor: colors.red },
  selectedText: { fontWeight: '700' },
});
