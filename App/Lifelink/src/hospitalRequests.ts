export type Urgency = 'Normal' | 'High' | 'Critical';

export type Match = {
  requestId: string;
  donorId: string;
  name: string;
  phone: string;
  bloodGroup: string;
  timeTaken: number;
};

// A live outcome can arrive before the POST response or outside the five
// requests returned by /hospital/stats. In that case only its ID is known.
export type HospitalRequest = {
  _id: string;
  status: 'Searching' | 'Matched' | 'Fulfilled' | 'Failed';
  bloodGroupRequired?: string;
  urgency?: Urgency;
  currentRadiusKm?: number;
  escalationLevel?: number;
  createdAt?: string;
  notifiedDonors?: { status: 'Pending' | 'Accepted' | 'Rejected' }[];
  matchedDonor?: string;
  // The following fields are local to the signed-in session.
  contact?: Match;
  unitsNote?: number;
  outsideHistory?: boolean;
  arrivalSentAt?: number;
};

export type Stats = {
  totalDonorsNearby: number;
  recentRequests: HospitalRequest[];
};

export type Pulse = {
  radius: number;
  level: number;
  notifiedCount?: number;
};

export type Bridge = {
  _id: string;
  fromHospitalId: string;
  toHospitalId: string;
  bloodGroup: string;
  status: string;
  units: number;
  createdAt: string;
};

export function broadcastBody(group: string, urgency: Urgency) {
  return { bloodGroupRequired: group, urgency };
}

function merge(previous: HospitalRequest, update: HospitalRequest) {
  const row = { ...previous, ...update };
  // Never regress a socket outcome when an earlier HTTP snapshot arrives.
  if (
    previous.status === 'Fulfilled' ||
    (previous.status !== 'Searching' && update.status === 'Searching')
  ) {
    row.status = previous.status;
    row.matchedDonor = previous.matchedDonor;
  }
  return row;
}

export function recordRequest(
  rows: HospitalRequest[],
  update: HospitalRequest,
): HospitalRequest[] {
  const previous = rows.find(row => row._id === update._id);
  return [
    previous ? merge(previous, update) : update,
    ...rows.filter(row => row._id !== update._id),
  ].slice(0, 20);
}

export function reconcileRequests(
  rows: HospitalRequest[],
  recent: HospitalRequest[],
  now = Date.now(),
) {
  // Missing rows have no query-by-ID route. Keep active cases labelled as
  // last known, since absence from the newest five says nothing about status.
  const ids = new Set(recent.map(row => row._id));
  const live = rows
    .filter(
      row =>
        !ids.has(row._id) &&
        (row.status === 'Matched' || row.status === 'Searching'),
    )
    .map(row => ({ ...row, outsideHistory: true }));
  const updated = recent.map(row => {
    const previous = rows.find(item => item._id === row._id);
    const result = previous ? merge(previous, row) : { ...row };
    result.outsideHistory = false;
    // Never automatically repeat confirm_match. Allow a deliberate retry
    // only after a later snapshot still shows this request as Matched.
    if (result.arrivalSentAt && now - result.arrivalSentAt > 10000) {
      result.arrivalSentAt = undefined;
    }
    return result;
  });
  return [...updated, ...live].slice(0, 20);
}
