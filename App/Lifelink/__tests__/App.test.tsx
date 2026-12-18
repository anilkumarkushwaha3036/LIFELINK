import React from 'react';
import { Linking, Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { io } from 'socket.io-client';
import * as Keychain from 'react-native-keychain';
import App from '../App';
import { Button, Field, Notice, GroupPicker } from '../src/ui';
import * as device from '../src/device';
import { origin } from '../src/device';
import { openReport, request } from '../src/transport';

const account = {
  _id: 'current',
  name: 'Account',
  role: 'donor',
  verificationStatus: 'Verified',
  token: 'test-token',
};
const socket = {
  on: jest.fn(),
  off: jest.fn(),
  connect: jest.fn(),
  disconnect: jest.fn(),
  emit: jest.fn(),
  sendBuffer: [] as string[],
  connected: true,
};
const fetchMock = jest.fn();
const savedFetch = globalThis.fetch;
let app: ReactTestRenderer;

beforeEach(() => {
  jest.clearAllMocks();
  globalThis.fetch = fetchMock;
  fetchMock.mockReset();
  (io as jest.Mock).mockReturnValue(socket);
});
afterEach(async () => {
  await act(() => app?.unmount());
  globalThis.fetch = savedFetch;
  jest.restoreAllMocks();
});
function reply(value: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => value };
}
function cached(role: string) {
  (Keychain.getGenericPassword as jest.Mock).mockResolvedValueOnce({
    username: 'lifelink',
    password: JSON.stringify({ ...account, role }),
  });
}
async function launch() {
  await act(async () => {
    app = create(<App />);
  });
}
function input(label: string, value: string) {
  const field = app.root
    .findAllByType(Field)
    .find(n => n.props.label === label);
  field!.props.onChangeText(value);
}
function choose(label: string) {
  const node = app.root
    .findAllByProps({ accessibilityLabel: label })
    .find(n => n.props.onPress);
  node!.props.onPress();
}
async function press(label: string) {
  const node = app.root
    .findAllByType(Button)
    .find(n => n.props.label === label);
  await act(async () => {
    await node!.props.onPress();
  });
}
function notify(event: string, payload?: unknown) {
  for (const [name, listener] of socket.on.mock.calls) {
    if (name === event) listener(payload);
  }
}

test('uses the supplied deployment for API, report links and Socket.IO', async () => {
  const deployed = 'http://13.201.19.147';
  expect(origin).toBe(deployed);
  expect(device.configured).toBe(true);
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  await openReport('uploads\\report-01.pdf');
  expect(open).toHaveBeenCalledWith(deployed + '/uploads/report-01.pdf');
  cached('donor');
  fetchMock.mockResolvedValue(reply({ ...account, isAvailable: false }));
  await launch();
  expect(fetchMock.mock.calls[0][0]).toBe(deployed + '/api/donor/profile');
  expect(io).toHaveBeenCalledWith(
    deployed,
    expect.objectContaining({
      transports: ['websocket', 'polling'],
    }),
  );
});

test('a donor is live only after the grid acknowledges this account', async () => {
  cached('donor');
  fetchMock.mockResolvedValue(reply({ ...account, isAvailable: true }));
  await launch();
  const live = () =>
    app.root.findAllByType(Text).some(n => n.props.children === 'Live');
  await act(() => notify('connect'));
  expect(live()).toBe(false);
  await act(() => notify('grid_status', { userId: 'other', status: 'online' }));
  expect(live()).toBe(false);
  await act(() =>
    notify('grid_status', { userId: 'current', status: 'online' }),
  );
  expect(live()).toBe(true);
  await act(() => notify('disconnect'));
  expect(live()).toBe(false);
});

test.each(['donor', 'hospital'])(
  'registration submits %s fields and preserves zero coordinates',
  async role => {
    const append = jest.spyOn(FormData.prototype, 'append');
    const hospital = role === 'hospital';
    const report = {
      uri: 'content://picker/report',
      name: 'report.pdf',
      type: 'application/pdf',
    };
    jest
      .spyOn(device, 'locate')
      .mockResolvedValue({ longitude: 0, latitude: 10, accuracy: 15 });
    jest.spyOn(device, 'pickReport').mockResolvedValue(report);
    await launch();
    if (hospital) await act(() => choose('Hospital'));
    await act(() => choose('Register ' + role));
    await act(() => {
      input(hospital ? 'Hospital name' : 'Full name', 'Registration');
      input('Phone number', '+1 555 010 0100');
      input(
        hospital ? 'Hospital license ID' : 'Email address',
        hospital ? 'ID-1' : 'test@example.org',
      );
      input('Password', 'test');
      if (!hospital) {
        app.root.findByType(GroupPicker).props.onChange('AB+');
        choose('Upload report');
      }
    });
    if (!hospital) await press('Choose report');
    await press('Use current location');
    fetchMock.mockResolvedValueOnce(
      reply({ ...account, role, verificationStatus: 'Unverified' }, 201),
    );
    await press('Create account');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, { body }] = fetchMock.mock.calls[0];
    expect(url).toEqual(origin + '/api/auth/register');
    expect(body).toBeInstanceOf(FormData);
    expect(Object.fromEntries(append.mock.calls)).toEqual({
      role,
      name: 'Registration',
      phone: '+15550100100',
      password: 'test',
      longitude: '0',
      latitude: '10',
      ...(hospital
        ? { hospitalLicense: 'ID-1' }
        : {
            email: 'test@example.org',
            bloodGroup: 'AB+',
            verificationMethod: 'Upload',
            verificationDocument: report,
          }),
    });
    expect(Keychain.setGenericPassword).not.toHaveBeenCalled();
    expect(socket.connect).not.toHaveBeenCalled();
  },
);

