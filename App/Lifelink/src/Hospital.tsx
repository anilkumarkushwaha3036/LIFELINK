import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  Linking,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { CheckCheck, Phone, Plus, Radar } from './icons';
import { alertHospital, clearAlert } from './device';
import { BroadcastSheet, HospitalSite, VerifyDonors } from './HospitalActions';
import {
  Bridge,
  HospitalRequest,
  Match,
  Pulse,
  reconcileRequests,
  recordRequest,
  Stats,
} from './hospitalRequests';
import { useGrid, message } from './runtime';
import { useRequestHistory } from './useRequestHistory';
import { Badge, Button, colors, Notice, Page, S } from './ui';

function shortId(id: string) {
  return '#' + id.slice(-6).toUpperCase();
}

function timestamp(date: string) {
  return new Date(date).toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function callDonor(phone: string) {
  const number = phone.replace(/[^+0-9]/g, '');
  if (!/^\+?\d+$/.test(number)) {
    Alert.alert('Check the number', phone);
    return;
  }
  Linking.openURL('tel:' + number).catch(() =>
    Alert.alert('Cannot open the phone app', phone),
  );
}

function SearchRange({ radius }: { radius: number }) {
  return (
    <View
      style={S.row}
      accessible
      accessibilityLabel={'Current search radius ' + radius + ' kilometres'}
    >
      {[3, 10, 25].map(km => (
        <View style={styles.range} key={km}>
          <View style={[styles.track, km <= radius && styles.reached]} />
          <Text style={km === radius ? S.label : S.small}>{km} km</Text>
        </View>
      ))}
    </View>
  );
}

const statusColors = {
  Searching: colors.amber,
  Matched: colors.green,
  Fulfilled: colors.blue,
  Failed: colors.red,
};

function RequestDetail({
  row,
  onConfirm,
  stale,
}: {
  row: HospitalRequest;
  onConfirm: () => void;
  stale: boolean;
}) {
  const { socket, connected } = useGrid();
  const {
    status,
    contact,
    bloodGroupRequired,
    notifiedDonors,
    currentRadiusKm,
  } = row;
  const pending = notifiedDonors?.filter(
    item => item.status === 'Pending',
  ).length;
  const rejected = notifiedDonors?.filter(
    item => item.status === 'Rejected',
  ).length;
  const request = shortId(row._id);

  function confirmArrival() {
    Alert.alert(
      'Mark ' + request + ' fulfilled?',
      'Confirm that ' +
        (contact?.name || 'the matched donor') +
        ' has arrived and this request is complete.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Mark fulfilled',
          onPress: () => {
            if (!socket.connected) {
              Alert.alert(
                'Connection lost',
                'Reconnect before confirming arrival.',
              );
              return;
            }
            socket.emit('confirm_match', { requestId: row._id });
            onConfirm();
          },
        },
      ],
    );
  }

  return (
    <View style={S.stack}>
      <View style={S.row}>
        <View style={S.flex}>
          <Text style={S.heading}>
            {bloodGroupRequired
              ? bloodGroupRequired + ' · ' + row.urgency
              : 'Request ' + request}
          </Text>
          {row.createdAt && (
            <Text style={S.small}>
              {timestamp(row.createdAt)} · {request}
            </Text>
          )}
        </View>
        <Badge label={status} color={statusColors[status]} />
      </View>
      {!!row.unitsNote && (
        <Text style={S.small}>
          Session note · {row.unitsNote}{' '}
          {row.unitsNote === 1 ? 'unit' : 'units'} needed
        </Text>
      )}
      {row.outsideHistory && (
        <Text style={S.small}>
          Last known status · outside the five most recent requests.
        </Text>
      )}
      {status === 'Searching' && !!currentRadiusKm && (
        <>
          <SearchRange radius={currentRadiusKm} />
          {notifiedDonors && (
            <Text style={S.small}>
              {notifiedDonors.length} notified · {pending} pending
              {rejected ? ' · ' + rejected + ' declined' : ''}
            </Text>
          )}
        </>
      )}
      {status === 'Matched' && (
        <>
          {contact ? (
            <View style={S.stack}>
              <Text style={S.body}>
                {contact.name} · {contact.bloodGroup} donor
                {Number.isFinite(contact.timeTaken)
                  ? ' · accepted in ' + contact.timeTaken + ' s'
                  : ''}
              </Text>
              {!!contact.phone && (
                <Button
                  label={'Call ' + contact.phone}
                  icon={Phone}
                  onPress={() => callDonor(contact.phone)}
                />
              )}
            </View>
          ) : (
            <Text style={S.body}>
              Donor{row.matchedDonor ? ' ' + shortId(row.matchedDonor) : ''}{' '}
              accepted. Contact details are only available in live alerts.
            </Text>
          )}
          {row.arrivalSentAt ? (
            <Notice
              text={
                stale || row.outsideHistory
                  ? 'Arrival recorded on this device. Server confirmation unavailable.'
                  : 'Waiting for the server to show fulfillment. Pull down to recheck.'
              }
            />
          ) : (
            <Button
              label="Confirm arrival"
              icon={CheckCheck}
              disabled={!connected}
              variant="secondary"
              onPress={confirmArrival}
            />
          )}
        </>
      )}
      <View style={S.divider} />
    </View>
  );
}

