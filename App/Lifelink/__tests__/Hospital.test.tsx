import React from 'react';
import { Alert, Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import Hospital from '../src/Hospital';
import { Badge, Button, Field, GroupPicker, Notice, Page } from '../src/ui';
import { alertHospital, readSecure, writeSecure } from '../src/device';
import {
  reconcileRequests,
  recordRequest,
  type HospitalRequest,
} from '../src/hospitalRequests';

const mockApi = jest.fn();
const mockLocation = { coordinates: [77, 11] };
const mockSocket = {
  on: jest.fn(),
  off: jest.fn(),
  connected: true,
  emit: jest.fn(),
};
jest.mock('../src/runtime', () => ({
  useGrid: () => ({
    api: mockApi,
    user: { _id: 'hospital', name: 'Hospital' },
    profile: { location: mockLocation },
    socket: mockSocket,
    connected: true,
    revision: 0,
  }),
  message: (error: Error) => error.message,
}));
jest.mock('../src/device', () => ({
  notificationsEnabled: jest.fn().mockResolvedValue(true),
  alertHospital: jest.fn(),
  clearAlert: jest.fn(),
  readSecure: jest.fn().mockResolvedValue(null),
  writeSecure: jest.fn().mockResolvedValue(undefined),
}));

const search: HospitalRequest = {
  _id: 'case1',
  bloodGroupRequired: 'A-',
  urgency: 'High',
  status: 'Searching',
  currentRadiusKm: 3,
  notifiedDonors: [],
};
const stats = { totalDonorsNearby: 2, recentRequests: [search] };
const match = {
  requestId: search._id,
  donorId: 'person',
  name: 'Donor',
  phone: '123',
  bloodGroup: 'O-',
  timeTaken: 7,
};

describe('hospital workflow', () => {
  let view: ReactTestRenderer;
  let dialog: jest.SpiedFunction<typeof Alert.alert>;
  beforeEach(() => {
    jest.clearAllMocks();
    mockApi.mockReset();
    mockLocation.coordinates = [77, 11];
    dialog = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    jest.useFakeTimers();
  });
  afterEach(async () => {
    await act(() => view.unmount());
    dialog.mockRestore();
    jest.useRealTimers();
  });

  async function show(tab = 0) {
    await act(async () => {
      view = create(<Hospital tab={tab} onResponse={jest.fn()} />);
    });
  }
  function button(label: string) {
    return view.root
      .findAllByType(Button)
      .find(node => node.props.label === label);
  }
  const listener = (name: string) =>
    mockSocket.on.mock.calls.find(([event]) => event === name)![1];

  test('a hospital without coordinates cannot start a search', async () => {
    mockLocation.coordinates = [];
    mockApi.mockResolvedValue(stats);
    await show();
    await act(async () => button('Create blood request')!.props.onPress());
    await act(async () =>
      view.root.findByType(GroupPicker).props.onChange('A-'),
    );
    const broadcast = button('Broadcast A- · High')!;
    expect(broadcast.props.disabled).toBe(true);
    await act(async () => broadcast.props.onPress());
    expect(mockApi.mock.calls.some(([, method]) => method === 'POST')).toBe(
      false,
    );
  });

  test('one broadcast per submission and units stay in the local note', async () => {
    mockApi
      .mockResolvedValueOnce({ ...stats, recentRequests: [] })
      .mockResolvedValueOnce(search);
    await show();
    await act(async () => button('Create blood request')!.props.onPress());
    expect(button('Broadcast request')?.props.disabled).toBe(true);
    await act(async () => {
      view.root.findByType(GroupPicker).props.onChange('A-');
      view.root.findByType(Field).props.onChangeText('4');
    });
    const submit = button('Broadcast A- · High')!.props.onPress;
    await act(async () => {
      await Promise.all([submit(), submit()]);
    });
    expect(
      mockApi.mock.calls.filter(([, method]) => method === 'POST'),
    ).toEqual([
      [
        '/hospital/request',
        'POST',
        { bloodGroupRequired: 'A-', urgency: 'High' },
      ],
    ]);
    expect(view.root.findByType(Badge).props.label).toBe('Searching');
  });

  test('coalesces pulse snapshots and waits for explicit arrival and server confirmation', async () => {
    mockApi.mockResolvedValue(stats);
    await show();
    await act(async () => {
      listener('pulse_update')({ radius: 10, level: 2 });
      listener('pulse_update')({ radius: 10, level: 2, notifiedCount: 1 });
      listener('match_found')(match);
      listener('match_found')(match);
      jest.advanceTimersByTime(500);
    });
    expect(mockApi).toHaveBeenCalledTimes(2);
    expect(alertHospital).toHaveBeenCalledTimes(1);
    expect(view.root.findByType(Badge).props.label).toBe('Matched');
    expect(button('Call 123')).toBeDefined();
    dialog.mockClear();
    await act(async () => button('Confirm arrival')!.props.onPress());
    expect(mockSocket.emit).not.toHaveBeenCalled();
    await act(async () => dialog.mock.calls[0][2]![1].onPress!());
    expect(mockSocket.emit).toHaveBeenCalledWith('confirm_match', {
      requestId: search._id,
    });
    expect(view.root.findByType(Badge).props.label).toBe('Matched');
    mockApi.mockResolvedValue({
      ...stats,
      recentRequests: [{ ...search, status: 'Fulfilled' }],
    });
    await act(async () => {
      jest.advanceTimersByTime(500);
    });
    expect(button('Confirm arrival')).toBeUndefined();
    expect(view.root.findAllByType(Badge)).toHaveLength(0);
  });

  test('retains live match details even if hospital stats fail', async () => {
    mockApi.mockRejectedValue(new Error('Cannot refresh'));
    await show();
    await act(async () => {
      listener('match_found')(match);
      jest.advanceTimersByTime(500);
    });
    expect(view.root.findByType(Notice).props.tone).toBe('error');
    expect(button('Call 123')).toBeDefined();
    expect(view.root.findByType(Badge).props.label).toBe('Matched');
    expect(button('Create blood request')).toBeDefined();
    const [key, json] = jest.mocked(writeSecure).mock.calls[0];
    expect(key).toBe('requests.hospital');
    expect(JSON.parse(json)).toEqual([
      {
        _id: match.requestId,
        status: 'Matched',
        recordedAt: expect.any(String),
      },
    ]);
  });

  test('saved request history is read-only until a server response replaces it', async () => {
    const saved = {
      _id: search._id,
      status: 'Matched',
      recordedAt: new Date().toISOString(),
    };
    jest.mocked(readSecure).mockResolvedValueOnce(JSON.stringify([saved]));
    mockApi.mockRejectedValueOnce(new Error('Cannot refresh'));
    await show(1);
    const archived = () =>
      view.root
        .findAllByType(Text)
        .some(n => n.props.children === 'Saved on this device');
    expect(archived()).toBe(true);
    expect(button('Confirm arrival')).toBeUndefined();
    expect(button('Call 123')).toBeUndefined();
    expect(writeSecure).not.toHaveBeenCalled();
    mockApi.mockResolvedValue({
      ...stats,
      recentRequests: [{ ...search, status: 'Fulfilled' }],
    });
    await act(async () => {
      await view.root.findByType(Notice).props.onRetry();
    });
    expect(archived()).toBe(false);
    expect(view.root.findByType(Badge).props.label).toBe('Fulfilled');
    expect(writeSecure).toHaveBeenCalledTimes(1);
    await act(async () => {
      view.root.findByType(Page).props.onRefresh();
    });
    expect(mockApi).toHaveBeenCalledTimes(3);
    expect(writeSecure).toHaveBeenCalledTimes(1);
  });

  test('an unreadable archive is never overwritten by a partial refresh', async () => {
    jest.mocked(readSecure).mockRejectedValueOnce(new Error('Locked'));
    mockApi.mockResolvedValue(stats);
    await show(1);
    expect(writeSecure).not.toHaveBeenCalled();
    expect(view.root.findByType(Notice).props.tone).toBe('warning');
    expect(view.root.findByType(Badge).props.label).toBe('Searching');
  });

  test('does not retry a broadcast with an unknown delivery outcome', async () => {
    mockApi
      .mockResolvedValueOnce(stats)
      .mockRejectedValueOnce(new Error('Timed out'));
    await show();
    await act(async () => button('Create blood request')!.props.onPress());
    await act(async () =>
      view.root.findByType(GroupPicker).props.onChange('A-'),
    );
    await act(async () => button('Broadcast A- · High')!.props.onPress());
    expect(button('Broadcast A- · High')).toBeUndefined();
    expect(button('Close form')).toBeDefined();
    expect(
      mockApi.mock.calls.filter(([, method]) => method === 'POST'),
    ).toHaveLength(1);
  });

  test('verification requires review and uses the hospital-only route', async () => {
    mockApi.mockImplementation(async path =>
      path === '/hospital/stats'
        ? stats
        : [{ _id: 'person', name: 'Donor', bloodGroup: 'A-' }],
    );
    await show(2);
    await act(async () => button('Verify')!.props.onPress());
    expect(mockApi.mock.calls.some(([, method]) => method === 'PUT')).toBe(
      false,
    );
    mockApi
      .mockResolvedValueOnce({ message: 'Verified' })
      .mockResolvedValue([]);
    await act(async () => dialog.mock.calls[0][2]![1].onPress!());
    expect(mockApi).toHaveBeenCalledWith(
      '/hospital/verify-donor/person',
      'PUT',
    );
    expect(button('Verify')).toBeUndefined();
  });
});

test('a late HTTP response cannot undo an earlier failed or matched event', () => {
  for (const status of ['Failed', 'Matched'] as const) {
    const early = recordRequest([], { _id: search._id, status });
    const rows = recordRequest(early, { ...search, unitsNote: 3 });
    expect(reconcileRequests(rows, [search])).toMatchObject([
      { status, unitsNote: 3, bloodGroupRequired: 'A-' },
    ]);
  }
});

test('an older match stays available but marked as outside the server history window', () => {
  const active = {
    ...search,
    status: 'Matched' as const,
    contact: match,
    arrivalSentAt: 1,
  };
  const rows = reconcileRequests([active], [], 20000);
  expect(rows).toMatchObject([
    { outsideHistory: true, contact: match, arrivalSentAt: 1 },
  ]);
  const [checked] = reconcileRequests(
    rows,
    [{ ...search, status: 'Matched' }],
    20001,
  );
  expect(checked.arrivalSentAt).toBeUndefined();
});
