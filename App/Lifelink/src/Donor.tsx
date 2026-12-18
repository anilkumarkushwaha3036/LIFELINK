import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Bell,
  ChevronRight,
  CircleCheck,
  Clock3,
  MapPin,
  Radio,
  Siren,
} from './icons';
import {
  clearAlert,
  enableNotifications,
  notificationsEnabled,
} from './device';
import { message, useGrid } from './runtime';
import { Badge, Button, colors as c, Notice, Page, S } from './ui';
import { type DonorAlert, recent, useDonorAlerts } from './useDonorAlerts';

const outcomes = {
  Accepted:
    'You matched this request. LifeLink turned off your availability. Watch for a call from the hospital.',
  Unavailable:
    'The request could not be accepted. It may already be matched or closed.',
  Unconfirmed:
    'No confirmation arrived. You may be matched. Check your response totals and watch for a call from the hospital.',
  Declined: 'Dismissed on this device. No reply was sent to the hospital.',
  Sending: 'Waiting for confirmation…',
};

function timestamp(alert: DonorAlert) {
  return new Date(alert.received).toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function AlertRow({ alert, open }: { alert: DonorAlert; open: () => void }) {
  const color =
    alert.status === 'Accepted'
      ? c.green
      : alert.status === 'Unconfirmed'
      ? c.amber
      : alert.status === 'Unanswered' && recent(alert)
      ? c.red
      : c.muted;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={open}
      style={[S.row, styles.item]}
      android_ripple={{ color: c.raised }}
    >
      <Text style={styles.group}>{alert.bloodGroup}</Text>
      <View style={S.flex}>
        <Text style={[S.label, { color }]}>{alert.status}</Text>
        <Text style={S.small}>
          {alert.distanceStr} radius · {timestamp(alert)}
        </Text>
      </View>
      <ChevronRight color={c.muted} size={20} />
    </Pressable>
  );
}

