import { useEffect, useState } from 'react';
import { readSecure, writeSecure } from './device';
import type { HospitalRequest } from './hospitalRequests';

type Receipt = Pick<
  HospitalRequest,
  '_id' | 'status' | 'bloodGroupRequired' | 'urgency'
> & {
  recordedAt: string;
};

const limit = 20;
let writes = Promise.resolve();

// The server returns only five requests and has no lookup by ID. Never use a
// saved receipt to enable a live action or infer a current match.
export function useRequestHistory(hospital: string, rows: HospitalRequest[]) {
  const key = 'requests.' + hospital;
  const [history, setHistory] = useState<Receipt[]>();
  const [storageError, setStorageError] = useState(false);

  useEffect(() => {
    let active = true;
    writes
      .then(() => readSecure(key))
      .then(value => {
        if (!active) return;
        const saved: Receipt[] = value ? JSON.parse(value) : [];
        setHistory(saved.slice(0, limit));
      })
      .catch(() => {
        // Keep an unreadable history intact for a later sign-in.
        if (active) setStorageError(true);
      });
    return () => {
      active = false;
    };
  }, [key]);

  useEffect(() => {
    if (!history || !rows.length) return;
    const previous = new Map(history.map(item => [item._id, item]));
    const updates: Receipt[] = [];
    for (const { _id, status, bloodGroupRequired, urgency } of rows) {
      const old = previous.get(_id);
      const group = bloodGroupRequired ?? old?.bloodGroupRequired;
      const priority = urgency ?? old?.urgency;
      if (
        old?.status === status &&
        old.bloodGroupRequired === group &&
        old.urgency === priority
      )
        continue;
      // Exclude donor IDs, contact details, units notes and notification lists.
      updates.push({
        _id,
        status,
        bloodGroupRequired: group,
        urgency: priority,
        recordedAt: new Date().toISOString(),
      });
      previous.delete(_id);
    }
    if (!updates.length) return;
    const next = [...updates, ...previous.values()].slice(0, limit);
    setHistory(next);
    writes = writes
      .then(() => writeSecure(key, JSON.stringify(next)))
      .then(() => setStorageError(false))
      .catch(() => setStorageError(true));
  }, [history, key, rows]);

  const live = new Set(rows.map(row => row._id));
  return {
    saved: history?.filter(row => !live.has(row._id)) ?? [],
    storageError,
  };
}