export default function Hospital({
  tab,
  onResponse,
}: {
  tab: number;
  onResponse: () => void;
}) {
  const { api, socket, revision, user } = useGrid();
  const [creating, setCreating] = useState(false);
  const [rows, setRows] = useState<HospitalRequest[]>([]);
  const { saved, storageError } = useRequestHistory(user._id, rows);
  const [nearby, setNearby] = useState<number>();
  const [pulse, setPulse] = useState<Pulse & { receivedAt: string }>();
  const [latestId, setLatestId] = useState('');
  const [bridges, setBridges] = useState<Bridge[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const sequence = useRef(0);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const seen = useRef(new Set<string>());

  const refresh = useCallback(async () => {
    const id = ++sequence.current;
    try {
      const stats = await api<Stats>('/hospital/stats');
      if (id === sequence.current) {
        setNearby(stats.totalDonorsNearby);
        setRows(current => reconcileRequests(current, stats.recentRequests));
        setError('');
      }
    } catch (e) {
      if (id === sequence.current) {
        setError('Could not refresh hospital data. ' + message(e));
      }
    } finally {
      if (id === sequence.current) {
        setRefreshing(false);
      }
    }
  }, [api]);

  // A burst can contain both radius and donor-count events per phase. None
  // identifies the request, so use the hospital snapshot for individual rows.
  const scheduleRefresh = useCallback(() => {
    ++sequence.current;
    if (!refreshTimer.current) {
      refreshTimer.current = setTimeout(() => {
        refreshTimer.current = undefined;
        refresh();
      }, 500);
    }
  }, [refresh]);

  useEffect(() => {
    refresh();
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') {
        refresh();
      }
    }, 30000);
    return () => {
      clearInterval(timer);
      clearTimeout(refreshTimer.current);
      refreshTimer.current = undefined;
    };
  }, [refresh, revision]);

  useEffect(() => {
    function first(key: string) {
      if (seen.current.has(key)) {
        return false;
      }
      seen.current.add(key);
      if (seen.current.size > 80) {
        seen.current.delete(Array.from(seen.current)[0]);
      }
      return true;
    }

    function onPulse(event: Pulse) {
      setPulse({ ...event, receivedAt: new Date().toISOString() });
      scheduleRefresh();
    }

    function outcome(id: string, contact?: Match) {
      const status = contact ? 'Matched' : 'Failed';
      if (!first(status + id)) {
        return;
      }
      setLatestId(id);
      setRows(current =>
        recordRequest(current, {
          _id: id,
          status,
          contact,
          matchedDonor: contact?.donorId,
        }),
      );
      scheduleRefresh();
      alertHospital(id);
      if (AppState.currentState === 'active') {
        Alert.alert(
          contact ? 'Donor matched' : 'No match found',
          (contact
            ? contact.name + ' (' + contact.bloodGroup + ') accepted '
            : 'Search ended for ') +
            shortId(id) +
            '.',
          [
            { text: 'Dismiss', style: 'cancel', onPress: () => clearAlert(id) },
            {
              text: 'View request',
              onPress: () => {
                clearAlert(id);
                setLatestId(id);
                setCreating(false);
                onResponse();
              },
            },
          ],
        );
      }
    }

    function matched(contact: Match) {
      outcome(contact.requestId, contact);
    }

    function failed(event: { requestId: string }) {
      outcome(event.requestId);
    }

    function transfer(bridge: Bridge) {
      if (!first('bridge' + bridge._id)) {
        return;
      }
      setBridges(current => [bridge, ...current].slice(0, 10));
      if (AppState.currentState === 'active') {
        Alert.alert(
          bridge.toHospitalId === user._id
            ? 'Incoming transfer'
            : 'Outgoing transfer',
          bridge.bloodGroup +
            ' · ' +
            bridge.units +
            ' units · ' +
            bridge.status,
          [
            { text: 'Dismiss', style: 'cancel' },
            {
              text: 'View',
              onPress: () => {
                setCreating(false);
                onResponse();
              },
            },
          ],
        );
      }
    }

    socket.on('pulse_update', onPulse);
    socket.on('match_found', matched);
    socket.on('request_failed', failed);
    socket.on('incoming_bridge', transfer);
    socket.on('outgoing_bridge', transfer);
    return () => {
      socket.off('pulse_update', onPulse);
      socket.off('match_found', matched);
      socket.off('request_failed', failed);
      socket.off('incoming_bridge', transfer);
      socket.off('outgoing_bridge', transfer);
    };
  }, [socket, scheduleRefresh, user._id, onResponse]);

  if (tab === 2) {
    return <VerifyDonors />;
  }
  const response = tab === 0;
  const active = rows
    .filter(row => row.status === 'Matched' || row.status === 'Searching')
    .sort((a, b) => Number(b._id === latestId) - Number(a._id === latestId));
  const requests = response ? active : rows;
  const last = rows.find(row => row._id === latestId);

  return (
    <Page
      key={tab}
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        refresh();
      }}
    >
      {response ? (
        <>
          <HospitalSite />
          <Button
            label="Create blood request"
            icon={Plus}
            onPress={() => setCreating(true)}
          />
          {last?.status === 'Failed' && (
            <Notice
              tone="warning"
              text={
                'No match found for ' +
                shortId(last._id) +
                (last.bloodGroupRequired ? ' · ' + last.bloodGroupRequired : '')
              }
            />
          )}
          {last?.status === 'Fulfilled' && (
            <Notice
              tone="success"
              text={'Request ' + shortId(last._id) + ' fulfilled.'}
            />
          )}
        </>
      ) : (
        <View style={S.stack}>
          <Text style={S.title}>Recent requests</Text>
          <Text style={S.small}>
            Latest five requests and active cases seen this session.
          </Text>
        </View>
      )}
      {!!error && <Notice tone="error" text={error} onRetry={refresh} />}
      {response && (!error || !!requests.length) && (
        <Text style={S.heading}>
          {error ? 'Last known requests' : 'Active requests'}
        </Text>
      )}
      {requests.length === 0 &&
        (response || !saved.length) &&
        !error &&
        (nearby === undefined ? (
          <ActivityIndicator color={colors.red} />
        ) : (
          <Text style={S.small}>
            {response
              ? 'No active requests in recent history.'
              : 'No requests found.'}
          </Text>
        ))}
      {requests.map(row => (
        <RequestDetail
          key={row._id}
          row={row}
          stale={!!error}
          onConfirm={() => {
            const arrivalSentAt = Date.now();
            setLatestId(row._id);
            setRows(current =>
              current.map(item =>
                item._id === row._id ? { ...item, arrivalSentAt } : item,
              ),
            );
            scheduleRefresh();
          }}
        />
      ))}
      {!response && storageError && (
        <Notice
          tone="warning"
          text="Could not access saved request history on this device."
        />
      )}
      {!response && saved.length > 0 && (
        <>
          <View style={S.stack}>
            <Text style={S.heading}>Saved on this device</Text>
            <Text style={S.small}>
              Last known statuses. Current status is unavailable.
            </Text>
          </View>
          {saved.map(item => (
            <View style={S.stack} key={item._id}>
              <Text style={S.body}>
                {[item.bloodGroupRequired, item.urgency, shortId(item._id)]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
              <Text style={S.small}>
                {item.status} as of {timestamp(item.recordedAt)}
              </Text>
              <View style={S.divider} />
            </View>
          ))}
        </>
      )}
      {response && (
        <>
          <View style={S.panel}>
            <View style={S.row}>
              <Radar size={22} color={colors.blue} />
              <Text style={S.heading}>Donor radar</Text>
            </View>
            <Text style={S.body}>
              {nearby === undefined
                ? 'Nearby count unavailable'
                : nearby +
                  ' verified ' +
                  (nearby === 1 ? 'donor' : 'donors') +
                  ' within 25 km'}
            </Text>
            {nearby !== undefined && (
              <Text style={S.small}>
                Includes unavailable donors and all blood groups.
              </Text>
            )}
            {pulse && (
              <>
                <View style={S.divider} />
                <Text style={S.label}>
                  Latest hospital scan · {pulse.radius} km
                </Text>
                <Text style={S.small}>
                  Received {timestamp(pulse.receivedAt)}
                </Text>
                <SearchRange radius={pulse.radius} />
                {pulse.notifiedCount !== undefined && (
                  <Text style={S.small}>
                    {pulse.notifiedCount} notified in this phase
                  </Text>
                )}
              </>
            )}
          </View>
          {bridges.length > 0 && (
            <Text style={S.heading}>Transfers this session</Text>
          )}
          {bridges.map(item => (
            <View style={S.stack} key={item._id}>
              <Text style={S.body}>
                {item.toHospitalId === user._id ? 'Incoming' : 'Outgoing'} ·{' '}
                {item.bloodGroup} · {item.units}{' '}
                {item.units === 1 ? 'unit' : 'units'}
              </Text>
              <Text selectable style={S.small}>
                {item.toHospitalId === user._id
                  ? 'From hospital ' + shortId(item.fromHospitalId)
                  : 'To hospital ' + shortId(item.toHospitalId)}
              </Text>
              <Text style={S.small}>
                {timestamp(item.createdAt)} · {item.status} ·{' '}
                {shortId(item._id)}
              </Text>
              <View style={S.divider} />
            </View>
          ))}
        </>
      )}
      {creating && (
        <BroadcastSheet
          close={() => setCreating(false)}
          onCreated={request => {
            setLatestId(request._id);
            setRows(current => recordRequest(current, request));
            setCreating(false);
            scheduleRefresh();
          }}
        />
      )}
    </Page>
  );
}

const styles = StyleSheet.create({
  range: { flex: 1, gap: 6 },
  track: { height: 5, borderRadius: 3, backgroundColor: colors.border },
  reached: { backgroundColor: colors.blue },
});
