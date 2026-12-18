import React from 'react';
import { Switch, Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { alertDonor, loadHistory, saveHistory } from '../src/device';
import Donor from '../src/Donor';
import { Button } from '../src/ui';

const mockSocket = {
  connected: true,
  on: jest.fn(),
  off: jest.fn(),
  emit: jest.fn(),
  disconnect: jest.fn().mockReturnThis(),
  connect: jest.fn(),
};
const mockProfile = {
  name: 'Donor',
  bloodGroup: 'O-',
  isAvailable: true,
  verificationStatus: 'Verified',
  location: { coordinates: [77, 13] },
};
const mockRefresh = jest.fn();
const mockApi = jest.fn();
jest.mock('../src/runtime', () => ({
  useGrid: () => ({
    user: { _id: 'donor', name: 'Donor' },
    socket: mockSocket,
    connected: mockSocket.connected,
    profile: mockProfile,
    api: mockApi,
    refreshProfile: mockRefresh,
    revision: 0,
  }),
  message: (e: Error) => e.message,
}));
jest.mock('../src/device', () => ({
  alertDonor: jest.fn(),
  clearAlert: jest.fn(),
  notificationsEnabled: jest.fn().mockResolvedValue(true),
  loadHistory: jest.fn().mockResolvedValue(null),
  saveHistory: jest.fn().mockResolvedValue(undefined),
}));

const ping = {
  requestId: 'first',
  bloodGroup: 'AB+',
  donorBloodGroup: 'O-',
  distanceStr: '10km',
  escalationLevel: 2,
  timeConstraintMinutes: 2,
};
let screen: ReactTestRenderer;
async function render(tab = 0) {
  await act(async () => {
    screen = create(<Donor tab={tab} />);
  });
}
function receive(event: string, data?: unknown) {
  const [, listener] = mockSocket.on.mock.calls.find(
    ([name]) => name === event,
  )!;
  listener(data);
}
function shown(text: string) {
  return screen.root
    .findAllByType(Text)
    .some(node => node.props.children === text);
}
function press(label: string) {
  const node = screen.root
    .findAllByType(Button)
    .find(button => button.props.label === label);
  expect(node).toBeDefined();
  expect(node?.props.disabled).toBeFalsy();
  node!.props.onPress();
}
beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockProfile.verificationStatus = 'Verified';
});
afterEach(async () => {
  await act(async () => screen?.unmount());
  jest.useRealTimers();
});

test('deduplicates overlapping requests and requires a deliberate local decline', async () => {
  await render(2);
  await act(() => {
    receive('emergency_override_alert', ping);
    receive('emergency_override_alert', ping);
    receive('emergency_override_alert', {
      ...ping,
      requestId: 'second',
      bloodGroup: 'A-',
    });
  });
  expect(alertDonor).toHaveBeenCalledTimes(2);
  expect(shown('AB+')).toBe(true);
  await act(() => press('Decline'));
  await act(() => press('Go back'));
  await act(() => press('Decline'));
  await act(() => press('Confirm decline'));
  expect(shown('Declined')).toBe(true);
  expect(mockSocket.emit).not.toHaveBeenCalled();
  await act(() => press('Next alert'));
  expect(shown('A-')).toBe(true);
});

test('sends measured response time once and waits for an acknowledgement', async () => {
  await render();
  await act(() => receive('emergency_override_alert', ping));
  await act(() => press('Accept'));
  expect(mockSocket.emit).not.toHaveBeenCalled();
  await act(() => {
    jest.advanceTimersByTime(6500);
    press('Confirm acceptance');
    press('Confirm acceptance');
  });
  expect(mockSocket.emit).toHaveBeenCalledTimes(1);
  expect(mockSocket.emit).toHaveBeenCalledWith('accept_emergency', {
    requestId: 'first',
    donorId: 'donor',
    timeTaken: 7,
  });
  expect(shown('Sending')).toBe(true);
  await act(() => receive('emergency_accepted_success'));
  expect(shown('Accepted')).toBe(true);
  expect(mockRefresh).toHaveBeenCalledTimes(1);
  expect(saveHistory).toHaveBeenLastCalledWith(
    'donor',
    expect.stringContaining('"Accepted"'),
  );
  expect(screen.root.findByType(Switch).props.value).toBe(false);
});