test('hospital sign-in sends only the license, role and password and honors pending approval', async () => {
  await launch();
  await act(() => choose('Hospital'));
  await act(() => {
    input('Hospital license ID', ' ID-1 ');
    input('Password', 'password');
  });
  fetchMock.mockResolvedValueOnce(reply({ message: 'Awaiting approval' }, 403));
  await press('Sign in');
  expect(fetchMock).toHaveBeenCalledWith(
    origin + '/api/auth/login',
    expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({
        role: 'hospital',
        password: 'password',
        hospitalLicense: 'ID-1',
      }),
    }),
  );
  expect(app.root.findByType(Notice).props.text).toBe('Awaiting approval');
  expect(io).not.toHaveBeenCalled();
  expect(Keychain.setGenericPassword).not.toHaveBeenCalled();
});

test('routes login using the returned account role and saves no password', async () => {
  await launch();
  await act(() => choose('Admin'));
  await act(() => {
    input('Email address', 'test@example.org');
    input('Password', 'secret');
  });
  fetchMock
    .mockResolvedValueOnce(reply(account))
    .mockResolvedValue(reply({ ...account, isAvailable: false }));
  await press('Sign in');
  await act(() => notify('connect'));
  expect(socket.emit).toHaveBeenCalledWith('join_grid', 'current');
  expect(socket.emit).not.toHaveBeenCalledWith('admin_join');
  expect(Keychain.setGenericPassword).toHaveBeenCalledWith(
    'lifelink',
    JSON.stringify(account),
    expect.anything(),
  );
  expect(fetchMock).toHaveBeenCalledWith(
    origin + '/api/donor/profile',
    expect.objectContaining({
      headers: expect.objectContaining({ Authorization: 'Bearer test-token' }),
    }),
  );
});

test.each([
  ['donor', 'join_grid'],
  ['hospital', 'hospital_join'],
  ['admin', 'admin_join'],
])(
  'restores %s after validation and rejoins on every connection',
  async (role, event) => {
    cached(role);
    fetchMock.mockImplementation(async (url: string) =>
      url.endsWith('/donor/profile')
        ? reply({ ...account, role, isAvailable: false })
        : reply({ message: 'Unavailable' }, 503),
    );
    await launch();
    expect(fetchMock.mock.calls[0][0]).toBe(origin + '/api/donor/profile');
    expect(io).toHaveBeenCalledWith(
      origin,
      expect.objectContaining({ autoConnect: false }),
    );
    await act(() => notify('connect'));
    socket.sendBuffer.push('stale');
    await act(() => notify('disconnect'));
    expect(socket.sendBuffer).toHaveLength(0);
    await act(() => notify('connect'));
    const args = role === 'admin' ? [event] : [event, 'current'];
    expect(socket.emit.mock.calls).toEqual([args, args]);
  },
);

test('expired token is discarded before opening a socket', async () => {
  cached('donor');
  fetchMock.mockResolvedValueOnce(reply({ message: 'Expired' }, 401));
  await launch();
  expect(Keychain.resetGenericPassword).toHaveBeenCalled();
  expect(io).not.toHaveBeenCalled();
  expect(app.root.findByType(Notice).props.text).toContain('session has ended');
});

test('offline restore retains the secure sign-in and offers retry', async () => {
  cached('hospital');
  fetchMock.mockRejectedValueOnce(new TypeError('Network request failed'));
  await launch();
  expect(Keychain.resetGenericPassword).not.toHaveBeenCalled();
  expect(io).not.toHaveBeenCalled();
  cached('hospital');
  fetchMock
    .mockResolvedValueOnce(reply({ ...account, role: 'hospital' }))
    .mockResolvedValue(reply({ message: 'Unavailable' }, 500));
  await press('Retry');
  expect(socket.connect).toHaveBeenCalledTimes(1);
});

test('multipart upload leaves boundary creation to React Native and never replays the POST', async () => {
  const form = new FormData();
  form.append('verificationMethod', 'Upload');
  fetchMock.mockRejectedValueOnce(new TypeError('Interrupted'));
  await expect(request('/auth/register', 'POST', form)).rejects.toThrow(
    'No confirmation',
  );
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock.mock.calls[0][1].headers).toEqual({
    Accept: 'application/json',
  });
  expect(fetchMock.mock.calls[0][1].body).toBe(form);
});
