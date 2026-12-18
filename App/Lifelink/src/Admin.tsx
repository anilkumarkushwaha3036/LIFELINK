import React, { useEffect, useReducer, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { ArrowDown, Check, FileText, Radio, Send } from './icons';
import { message, openReport, useGrid, type Profile } from './runtime';
import { Badge, Button, colors, GROUPS, Notice, Page, S } from './ui';

type Hospital = { _id: string; name: string };
type GridStats = {
  stats: {
    activeEmergencies: number;
    totalRequests: number;
    totalDonors: number;
    totalHospitals: number;
  };
  activityStream: {
    _id: string;
    hospitalId: Hospital | null;
    bloodGroupRequired: string;
    urgency: string;
    status: string;
    currentRadiusKm: number;
    createdAt: string;
  }[];
  supplyStats: { _id: string | null; donorCount: number }[];
  demandTrends: { _id: string; totalRequests: number }[];
  hospitalActivity: { _id: Hospital | null; count: number }[];
};
type Applicant = Profile & { verificationDocument?: string };
type Proposal = {
  fromHospitalId: string;
  fromHospital: string;
  toHospitalId: string;
  toHospital: string;
  bloodGroup: string;
  units: number;
};
type Receipt = { _id: string; status: string; createdAt: string };

const statsPath = '/admin/grid-stats';

// The stream is only a change signal. Read fresh server snapshots, including
// after foregrounding, and never replace a newer result with an older one.
function useAdminFeed<T>(path: string) {
  const { api, revision, socket } = useGrid();
  const [data, setData] = useState<T>();
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [version, reload] = useReducer(n => n + 1, 0);
  useEffect(() => {
    let current = true;
    let loading = false;
    let queued = false;
    let signal: ReturnType<typeof setTimeout> | undefined;

    // Batch rapid radius changes. A slow HTTP response can still render while
    // another activity event waits for one follow-up request.
    function onActivity() {
      if (!signal) {
        signal = setTimeout(() => {
          signal = undefined;
          load();
        }, 350);
      }
    }

    async function load() {
      if (loading) {
        queued = true;
        return;
      }
      loading = true;
      try {
        if (AppState.currentState === 'background') {
          return;
        }
        const result = await api<T>(path);
        if (current) {
          setData(result);
          setError('');
        }
      } catch (e) {
        if (current) {
          setError(message(e));
        }
      } finally {
        loading = false;
        if (current) {
          setRefreshing(false);
          if (queued) {
            queued = false;
            onActivity();
          }
        }
      }
    }
    load();
    const poll = setInterval(load, 15000);
    if (path === statsPath) {
      socket.on('grid_activity', onActivity);
    }
    return () => {
      current = false;
      clearInterval(poll);
      clearTimeout(signal);
      if (path === statsPath) {
        socket.off('grid_activity', onActivity);
      }
    };
  }, [api, path, revision, socket, version]);
  const onRefresh = () => {
    setRefreshing(true);
    reload();
  };
  const status = error ? (
    <Notice
      text={data ? `Showing earlier data. ${error}` : error}
      tone="error"
      onRetry={onRefresh}
    />
  ) : !data ? (
    <ActivityIndicator color={colors.red} accessibilityLabel="Loading" />
  ) : null;
  return { data, error, status, refreshing, onRefresh };
}

function Switcher({
  labels,
  selected,
  select,
}: {
  labels: string[];
  selected: number;
  select: (index: number) => void;
}) {
  return (
    <View style={styles.choices}>
      {labels.map((label, i) => (
        <Pressable
          key={i}
          accessibilityRole="tab"
          accessibilityState={{ selected: selected === i }}
          onPress={() => select(i)}
          style={[styles.choice, selected === i && styles.chosen]}
        >
          <Text
            style={[S.label, styles.center, selected !== i && styles.muted]}
          >
            {label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

function when(iso: string) {
  const date = new Date(iso);
  return (
    date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) +
    ' · ' +
    date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
  );
}

function Activity({ items }: { items: GridStats['activityStream'] }) {
  return (
    <View>
      <Text style={S.heading}>Latest requests</Text>
      {!items.length && <Text style={S.body}>No requests yet.</Text>}
      {items.map(item => {
        const searching = item.status === 'Searching';
        const urgent = searching && item.urgency === 'Critical';
        const color =
          urgent || item.status === 'Failed'
            ? colors.red
            : searching
            ? colors.amber
            : colors.green;
        return (
          <View key={item._id} style={styles.listRow}>
            <View style={styles.line}>
              <Text style={styles.group}>{item.bloodGroupRequired}</Text>
              <Text style={[S.body, S.flex]}>
                {item.hospitalId?.name || 'Hospital unavailable'}
              </Text>
              <Badge color={color} label={item.status} />
            </View>
            <Text style={[S.small, urgent && styles.urgent]}>
              {item.urgency} · {item.currentRadiusKm} km radius ·{' '}
              {when(item.createdAt)}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

function Bar({
  value,
  max,
  color,
}: {
  value: number;
  max: number;
  color: string;
}) {
  return (
    <View style={[S.flex, styles.line]}>
      <View style={styles.track}>
        <View
          style={[
            styles.bar,
            { backgroundColor: color, width: `${(100 * value) / max}%` },
          ]}
        />
      </View>
      <Text style={S.body}>{value}</Text>
    </View>
  );
}

function Capacity({ data }: { data: GridStats }) {
  const groups = GROUPS.map(group => ({
    group,
    donors: data.supplyStats.find(s => s._id === group)?.donorCount ?? 0,
    requests: data.demandTrends.find(d => d._id === group)?.totalRequests ?? 0,
  }));
  const max = Math.max(1, ...groups.map(g => Math.max(g.donors, g.requests)));
  return (
    <>
      <View style={S.stack}>
        <Text style={S.heading}>Blood groups</Text>
        <View style={styles.line}>
          <Text style={styles.column}>Type</Text>
          <Text style={[S.small, S.flex]}>Verified donors</Text>
          <Text style={[S.small, S.flex]}>All requests</Text>
        </View>
        {groups.map(({ group, donors, requests }) => (
          <View
            key={group}
            style={styles.line}
            accessible
            accessibilityLabel={`${group}, ${donors} verified donors, ${requests} total requests`}
          >
            <Text style={styles.group}>{group}</Text>
            <Bar value={donors} max={max} color={colors.green} />
            <Bar value={requests} max={max} color={colors.blue} />
          </View>
        ))}
      </View>
      {data.hospitalActivity.length > 0 && (
        <View style={S.stack}>
          <Text style={S.heading}>Most requests by hospital</Text>
          {data.hospitalActivity.map(({ _id, count }, i) => (
            <View key={_id?._id ?? i} style={styles.line}>
              <Text style={[S.body, S.flex]}>
                {_id?.name || 'Hospital unavailable'}
              </Text>
              <Text style={S.label}>{count}</Text>
            </View>
          ))}
        </View>
      )}
    </>
  );
}

function Overview() {
  const [section, setSection] = useState(0);
  const { data, status, refreshing, onRefresh } =
    useAdminFeed<GridStats>(statsPath);
  return (
    <Page refreshing={refreshing} onRefresh={onRefresh}>
      {status}
      {data && (
        <>
          <View style={S.panel}>
            <View style={styles.line}>
              <Radio
                size={23}
                color={data.stats.activeEmergencies ? colors.red : colors.green}
              />
              <Text style={[S.title, S.flex]}>
                {data.stats.activeEmergencies} active{' '}
                {data.stats.activeEmergencies === 1 ? 'search' : 'searches'}
              </Text>
            </View>
            <View style={S.divider} />
            <View style={styles.line}>
              <View style={S.flex}>
                <Text style={S.heading}>{data.stats.totalRequests}</Text>
                <Text style={S.small}>All requests</Text>
              </View>
              <View style={S.flex}>
                <Text style={S.heading}>{data.stats.totalDonors}</Text>
                <Text style={S.small}>Verified donors</Text>
              </View>
              <View style={S.flex}>
                <Text style={S.heading}>{data.stats.totalHospitals}</Text>
                <Text style={S.small}>Verified hospitals</Text>
              </View>
            </View>
          </View>
          <Switcher
            labels={['Activity', 'Supply & demand']}
            selected={section}
            select={setSection}
          />
          {section === 0 ? (
            <Activity items={data.activityStream} />
          ) : (
            <Capacity data={data} />
          )}
        </>
      )}
    </Page>
  );
}

type Actions = {
  pending: string;
  run: (key: string, task: () => Promise<void>) => void;
};

function Verification({ pending, run }: Actions) {
  const { api } = useGrid();
  const [section, setSection] = useState(0);
  const [feedback, setFeedback] = useState('');
  const hospitals = useAdminFeed<Applicant[]>('/admin/pending-hospitals');
  const donors = useAdminFeed<Applicant[]>('/admin/pending-donors');
  const isHospital = section === 0;
  const queue = isHospital ? hospitals : donors;
  const role = isHospital ? 'hospital' : 'donor';

  function confirm(person: Applicant, approve: boolean) {
    const action = approve ? 'approve' : 'reject';
    const evidence = isHospital
      ? 'the hospital license'
      : 'the donor’s eligibility';
    const detail = approve
      ? `Confirm you have checked ${evidence} and want to activate this account.`
      : 'This permanently deletes the account. It cannot be restored.';
    Alert.alert(`${approve ? 'Approve' : 'Reject'} ${person.name}?`, detail, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: approve ? 'Approve' : 'Delete account',
        style: approve ? 'default' : 'destructive',
        onPress: () =>
          run(`${action}/${person._id}`, async () => {
            setFeedback('');
            try {
              // A hospital or another admin may already have approved this user.
              // DELETE on the server does not itself check for pending status.
              if (!approve) {
                const latest = await api<Applicant[]>(
                  `/admin/pending-${role}s`,
                );
                if (!latest.some(item => item._id === person._id)) {
                  Alert.alert(
                    'Queue changed',
                    'This registration is no longer pending.',
                  );
                  return;
                }
              }
              const result = await api<{ message: string }>(
                `/admin/${action}-${role}/${person._id}`,
                approve ? 'PUT' : 'DELETE',
              );
              setFeedback(result.message);
            } catch (e) {
              Alert.alert('Could not confirm the change', message(e));
            } finally {
              queue.onRefresh();
            }
          }),
      },
    ]);
  }

  return (
    <FlatList
      key={role}
      style={S.flex}
      contentContainerStyle={S.content}
      refreshing={queue.refreshing}
      onRefresh={queue.onRefresh}
      data={queue.data}
      keyExtractor={item => item._id}
      initialNumToRender={5}
      ListHeaderComponent={
        <View style={S.stack}>
          <Text style={S.title}>Verification</Text>
          <Switcher
            labels={[
              `Hospitals (${hospitals.data?.length ?? '…'})`,
              `Donors (${donors.data?.length ?? '…'})`,
            ]}
            selected={section}
            select={index => {
              setFeedback('');
              setSection(index);
            }}
          />
          {!!feedback && <Notice text={feedback} tone="success" />}
          {queue.status}
        </View>
      }
      ListEmptyComponent={
        queue.data && !queue.error ? (
          <Text style={S.body}>No pending {role} registrations.</Text>
        ) : undefined
      }
      renderItem={({ item }) => {
        const coords = item.location?.coordinates;
        const document = item.verificationDocument;
        const disabled = !!pending || !!queue.error || queue.refreshing;
        return (
          <View style={S.stack}>
            <Text style={S.heading}>{item.name}</Text>
            <Text style={S.body}>{item.phone}</Text>
            {isHospital ? (
              <>
                <Text style={S.body}>License · {item.hospitalLicense}</Text>
                <Text style={S.small}>
                  {coords?.length === 2
                    ? `Latitude ${coords[1].toFixed(
                        5,
                      )} · Longitude ${coords[0].toFixed(5)}`
                    : 'Location unavailable'}
                </Text>
              </>
            ) : (
              <>
                <Text style={S.body}>
                  {item.bloodGroup || 'Group unavailable'} ·{' '}
                  {item.verificationMethod === 'Offline'
                    ? 'In-person verification'
                    : item.verificationMethod === 'Upload'
                    ? 'Document review'
                    : 'No method provided'}
                </Text>
                {document && (
                  <Button
                    label="View report"
                    icon={FileText}
                    variant="secondary"
                    onPress={() => openReport(document)}
                  />
                )}
              </>
            )}
            <View style={styles.line}>
              <Button
                label="Reject"
                style={S.flex}
                variant="quiet"
                disabled={disabled}
                loading={pending === `reject/${item._id}`}
                onPress={() => confirm(item, false)}
              />
              <Button
                label="Approve"
                icon={Check}
                style={S.flex}
                disabled={disabled}
                loading={pending === `approve/${item._id}`}
                onPress={() => confirm(item, true)}
              />
            </View>
            <View style={S.divider} />
          </View>
        );
      }}
    />
  );
}

// The backend may return the same preset on every refresh. Match the actual
// route and quantity, not the suggestion ID which is reused for all proposals.
function routeKey(item: Proposal) {
  return [
    item.fromHospitalId,
    item.toHospitalId,
    item.bloodGroup,
    item.units,
  ].join('/');
}

type Sent = { proposal: Proposal; receipt: Receipt };

function Transfers({
  pending,
  run,
  sent,
  record,
}: Actions & {
  sent: Sent[];
  record: (result: Sent) => void;
}) {
  const { api } = useGrid();
  const { data, error, status, refreshing, onRefresh } = useAdminFeed<
    Proposal[]
  >('/admin/bridge-suggestions');
  const available = data?.filter(
    item => !sent.some(s => routeKey(s.proposal) === routeKey(item)),
  );

  function confirm(item: Proposal) {
    const {
      fromHospitalId,
      toHospitalId,
      fromHospital,
      toHospital,
      bloodGroup,
      units,
    } = item;
    Alert.alert(
      'Request a transfer?',
      `${units} units of ${bloodGroup} from ${fromHospital} to ${toHospital}. Confirm both hospitals have checked stock and need, and no request is pending.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Send request',
          onPress: () =>
            run(routeKey(item), async () => {
              try {
                const receipt = await api<Receipt>(
                  '/admin/create-bridge',
                  'POST',
                  {
                    fromHospId: fromHospitalId,
                    toHospId: toHospitalId,
                    bloodGroup,
                    units,
                  },
                );
                record({ proposal: item, receipt });
              } catch (e) {
                Alert.alert(
                  'Transfer unconfirmed',
                  `${message(
                    e,
                  )} Check with both hospitals before trying again.`,
                );
              }
            }),
        },
      ],
    );
  }

  return (
    <Page refreshing={refreshing} onRefresh={onRefresh}>
      <Text style={S.title}>Blood transfers</Text>
      {status}
      {available?.length === 0 && !error && !sent.length && (
        <Text style={S.body}>No hospital pairs suggested.</Text>
      )}
      {available?.map(item => (
        <View key={routeKey(item)} style={S.panel}>
          <Text style={S.heading}>
            {item.bloodGroup} · {item.units} units
          </Text>
          <Text style={S.small}>Suggested route</Text>
          <Text style={S.body}>{item.fromHospital}</Text>
          <ArrowDown color={colors.muted} size={19} />
          <Text style={S.body}>{item.toHospital}</Text>
          <Notice
            tone="warning"
            text="Preset proposal. Confirm the need and available stock directly with both hospitals."
          />
          <Button
            label="Request transfer"
            icon={Send}
            onPress={() => confirm(item)}
            loading={pending === routeKey(item)}
            disabled={!!pending || !!error || refreshing}
          />
        </View>
      ))}
      {!!sent.length && <Text style={S.heading}>Requested this session</Text>}
      {sent.map(({ proposal, receipt }) => (
        <View key={receipt._id} style={S.stack}>
          <Text style={S.label}>
            {proposal.bloodGroup} · {proposal.units} units
          </Text>
          <Text style={S.body}>
            {proposal.fromHospital} → {proposal.toHospital}
          </Text>
          <Text style={S.small}>
            {when(receipt.createdAt)} · {receipt.status} at submission
          </Text>
          <Text style={S.small} selectable>
            Reference · {receipt._id}
          </Text>
        </View>
      ))}
    </Page>
  );
}

export default function Admin({ tab }: { tab: number }) {
  const [sent, setSent] = useState<Sent[]>([]);
  const [pending, setPending] = useState('');
  const locked = useRef(false);
  const run = async (key: string, task: () => Promise<void>) => {
    if (locked.current) {
      return;
    }
    locked.current = true;
    setPending(key);
    try {
      await task();
    } finally {
      locked.current = false;
      setPending('');
    }
  };

  if (tab === 1) {
    return <Verification pending={pending} run={run} />;
  }
  if (tab === 2) {
    return (
      <Transfers
        pending={pending}
        run={run}
        sent={sent}
        record={entry => setSent(previous => [entry, ...previous])}
      />
    );
  }
  return <Overview />;
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  listRow: {
    gap: 6,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  group: { width: 44, color: colors.text, fontSize: 17, fontWeight: '700' },
  column: { width: 44, color: colors.muted, fontSize: 13 },
  track: {
    flex: 1,
    backgroundColor: colors.raised,
    height: 7,
    borderRadius: 4,
  },
  bar: { height: 7, borderRadius: 4 },
  choices: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 3,
  },
  choice: {
    flex: 1,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 13,
    padding: 6,
  },
  chosen: { backgroundColor: colors.raised },
  center: { textAlign: 'center' },
  muted: { color: colors.muted },
  urgent: { color: colors.red },
});
