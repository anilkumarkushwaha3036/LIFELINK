import { useCallback, useEffect, useRef, useState } from 'react';
import { alertDonor, loadHistory, saveHistory } from './device';
import { useGrid } from './runtime';

type Ping = {
  requestId: string;
  bloodGroup: string;
  donorBloodGroup: string;
  distanceStr: string;
  timeConstraintMinutes: number;
  escalationLevel: number;
};

type Outcome = 'Accepted' | 'Unavailable' | 'Unconfirmed';
export type DonorAlert = Ping & {
  received: number;
  status: 'Unanswered' | 'Sending' | 'Declined' | Outcome;
};

const historyLimit = 40;
const acknowledgementWait = 15000;

// PulseEngine sends a duration for this round only. A previous round
// can still accept a response while the server searches a larger area.
export function recent(alert: DonorAlert) {
  return Date.now() < alert.received + alert.timeConstraintMinutes * 60000;
}

function restore(json: string | null): DonorAlert[] {
  if (!json) return [];
  const saved: DonorAlert[] = JSON.parse(json);
  return saved
    .slice(0, historyLimit)
    .map(alert =>
      alert.status === 'Sending' ? { ...alert, status: 'Unconfirmed' } : alert,
    );
}

// Preserve write order even if the user signs out and back in quickly.
let historyWrites = Promise.resolve();

export function useDonorAlerts(onOutcome: (outcome: Outcome) => void) {
  const { user, socket, profile, refreshProfile } = useGrid();
  const [alerts, setAlerts] = useState<DonorAlert[]>([]);
  const [queue, setQueue] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [storageError, setStorageError] = useState(false);
  const seen = useRef(new Set<string>());
  const pending = useRef<{
    id: string;
    timer: ReturnType<typeof setTimeout>;
  } | null>(null);

  useEffect(() => {
    let active = true;
    historyWrites
      .then(() => loadHistory(user._id))
      .then(restore)
      .then(saved => {
        if (!active) return;
        const previous = new Map(saved.map(item => [item.requestId, item]));
        saved.forEach(item => seen.current.add(item.requestId));
        // A live ping may have arrived while secure storage was opening.
        setAlerts(live => {
          const liveIds = new Set(live.map(item => item.requestId));
          return [
            ...live.map(item =>
              item.status === 'Unanswered'
                ? previous.get(item.requestId) ?? item
                : item,
            ),
            ...saved.filter(item => !liveIds.has(item.requestId)),
          ].slice(0, historyLimit);
        });
        const waiting = saved
          .filter(item => item.status === 'Unanswered' && recent(item))
          .map(item => item.requestId);
        if (waiting.length)
          setQueue(ids =>
            [...new Set([...ids, ...waiting])].slice(0, historyLimit),
          );
        setLoaded(true);
      })
      .catch(() => {
        // Do not overwrite an unreadable history with partial session data.
        if (active) setStorageError(true);
      });
    return () => {
      active = false;
    };
  }, [user._id]);

  useEffect(() => {
    if (!loaded || !alerts.length) return;
    historyWrites = historyWrites
      .then(() => saveHistory(user._id, JSON.stringify(alerts)))
      .catch(() => setStorageError(true));
  }, [alerts, loaded, user._id]);

  const updateStatus = useCallback(
    (id: string, status: DonorAlert['status']) => {
      setAlerts(list =>
        list.map(alert =>
          alert.requestId === id ? { ...alert, status } : alert,
        ),
      );
    },
    [],
  );

  // The two acknowledgements have no request ID. Allow only one in-flight
  // response per socket and never turn an ambiguous outcome into a retry.
  const settle = useCallback(
    (status: Outcome) => {
      const attempt = pending.current;
      if (!attempt) return;
      clearTimeout(attempt.timer);
      pending.current = null;
      updateStatus(attempt.id, status);
      onOutcome(status);
      refreshProfile();
    },
    [onOutcome, refreshProfile, updateStatus],
  );

  useEffect(() => {
    function receive(ping: Ping) {
      if (!ping?.requestId || seen.current.has(ping.requestId)) return;
      seen.current.add(ping.requestId);
      if (seen.current.size > historyLimit * 2) {
        seen.current.delete(Array.from(seen.current)[0]);
      }
      const item: DonorAlert = {
        ...ping,
        received: Date.now(),
        status: 'Unanswered',
      };
      setAlerts(list => [item, ...list].slice(0, historyLimit));
      setQueue(ids => [...ids, item.requestId].slice(-historyLimit));
      alertDonor(item.requestId);
      if (!profile?.isAvailable) refreshProfile();
    }
    const accepted = () => settle('Accepted');
    const failed = () => settle('Unavailable');
    const interrupted = () => settle('Unconfirmed');
    const verified = () => {
      refreshProfile();
    };
    socket.on('emergency_override_alert', receive);
    socket.on('emergency_accepted_success', accepted);
    socket.on('emergency_accepted_failed', failed);
    socket.on('donor_status_updated', verified);
    socket.on('disconnect', interrupted);
    return () => {
      socket.off('emergency_override_alert', receive);
      socket.off('emergency_accepted_success', accepted);
      socket.off('emergency_accepted_failed', failed);
      socket.off('donor_status_updated', verified);
      socket.off('disconnect', interrupted);
    };
  }, [socket, settle, profile?.isAvailable, refreshProfile]);

  useEffect(
    () => () => {
      if (pending.current) clearTimeout(pending.current.timer);
    },
    [],
  );

  function accept(alert: DonorAlert) {
    if (pending.current || !socket.connected || alert.status !== 'Unanswered')
      return;
    const timer = setTimeout(() => {
      settle('Unconfirmed');
      // Drop any late acknowledgement before accepting another request.
      socket.disconnect().connect();
    }, acknowledgementWait);
    pending.current = { id: alert.requestId, timer };
    updateStatus(alert.requestId, 'Sending');
    socket.emit('accept_emergency', {
      requestId: alert.requestId,
      donorId: user._id,
      timeTaken: Math.max(0, Math.round((Date.now() - alert.received) / 1000)),
    });
  }

  return {
    alerts,
    current: alerts.find(alert => alert.requestId === queue[0]),
    queued: queue.length - 1,
    sending: alerts.some(alert => alert.status === 'Sending'),
    select: (id?: string) => setQueue(ids => (id ? [id] : ids.slice(1))),
    accept,
    decline: (alert: DonorAlert) => {
      if (
        alert.status === 'Unanswered' &&
        pending.current?.id !== alert.requestId
      ) {
        updateStatus(alert.requestId, 'Declined');
      }
    },
    storageError,
  };
}