function ResponseSheet({
  alert,
  more,
  close,
  accept,
  decline,
  blocked,
}: {
  alert: DonorAlert;
  more: boolean;
  close: () => void;
  accept: () => void;
  decline: () => void;
  blocked?: string;
}) {
  const [decision, setDecision] = useState<'accept' | 'decline'>();
  const unanswered = alert.status === 'Unanswered';
  const confirming = decision === 'accept';
  function back() {
    if (decision && unanswered) setDecision(undefined);
    else close();
  }
  useEffect(() => {
    const clear = () => clearAlert(alert.requestId);
    if (AppState.currentState === 'active') clear();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') clear();
    });
    return () => subscription.remove();
  }, [alert.requestId]);
  return (
    <Modal
      transparent
      animationType="fade"
      onRequestClose={back}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <SafeAreaView style={styles.shade}>
        <ScrollView contentContainerStyle={styles.bottom}>
          <View style={[S.content, styles.sheet]}>
            <View style={S.row}>
              <Siren size={24} color={c.red} />
              <Text style={[S.heading, S.flex]} accessibilityRole="header">
                Emergency request
              </Text>
            </View>
            <View>
              <Text style={styles.required}>{alert.bloodGroup}</Text>
              <Text style={S.body}>
                Blood needed · Your group is {alert.donorBloodGroup}
              </Text>
            </View>
            <View style={S.stack}>
              <View style={S.row}>
                <MapPin color={c.muted} size={18} />
                <Text style={[S.body, S.flex]}>
                  {alert.distanceStr} search radius · Round{' '}
                  {alert.escalationLevel}
                </Text>
              </View>
              <View style={S.row}>
                <Clock3 color={c.muted} size={18} />
                <Text style={[S.body, S.flex]}>
                  {timestamp(alert)} · {alert.timeConstraintMinutes} min round
                </Text>
              </View>
              <Text style={S.small}>
                Hospital name and urgency were not included in this alert.
              </Text>
            </View>
            <View style={S.divider} />
            {alert.status === 'Unanswered' ? (
              <View style={S.stack}>
                {!!blocked && <Notice text={blocked} tone="warning" />}
                {!blocked && !recent(alert) && (
                  <Text style={S.small}>
                    This round may have ended. LifeLink checks the request when
                    you respond.
                  </Text>
                )}
                {decision ? (
                  <>
                    <Text style={S.body}>
                      {confirming
                        ? 'Share your contact details with the hospital and go unavailable if matched?'
                        : 'Dismiss this request on this device? The hospital won’t receive a reply.'}
                    </Text>
                    <Button
                      label="Go back"
                      variant="secondary"
                      onPress={back}
                    />
                    <Button
                      label={
                        confirming ? 'Confirm acceptance' : 'Confirm decline'
                      }
                      disabled={confirming && !!blocked}
                      onPress={confirming ? accept : decline}
                      variant={confirming ? 'primary' : 'danger'}
                    />
                  </>
                ) : (
                  <>
                    <Button
                      label="Accept"
                      icon={CircleCheck}
                      disabled={!!blocked}
                      onPress={() => setDecision('accept')}
                    />
                    <Button
                      label="Decline"
                      variant="secondary"
                      onPress={() => setDecision('decline')}
                    />
                    <Button
                      label={
                        more ? 'Decide later · Next alert' : 'Decide later'
                      }
                      variant="quiet"
                      onPress={close}
                    />
                  </>
                )}
              </View>
            ) : (
              <View style={S.stack} accessibilityLiveRegion="polite">
                <Text style={S.heading}>{alert.status}</Text>
                <Text style={S.body}>{outcomes[alert.status]}</Text>
                <Button
                  label={
                    more
                      ? 'Next alert'
                      : alert.status === 'Sending'
                      ? 'Close'
                      : 'Done'
                  }
                  onPress={close}
                  variant="secondary"
                />
              </View>
            )}
          </View>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

function NotificationSettings() {
  const { revision } = useGrid();
  const [enabled, setEnabled] = useState<boolean>();
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    let active = true;
    notificationsEnabled()
      .then(status => {
        if (active) setEnabled(status);
      })
      .catch(() => {
        if (active) setEnabled(false);
      });
    return () => {
      active = false;
    };
  }, [revision]);

  async function request() {
    setError('');
    try {
      if (denied) return await Linking.openSettings();
      const granted = await enableNotifications();
      setEnabled(granted);
      setDenied(!granted);
    } catch (e) {
      setError(message(e));
    }
  }
  return (
    <View style={S.stack}>
      {enabled === false && (
        <Button
          label={
            denied ? 'Open notification settings' : 'Enable alert notifications'
          }
          icon={Bell}
          onPress={request}
          variant="secondary"
        />
      )}
      {!!error && <Notice tone="error" text={error} />}
      <Text style={S.small}>
        Keep LifeLink open for live requests. Background alerts may be delayed
        or missed.
      </Text>
    </View>
  );
}

function DonorProfile() {
  const { profile } = useGrid();
  if (!profile) return <ActivityIndicator color={c.red} />;
  const { metrics, location, verificationStatus } = profile;
  const coordinates = location?.coordinates;
  return (
    <>
      <View style={S.stack}>
        <View style={S.row}>
          <Text style={styles.group}>{profile.bloodGroup || '—'}</Text>
          <Text style={[S.title, S.flex]}>{profile.name}</Text>
        </View>
        <Badge
          label={verificationStatus}
          color={verificationStatus === 'Verified' ? c.green : c.amber}
        />
        <View>
          <Text style={S.body}>{profile.phone}</Text>
          {!!profile.email && <Text style={S.body}>{profile.email}</Text>}
        </View>
        <View style={S.row}>
          <MapPin color={c.muted} size={20} />
          <View style={S.flex}>
            <Text style={S.small}>Registered location for matching</Text>
            <Text style={S.body}>
              {coordinates &&
              coordinates.length === 2 &&
              coordinates.every(Number.isFinite)
                ? coordinates[1].toFixed(4) + ', ' + coordinates[0].toFixed(4)
                : 'No location saved'}
            </Text>
          </View>
        </View>
      </View>
      {metrics && (
        <View style={S.panel}>
          <Text style={S.heading}>Response history</Text>
          {[
            ['Reliability', metrics.reliabilityScore + '%'],
            ['Requests accepted', metrics.requestsAccepted],
            ['Alerts answered', metrics.pingsResponded],
            [
              'Average response',
              metrics.pingsResponded
                ? metrics.avgResponseTimeSeconds + ' sec'
                : '—',
            ],
          ].map(([name, value]) => (
            <View key={name} style={S.row}>
              <Text style={[S.body, S.flex]}>{name}</Text>
              <Text style={S.heading}>{value}</Text>
            </View>
          ))}
          <Text style={S.small}>
            LifeLink records accepted requests. Completed donations are not
            reported.
          </Text>
        </View>
      )}
      <NotificationSettings />
    </>
  );
}

