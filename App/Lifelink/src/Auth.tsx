import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BackHandler,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  FileUp,
  HeartPulse,
  Hospital,
  MapPin,
  ShieldCheck,
} from './icons';
import Svg, { Path } from 'react-native-svg';
import {
  cancelLocation,
  configured,
  locate,
  pickReport,
  type Document,
  type Fix,
} from './device';
import {
  message,
  request,
  validSession,
  type Role,
  type Session,
} from './transport';
import {
  Brand,
  Button,
  colors as c,
  Field,
  GroupPicker,
  Notice,
  S,
} from './ui';

const roles = [
  { id: 'donor', label: 'Donor', icon: HeartPulse },
  { id: 'hospital', label: 'Hospital', icon: Hospital },
  { id: 'admin', label: 'Admin', icon: ShieldCheck },
] as const;

type Registration = {
  name: string;
  phone: string;
  group: string;
  verification: 'Offline' | 'Upload' | '';
  file?: Document;
  fix?: Fix;
};
const empty: Registration = {
  name: '',
  phone: '',
  group: '',
  verification: '',
};

function RegistrationDetails({
  data,
  change,
  hospital,
  disabled,
  onBusy,
}: {
  data: Registration;
  change: (values: Partial<Registration>) => void;
  hospital: boolean;
  disabled: boolean;
  onBusy: (value: boolean) => void;
}) {
  const [acquiring, setAcquiring] = useState(false);
  const [locationError, setLocationError] = useState('');
  const [fileError, setFileError] = useState('');
  useEffect(() => () => cancelLocation(), []);
  async function getLocation() {
    setAcquiring(true);
    setLocationError('');
    onBusy(true);
    try {
      change({ fix: await locate() });
    } catch (e) {
      setLocationError(message(e));
    } finally {
      setAcquiring(false);
      onBusy(false);
    }
  }
  async function selectFile() {
    setFileError('');
    try {
      const file = await pickReport();
      if (file) change({ file });
    } catch (e) {
      setFileError(message(e));
    }
  }
  return (
    <>
      <Field
        label="Phone number"
        placeholder="Include + and country code"
        value={data.phone}
        onChangeText={phone => change({ phone })}
        autoComplete="tel"
        keyboardType="phone-pad"
      />
      {!hospital && (
        <>
          <View style={S.stack}>
            <Text style={S.label}>Your blood group</Text>
            <GroupPicker
              value={data.group}
              onChange={group => change({ group })}
            />
          </View>
          <View style={S.stack}>
            <Text style={S.label}>Blood group verification</Text>
            <View style={S.row}>
              {(['Offline', 'Upload'] as const).map(verification => {
                const chosen = verification === data.verification;
                return (
                  <Pressable
                    key={verification}
                    accessibilityLabel={
                      verification === 'Offline'
                        ? 'Hospital visit'
                        : 'Upload report'
                    }
                    accessibilityRole="radio"
                    accessibilityState={{ checked: chosen }}
                    onPress={() => change({ verification })}
                    style={[s.option, chosen && s.selected]}
                  >
                    <Text style={[s.optionText, chosen && s.accent]}>
                      {verification === 'Offline'
                        ? 'Hospital visit'
                        : 'Upload report'}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            {data.verification === 'Offline' && (
              <Text style={S.small}>
                Visit a participating hospital for verification after
                registration.
              </Text>
            )}
            {data.verification === 'Upload' && (
              <>
                <Text style={S.small}>
                  JPG, PNG or PDF up to 5 MB. The server stores reports at a
                  public file link.
                </Text>
                <Button
                  label={
                    data.file ? 'Report selected · Change' : 'Choose report'
                  }
                  variant="secondary"
                  icon={data.file ? Check : FileUp}
                  onPress={selectFile}
                  disabled={disabled}
                />
                {!!fileError && <Notice tone="error" text={fileError} />}
              </>
            )}
          </View>
        </>
      )}
      <View style={S.stack}>
        <Text style={S.label}>
          {hospital ? 'Hospital location' : 'Donation location'}
        </Text>
        <Text style={S.small}>
          {hospital
            ? 'Capture your location at the hospital. Nearby donor searches start here.'
            : 'Save your current position once for nearby blood requests.'}
        </Text>
        {!!data.fix && (
          <Text style={S.body}>
            {data.fix.latitude.toFixed(5)}, {data.fix.longitude.toFixed(5)} · ±
            {Math.ceil(data.fix.accuracy)} m
          </Text>
        )}
        <Button
          icon={MapPin}
          variant="secondary"
          label={data.fix ? 'Update location' : 'Use current location'}
          onPress={getLocation}
          loading={acquiring}
          disabled={disabled}
        />
        {!!locationError && (
          <>
            <Notice tone="warning" text={locationError} />
            <Button
              variant="quiet"
              label="Open app settings"
              onPress={() =>
                Linking.openSettings().catch(() =>
                  setLocationError(
                    'Open Android settings to allow precise location.',
                  ),
                )
              }
            />
          </>
        )}
      </View>
    </>
  );
}

export default function Auth({
  onLogin,
  initialNotice,
}: {
  onLogin: (user: Session) => Promise<void>;
  initialNotice?: string;
}) {
  const [role, setRole] = useState<Role>('donor');
  const [register, setRegister] = useState(false);
  const [id, setId] = useState('');
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [data, setData] = useState(empty);
  const [error, setError] = useState(initialNotice || '');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false);
  const [acquiring, setAcquiring] = useState(false);
  const sending = useRef(false);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const hospital = role === 'hospital';
  const switchMode = useCallback((next: boolean) => {
    Keyboard.dismiss();
    setRegister(next);
    setError('');
    setSuccess('');
    setVisible(false);
    setPassword('');
    setData(empty);
    setAcquiring(false);
    scroll.current?.scrollTo({ y: 0, animated: false });
  }, []);
  useEffect(() => {
    const handler = BackHandler.addEventListener('hardwareBackPress', () => {
      if (sending.current) return true;
      if (!register) return false;
      switchMode(false);
      return true;
    });
    return () => handler.remove();
  }, [register, switchMode]);

  async function submit() {
    if (sending.current || acquiring || !configured) return;
    sending.current = true;
    Keyboard.dismiss();
    setBusy(true);
    setSuccess('');
    setError('');
    const identifier = id.trim();
    const login = {
      role,
      password,
      ...(hospital ? { hospitalLicense: identifier } : { email: identifier }),
    };
    try {
      if (!identifier || !password)
        throw new Error(
          'Enter your ' +
            (hospital ? 'license ID' : 'email') +
            ' and password.',
        );
      if (!register) {
        const user = await request<Session>('/auth/login', 'POST', login);
        if (!validSession(user))
          throw new Error(
            'Unable to verify this account. Check your registration status.',
          );
        await onLogin(user);
        return;
      }
      const { name, phone, group, verification, file, fix } = data;
      if (!name.trim())
        throw new Error(
          hospital ? 'Enter the hospital name.' : 'Enter your full name.',
        );
      if (!/^\+[1-9][0-9]{6,14}$/.test(phone.replace(/[\s()-]/g, '')))
        throw new Error('Start the number with + and the country code.');
      if (!hospital) {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier))
          throw new Error('Enter a valid email address.');
        if (!group || !verification)
          throw new Error('Choose a blood group and verification method.');
        if (verification === 'Upload' && !file)
          throw new Error('Choose your blood group report.');
      }
      if (!fix) throw new Error('Capture your location for matching.');
      const form = new FormData();
      const fields = {
        ...login,
        name: name.trim(),
        phone: phone.replace(/[\s()-]/g, ''),
        latitude: String(fix.latitude),
        longitude: String(fix.longitude),
      };
      Object.entries(fields).forEach(([key, value]) => form.append(key, value));
      if (!hospital) {
        form.append('bloodGroup', group);
        form.append('verificationMethod', verification);
        if (verification === 'Upload' && file)
          form.append('verificationDocument', file);
      }
      await request<Session>('/auth/register', 'POST', form);
      switchMode(false);
      setSuccess(
        hospital
          ? 'Hospital registered. Sign in after administrator approval.'
          : 'Account created. Sign in to check verification.',
      );
    } catch (e) {
      setError(message(e));
      requestAnimationFrame(() =>
        scroll.current?.scrollToEnd({ animated: true }),
      );
    } finally {
      setBusy(false);
      sending.current = false;
    }
  }

  return (
    <KeyboardAvoidingView
      style={S.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        ref={scroll}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={s.wrap}
      >
        <View style={s.form}>
          {register ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Back to sign in"
              style={s.back}
              disabled={busy}
              onPress={() => switchMode(false)}
            >
              <ArrowLeft size={22} color={c.text} />
              <Text style={S.label}>Sign in</Text>
            </Pressable>
          ) : (
            <View style={s.banner}>
              <Brand size={36} />
              <View style={S.flex}>
                <Svg
                  width="100%"
                  height={54}
                  viewBox="0 0 160 54"
                  preserveAspectRatio="none"
                  accessible={false}
                >
                  <Path
                    d="M0 29H55L64 20L72 38L83 5L94 49L103 25L109 29H160"
                    stroke="#B2485D"
                    strokeWidth="2.2"
                    strokeLinejoin="round"
                    fill="none"
                  />
                </Svg>
              </View>
            </View>
          )}
          <View style={s.titleBlock}>
            <Text style={s.title} accessibilityRole="header">
              {register
                ? hospital
                  ? 'Register hospital'
                  : 'Become a donor'
                : 'Welcome back'}
            </Text>
            {!register && (
              <Text style={s.subtitle}>
                Sign in to the emergency blood network
              </Text>
            )}
          </View>
          {!register && (
            <View style={s.roles}>
              {roles.map(({ id: key, label, icon: Icon }) => {
                const selected = role === key;
                return (
                  <Pressable
                    key={key}
                    accessibilityLabel={label}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                    onPress={() => {
                      if (selected) return;
                      setRole(key);
                      setId('');
                      setPassword('');
                      setVisible(false);
                      setError('');
                      setSuccess('');
                    }}
                    disabled={busy}
                    style={[s.option, s.role, selected && s.selected]}
                  >
                    <Icon size={24} color={selected ? c.red : c.muted} />
                    <Text style={[s.optionText, selected && s.accent]}>
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          )}
          {!!success && <Notice text={success} tone="success" />}
          {register && (
            <Field
              label={hospital ? 'Hospital name' : 'Full name'}
              value={data.name}
              autoCapitalize="words"
              autoComplete={hospital ? 'off' : 'name'}
              onChangeText={name => setData({ ...data, name })}
            />
          )}
          <Field
            label={hospital ? 'Hospital license ID' : 'Email address'}
            value={id}
            onChangeText={setId}
            autoCapitalize="none"
            placeholder={hospital ? 'Enter license ID' : 'Enter your email'}
            keyboardType={hospital ? 'default' : 'email-address'}
            autoComplete={hospital ? 'username' : 'email'}
          />
          <View>
            <Field
              label="Password"
              value={password}
              onChangeText={setPassword}
              style={s.password}
              autoCapitalize="none"
              placeholder={
                register ? 'Create a password' : 'Enter your password'
              }
              secureTextEntry={!visible}
              autoComplete={register ? 'new-password' : 'current-password'}
              onSubmitEditing={register ? undefined : submit}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={visible ? 'Hide password' : 'Show password'}
              style={s.eye}
              onPress={() => setVisible(!visible)}
            >
              {visible ? (
                <EyeOff size={21} color={c.muted} />
              ) : (
                <Eye size={21} color={c.muted} />
              )}
            </Pressable>
          </View>
          {register && (
            <RegistrationDetails
              data={data}
              change={values => setData(old => ({ ...old, ...values }))}
              hospital={hospital}
              disabled={busy}
              onBusy={setAcquiring}
            />
          )}
          {!configured && (
            <Notice
              tone="warning"
              text="This build needs the LIFELINK server address."
            />
          )}
          {!!error && <Notice text={error} tone="error" />}
          <Button
            style={s.submit}
            label={register ? 'Create account' : 'Sign in'}
            icon={ArrowRight}
            disabled={acquiring || !configured}
            loading={busy}
            onPress={submit}
          />
          {!register && role !== 'admin' && (
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              style={s.signup}
              accessibilityLabel={
                hospital ? 'Register hospital' : 'Register donor'
              }
              onPress={() => switchMode(true)}
            >
              <Text style={S.small}>New to LIFELINK?</Text>
              <Text style={s.signupText}>
                {hospital ? 'Register a hospital' : 'Register as a donor'}
              </Text>
            </Pressable>
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  wrap: { flexGrow: 1, justifyContent: 'center' },
  form: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: 510,
    paddingHorizontal: 24,
    paddingTop: 16,
    paddingBottom: 26,
    gap: 19,
  },
  banner: { ...S.row, gap: 20, marginBottom: 12 },
  titleBlock: { gap: 6 },
  title: { fontSize: 33, fontWeight: '700', color: c.text, letterSpacing: -1 },
  subtitle: { ...S.body, color: c.muted },
  roles: { flexDirection: 'row', gap: 10, marginVertical: 4 },
  option: {
    flex: 1,
    borderRadius: 16,
    borderColor: c.border,
    borderWidth: 1,
    paddingHorizontal: 4,
    paddingVertical: 12,
    minHeight: 50,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: c.surface,
  },
  role: { minHeight: 84, gap: 8 },
  optionText: { ...S.label, textAlign: 'center', color: c.muted },
  selected: { borderColor: c.red, backgroundColor: '#341F29' },
  accent: { color: c.red },
  password: { paddingRight: 52 },
  eye: {
    position: 'absolute',
    right: 1,
    bottom: 2,
    height: 50,
    width: 50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  back: { ...S.row, minHeight: 48, alignSelf: 'flex-start' },
  submit: { minHeight: 56 },
  signup: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  signupText: { ...S.label, color: c.red },
});