test('a lost match stays unavailable without marking the donor offline', async () => {
  await render();
  await act(() => receive('emergency_override_alert', ping));
  await act(() => press('Accept'));
  await act(() => press('Confirm acceptance'));
  await act(() => receive('emergency_accepted_failed'));
  expect(shown('Unavailable')).toBe(true);
  expect(screen.root.findByType(Switch).props.value).toBe(true);
  expect(mockRefresh).toHaveBeenCalledTimes(1);
});

test.each(['disconnect', 'timeout'])(
  'never retries or infers success after %s',
  async reason => {
    await render();
    await act(() => receive('emergency_override_alert', ping));
    await act(() => press('Accept'));
    await act(() => press('Confirm acceptance'));
    await act(() => {
      if (reason === 'disconnect') receive('disconnect');
      jest.advanceTimersByTime(20000);
      receive('emergency_accepted_success');
    });
    expect(mockSocket.disconnect).toHaveBeenCalledTimes(
      reason === 'timeout' ? 1 : 0,
    );
    expect(mockSocket.emit).toHaveBeenCalledTimes(1);
    expect(shown('Unconfirmed')).toBe(true);
    expect(shown('Accepted')).toBe(false);
  },
);

test('restores all recent unanswered alerts without replaying sound or expired alerts', async () => {
  const first = { ...ping, status: 'Unanswered', received: Date.now() };
  jest
    .mocked(loadHistory)
    .mockResolvedValueOnce(
      JSON.stringify([
        first,
        { ...first, requestId: 'second', bloodGroup: 'A-' },
        { ...first, requestId: 'expired', received: Date.now() - 300000 },
      ]),
    );
  await render(2);
  expect(shown('AB+')).toBe(true);
  await act(() => press('Decline'));
  await act(() => press('Confirm decline'));
  await act(() => press('Next alert'));
  expect(shown('A-')).toBe(true);
  expect(alertDonor).not.toHaveBeenCalled();
  expect(mockSocket.emit).not.toHaveBeenCalled();
});

test('restores interrupted attempts as uncertain without resubmission', async () => {
  jest
    .mocked(loadHistory)
    .mockResolvedValueOnce(
      JSON.stringify([{ ...ping, status: 'Sending', received: Date.now() }]),
    );
  await render(1);
  await act(() => receive('emergency_override_alert', ping));
  expect(shown('Unconfirmed')).toBe(true);
  expect(mockSocket.emit).not.toHaveBeenCalled();
  expect(alertDonor).not.toHaveBeenCalled();
});

test('locks an unverified donor and refreshes the profile on approval', async () => {
  mockProfile.verificationStatus = 'Pending Document';
  await render();
  expect(screen.root.findByType(Switch).props.disabled).toBe(true);
  await act(() => receive('donor_status_updated'));
  expect(mockRefresh).toHaveBeenCalledTimes(1);
});

test('uses a profile refresh after a lost toggle response, never a second PUT', async () => {
  mockApi
    .mockResolvedValueOnce({ isAvailable: true })
    .mockRejectedValueOnce(new Error('Connection lost'));
  await render();
  const toggle = screen.root.findByType(Switch).props.onValueChange!;
  await act(async () => {
    toggle(false);
    toggle(false);
  });
  expect(mockApi).toHaveBeenCalledTimes(2);
  expect(mockApi).toHaveBeenCalledWith('/donor/availability', 'PUT');
  expect(mockRefresh).toHaveBeenCalledTimes(1);
});

test('avoids inverting availability if another client already changed it', async () => {
  mockApi.mockResolvedValueOnce({ isAvailable: false });
  await render();
  const toggle = screen.root.findByType(Switch).props.onValueChange!;
  await act(async () => toggle(false));
  expect(mockApi).toHaveBeenCalledTimes(1);
  expect(mockApi).toHaveBeenCalledWith('/donor/profile');
  expect(screen.root.findByType(Switch).props.value).toBe(false);
});
