import { Alert, Linking } from 'react-native';
import { origin, configured } from './device';

export type Role = 'donor' | 'hospital' | 'admin';
export type Session = {
  _id: string;
  role: Role;
  name: string;
  token: string;
  verificationStatus: 'Unverified' | 'Pending Document' | 'Verified';
};
export type Profile = Omit<Session, 'token'> & {
  email?: string;
  hospitalLicense?: string;
  phone: string;
  bloodGroup?: string;
  verificationMethod?: string;
  isAvailable: boolean;
  location?: { coordinates?: number[] };
  metrics?: {
    totalPingsReceived: number;
    pingsResponded: number;
    requestsAccepted: number;
    avgResponseTimeSeconds: number;
    reliabilityScore: number;
  };
};
export type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';
export class ApiError extends Error {
  constructor(public status: number, reason: string) {
    super(reason);
  }
}
export function message(error: unknown) {
  return error instanceof Error
    ? error.message
    : 'Something went wrong. Please try again.';
}
export function validSession(user: Session | null): user is Session {
  return (
    !!user &&
    !!user._id &&
    !!user.name &&
    !!user.token &&
    ['donor', 'hospital', 'admin'].includes(user.role) &&
    (user.role !== 'hospital' || user.verificationStatus === 'Verified')
  );
}

export async function request<T>(
  path: string,
  method: Method = 'GET',
  body?: object,
  token?: string,
): Promise<T> {
  if (!configured)
    throw new ApiError(0, 'The LIFELINK server address is missing or invalid.');
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  const form = body instanceof FormData;
  if (body && !form) headers['Content-Type'] = 'application/json';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), form ? 45000 : 15000);
  try {
    const response = await fetch(origin + '/api' + path, {
      method,
      headers,
      body: form ? body : JSON.stringify(body),
      signal: controller.signal,
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) {
      // Do not surface stack traces, database details or server file paths.
      const safeMessage =
        typeof data?.message === 'string' && response.status < 500;
      throw new ApiError(
        response.status,
        safeMessage
          ? data.message
          : 'LIFELINK could not complete this request. Check the current status before retrying.',
      );
    }
    return data as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(
      0,
      method === 'GET' || path === '/auth/login'
        ? 'Cannot reach LIFELINK. Check your connection and try again.'
        : 'No confirmation received. Check the current status before trying again.',
    );
  } finally {
    clearTimeout(timer);
  }
}

export async function currentProfile(user: Session) {
  const profile = await request<Profile>(
    '/donor/profile',
    'GET',
    undefined,
    user.token,
  );
  if (
    profile._id !== user._id ||
    profile.role !== user.role ||
    (profile.role === 'hospital' && profile.verificationStatus !== 'Verified')
  ) {
    throw new ApiError(401, 'Account access has changed. Sign in again.');
  }
  return profile;
}

export async function openReport(path: string) {
  const name = path?.split(/[\\/]/).pop();
  try {
    if (!name || !/^[-a-z0-9_]+\.(jpe?g|pdf|png)$/i.test(name))
      throw new Error();
    await Linking.openURL(origin + '/uploads/' + encodeURIComponent(name));
  } catch {
    Alert.alert(
      'Unable to open report',
      'Check the file and your document viewer.',
    );
  }
}
