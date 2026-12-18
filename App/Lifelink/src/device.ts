import {
  AppState,
  Linking,
  NativeModules,
  PermissionsAndroid,
  Platform,
  Vibration,
} from 'react-native';
import * as Keychain from 'react-native-keychain';

export type Fix = { latitude: number; longitude: number; accuracy: number };
export type Document = { uri: string; name: string; type: string };
type Device = {
  origin: string;
  locate(): Promise<Fix>;
  cancelLocation(): void;
  pickReport(): Promise<Document | null>;
  notificationsEnabled(): Promise<boolean>;
  notifyRequest(id: string, donor: boolean): void;
  chime(): void;
  clearAlert(id: string): void;
  clearAll(): void;
};
const native: Device | undefined = NativeModules.LifelinkDevice;
const deployedOrigin = 'http://13.201.19.147';
export const origin = native?.origin || deployedOrigin;
export const configured =
  origin === deployedOrigin || /^https:\/\/[a-zA-Z0-9.-]+(:\d+)?$/.test(origin);

export async function locate(): Promise<Fix> {
  if (!native) throw new Error('Location capture requires the Android app.');
  const { ACCESS_FINE_LOCATION: fine, ACCESS_COARSE_LOCATION: coarse } =
    PermissionsAndroid.PERMISSIONS;
  const permission = await PermissionsAndroid.requestMultiple([coarse, fine]);
  if (permission[fine] !== 'granted') {
    throw new Error(
      'Allow precise location for LIFELINK in Android settings, then retry.',
    );
  }
  return native.locate();
}
export function cancelLocation() {
  native?.cancelLocation();
}
export async function pickReport() {
  if (!native) throw new Error('Report selection requires the Android app.');
  return native.pickReport();
}

export async function notificationsEnabled() {
  return native?.notificationsEnabled() ?? false;
}
export async function enableNotifications() {
  if (!native) return false;
  if (await notificationsEnabled()) return true;
  if (Number(Platform.Version) >= 33) {
    const permission = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;
    if (!(await PermissionsAndroid.check(permission))) {
      const result = await PermissionsAndroid.request(permission);
      if (result === 'granted') return notificationsEnabled();
      if (result !== 'never_ask_again') return false;
    }
  }
  await Linking.openSettings();
  return false;
}

function signal(requestId: string, donor: boolean) {
  if (AppState.currentState === 'active') {
    native?.chime();
    Vibration.vibrate([0, 180, 100, 180]);
  } else {
    native?.notifyRequest(requestId, donor);
  }
}
export function alertDonor(id: string) {
  signal(id, true);
}
let hospitalUpdate = false;
export function alertHospital(id: string) {
  if (AppState.currentState !== 'active') hospitalUpdate = true;
  signal(id, false);
}
export function consumeHospitalUpdate() {
  const pending = hospitalUpdate;
  hospitalUpdate = false;
  return pending;
}
export function clearAlert(id: string) {
  native?.clearAlert(id);
}
export function clearAll() {
  hospitalUpdate = false;
  native?.clearAll();
}

const service = (key: string) => 'com.lifelink.' + origin + '.' + key;
export async function readSecure(key: string) {
  const data = await Keychain.getGenericPassword({ service: service(key) });
  return data ? data.password : null;
}
export async function writeSecure(key: string, value: string) {
  const saved = await Keychain.setGenericPassword('lifelink', value, {
    service: service(key),
  });
  if (!saved) throw new Error('Unable to save on this device.');
}
export async function forgetSession() {
  await Keychain.resetGenericPassword({ service: service('session') });
}
export function loadHistory(userId: string) {
  return readSecure('alerts.' + userId);
}
export function saveHistory(userId: string, json: string) {
  return writeSecure('alerts.' + userId, json);
}
