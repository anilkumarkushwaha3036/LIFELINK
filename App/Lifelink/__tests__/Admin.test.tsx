import React from 'react';
import { Alert } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import Admin from '../src/Admin';
import { Button } from '../src/ui';

const mockApi = jest.fn();
const mockSocket = { on: jest.fn(), off: jest.fn() };
jest.mock('../src/runtime', () => ({
  useGrid: () => ({ api: mockApi, socket: mockSocket, revision: 0 }),
  message: (error: Error) => error.message,
}));

let view: ReactTestRenderer;
let dialog: jest.SpiedFunction<typeof Alert.alert>;
beforeEach(() => {
  jest.clearAllMocks();
  mockApi.mockReset();
  dialog = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});
afterEach(async () => {
  await act(() => view.unmount());
  dialog.mockRestore();
  jest.useRealTimers();
});

async function openTab(tab: number) {
  await act(async () => {
    view = create(<Admin tab={tab} />);
  });
}

function button(label: string) {
  return view.root
    .findAllByType(Button)
    .find(item => item.props.label === label);
}

async function requestConfirmation(label: string) {
  const control = button(label);
  expect(control).toBeDefined();
  expect(control?.props.disabled).toBeFalsy();
  await act(() => control?.props.onPress());
  const confirm = dialog.mock.calls[0][2]?.[1]?.onPress;
  expect(confirm).toBeDefined();
  return confirm!;
}

test('re-reads a pending registration before permanently deleting it', async () => {
  mockApi
    .mockResolvedValueOnce([{ _id: 'h1', name: 'Hospital' }])
    .mockResolvedValue([]);
  await openTab(1);
  const confirm = await requestConfirmation('Reject');
  await act(async () => confirm());
  expect(dialog).toHaveBeenCalledWith('Queue changed', expect.any(String));
  expect(mockApi.mock.calls.some(([, method]) => method === 'DELETE')).toBe(
    false,
  );
});

test('uses the hospital approval route only after confirmation', async () => {
  mockApi.mockImplementation(async (path: string, method?: string) => {
    if (method === 'PUT') {
      return { message: 'Verified' };
    }
    return path === '/admin/pending-hospitals'
      ? [{ _id: 'h1', name: 'Hospital' }]
      : [];
  });
  await openTab(1);
  const confirm = await requestConfirmation('Approve');
  expect(mockApi.mock.calls.every(([, method]) => !method)).toBe(true);
  await act(async () => confirm());
  expect(mockApi).toHaveBeenCalledWith('/admin/approve-hospital/h1', 'PUT');
});

test('sends a transfer once and suppresses repeated proposals across tabs', async () => {
  const proposal = {
    fromHospitalId: 'h1',
    fromHospital: 'First',
    toHospitalId: 'h2',
    toHospital: 'Second',
    bloodGroup: 'A-',
    units: 2,
  };
  mockApi.mockImplementation(async (path: string) => {
    if (path === '/admin/create-bridge') {
      return {
        _id: 'request',
        status: 'Pending',
        createdAt: new Date().toISOString(),
      };
    }
    return path === '/admin/bridge-suggestions' ? [proposal] : [];
  });
  await openTab(2);
  const confirm = await requestConfirmation('Request transfer');
  expect(mockApi).toHaveBeenCalledTimes(1);
  await act(async () => {
    confirm();
    confirm();
  });
  expect(mockApi).toHaveBeenCalledWith('/admin/create-bridge', 'POST', {
    fromHospId: 'h1',
    toHospId: 'h2',
    bloodGroup: 'A-',
    units: 2,
  });
  await act(async () => view.update(<Admin tab={1} />));
  await act(async () => view.update(<Admin tab={2} />));
  expect(button('Request transfer')).toBeUndefined();
  expect(
    mockApi.mock.calls.filter(([, method]) => method === 'POST'),
  ).toHaveLength(1);
});

test('coalesces rapid grid activity and releases the listener on tab change', async () => {
  jest.useFakeTimers();
  mockApi.mockResolvedValue({
    stats: {
      activeEmergencies: 0,
      totalRequests: 0,
      totalHospitals: 0,
      totalDonors: 0,
    },
    activityStream: [],
    demandTrends: [],
    supplyStats: [],
    hospitalActivity: [],
  });
  await openTab(0);
  const [event, listener] = mockSocket.on.mock.calls[0];
  expect(event).toBe('grid_activity');
  await act(async () => {
    listener();
    listener();
    jest.advanceTimersByTime(500);
  });
  expect(mockApi).toHaveBeenCalledTimes(2);
  expect(mockApi).toHaveBeenLastCalledWith('/admin/grid-stats');
  mockApi.mockResolvedValue([]);
  await act(async () => view.update(<Admin tab={1} />));
  expect(mockSocket.off).toHaveBeenCalledWith(event, listener);
});