export default function Donor({ tab }: { tab: number }) {
  const { user, profile, profileError, connected, api, refreshProfile } =
    useGrid();
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [changing, setChanging] = useState(false);
  const [override, setOverride] = useState<boolean | 'unknown'>();
  const [limit, setLimit] = useState(10);
  const changingRef = useRef(false);
  const onOutcome = useCallback((result: DonorAlert['status']) => {
    if (result === 'Accepted') setOverride(false);
    if (result === 'Unconfirmed') setOverride('unknown');
  }, []);
  const {
    alerts,
    current,
    queued,
    select,
    accept,
    decline,
    sending,
    storageError,
  } = useDonorAlerts(onOutcome);
  useEffect(() => setOverride(undefined), [profile]);

  const verified = profile?.verificationStatus === 'Verified';
  const availability = override ?? profile?.isAvailable;
  const available = availability === true;
  const checking = typeof availability !== 'boolean';
  const blocked = !connected
    ? 'Reconnect to accept requests.'
    : sending
    ? 'Waiting for your previous response.'
    : profileError && checking
    ? 'Refresh your profile on Home to confirm your availability.'
    : !profile || checking || changing
    ? 'Checking your availability…'
    : !verified
    ? 'Verification is required to accept requests.'
    : !available
    ? 'Switch to Available on Home to accept.'
    : undefined;
  const pending = alerts.filter(
    item =>
      item.status === 'Sending' ||
      (item.status === 'Unanswered' && recent(item)),
  );
  const latest = alerts.find(item => !pending.includes(item));
  const [, redraw] = useState(0);
  const roundEnd = Math.min(
    ...pending
      .filter(item => item.status === 'Unanswered')
      .map(item => item.received + item.timeConstraintMinutes * 60000),
  );
  useEffect(() => {
    if (!Number.isFinite(roundEnd)) return;
    const timer = setTimeout(
      () => redraw(t => t + 1),
      Math.max(0, roundEnd - Date.now() + 10),
    );
    return () => clearTimeout(timer);
  }, [roundEnd]);

  async function refresh() {
    setRefreshing(true);
    setError('');
    try {
      await refreshProfile();
    } finally {
      setRefreshing(false);
    }
  }
  async function toggle(desired: boolean) {
    if (!verified || checking || changingRef.current || sending) return;
    changingRef.current = true;
    setChanging(true);
    setError('');
    try {
      // Another signed-in device can change this flag without a socket event.
      // Avoid reversing an already-completed change on a stale dashboard.
      const latestProfile = await api<{ isAvailable: boolean }>(
        '/donor/profile',
      );
      if (latestProfile.isAvailable === desired) {
        setOverride(desired);
        return;
      }
      const result = await api<{ isAvailable: boolean }>(
        '/donor/availability',
        'PUT',
      );
      setOverride(result.isAvailable);
    } catch (e) {
      setOverride('unknown');
      setError(message(e));
    } finally {
      // The endpoint toggles state. Resolve a lost response with a GET, never another PUT.
      await refreshProfile();
      changingRef.current = false;
      setChanging(false);
    }
  }

  function row(item: DonorAlert) {
    return (
      <AlertRow
        key={item.requestId}
        alert={item}
        open={() => select(item.requestId)}
      />
    );
  }
  return (
    <>
      <Page key={tab} refreshing={refreshing} onRefresh={refresh}>
        {tab === 0 && (
          <>
            <View style={S.row}>
              <Text style={[S.title, S.flex]}>{user.name}</Text>
              {!!profile?.bloodGroup && (
                <Badge label={profile.bloodGroup + ' donor'} color={c.red} />
              )}
            </View>
            <View style={S.panel}>
              <View style={S.row}>
                <View style={S.flex}>
                  <Text style={S.small}>Your availability</Text>
                  <Text
                    style={[S.heading, available && styles.active]}
                    accessibilityLiveRegion="polite"
                  >
                    {checking && profileError
                      ? 'Unknown'
                      : checking
                      ? 'Checking…'
                      : available
                      ? 'Available'
                      : 'Unavailable'}
                  </Text>
                </View>
                {changing ? (
                  <ActivityIndicator color={c.green} />
                ) : (
                  <Switch
                    accessibilityLabel="Available for emergency requests"
                    style={styles.toggle}
                    disabled={!verified || checking || sending}
                    value={available}
                    onValueChange={toggle}
                    trackColor={{ true: c.green, false: c.border }}
                    thumbColor={c.text}
                  />
                )}
              </View>
              {profile && !verified && (
                <Notice
                  tone="warning"
                  text={
                    profile.verificationStatus === 'Pending Document'
                      ? 'Your document is under review. You can receive requests after approval.'
                      : 'Visit a participating hospital for blood group verification before switching on availability.'
                  }
                />
              )}
              {verified && !profile?.location?.coordinates?.length && (
                <Notice
                  tone="warning"
                  text="No registered location. Nearby matching needs a saved location."
                />
              )}
              {!!error && (
                <Notice text={error} tone="error" onRetry={refresh} />
              )}
              {available && <NotificationSettings />}
            </View>
            <View style={S.stack}>
              <Text style={S.heading}>Nearby requests</Text>
              {pending.length ? (
                pending.map(row)
              ) : (
                <View style={S.row}>
                  <Radio size={24} color={c.muted} />
                  <Text style={[S.small, S.flex]}>
                    {!connected
                      ? 'Waiting for a connection.'
                      : available
                      ? 'No new requests received.'
                      : 'Requests appear here when you’re available.'}
                  </Text>
                </View>
              )}
            </View>
            {latest && (
              <View style={S.stack}>
                <Text style={S.heading}>Last alert</Text>
                {row(latest)}
              </View>
            )}
          </>
        )}
        {tab === 1 && (
          <>
            <Text style={S.title}>Alert history</Text>
            <Text style={S.small}>
              Recent alerts received on this device. Declining only dismisses an
              alert here.
            </Text>
            {storageError && (
              <Notice
                tone="warning"
                text="Device history is unavailable. New alerts may only appear during this session."
              />
            )}
            {!alerts.length && (
              <Text style={S.body}>No alerts received yet.</Text>
            )}
            <View>{alerts.slice(0, limit).map(row)}</View>
            {alerts.length > limit && (
              <Button
                label="Show earlier alerts"
                variant="secondary"
                onPress={() => setLimit(limit + 10)}
              />
            )}
          </>
        )}
        {tab === 2 && <DonorProfile />}
      </Page>
      {current && (
        <ResponseSheet
          key={current.requestId}
          alert={current}
          more={queued > 0}
          blocked={blocked}
          close={() => select(undefined)}
          accept={() => {
            if (!blocked && !changingRef.current) accept(current);
          }}
          decline={() => decline(current)}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  shade: { flex: 1, backgroundColor: '#000000A8' },
  bottom: { flexGrow: 1, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: c.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingTop: 24,
  },
  required: {
    fontSize: 60,
    lineHeight: 68,
    fontWeight: '800',
    color: c.red,
    letterSpacing: -2,
  },
  group: {
    fontWeight: '700',
    fontSize: 20,
    color: c.red,
    textAlign: 'center',
    minWidth: 54,
    paddingHorizontal: 5,
    paddingVertical: 12,
    backgroundColor: c.red + '15',
    borderRadius: 14,
    overflow: 'hidden',
  },
  item: {
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: c.border,
  },
  active: { color: c.green },
  toggle: { minHeight: 48, minWidth: 56 },
});
