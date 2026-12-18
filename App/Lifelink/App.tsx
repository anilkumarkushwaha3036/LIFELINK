import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  StatusBar,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import Auth from './src/Auth';
import Home from './src/Home';
import { GridProvider } from './src/runtime';
import {
  ApiError,
  currentProfile,
  validSession,
  type Session,
  type Profile,
} from './src/transport';
import { clearAll, forgetSession, readSecure, writeSecure } from './src/device';
import { Brand, Button, colors, Notice, S } from './src/ui';

type Account = { user: Session; initial?: Profile };

function AppContent() {
  const [account, setAccount] = useState<Account>();
  const [notice, setNotice] = useState('');
  const [opening, setOpening] = useState(true);
  const [offline, setOffline] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const logout = useCallback(async (expired = false) => {
    setOpening(true);
    clearAll();
    setAccount(undefined);
    setOffline(false);
    setNotice(expired ? 'Your session has ended. Sign in again.' : '');
    try {
      await forgetSession();
    } catch {
      setNotice(
        'Could not clear the saved sign-in. Check secure storage on this device.',
      );
    } finally {
      setOpening(false);
    }
  }, []);
  const expire = useCallback(() => {
    logout(true);
  }, [logout]);
  useEffect(() => {
    let active = true;
    async function restore() {
      setOffline(false);
      try {
        const stored = await readSecure('session');
        if (!stored || !active) return;
        const user: Session = JSON.parse(stored);
        if (!validSession(user)) throw new ApiError(401, 'Invalid session');
        // Validate a saved session before joining a room or opening protected data.
        const profile = await currentProfile(user);
        if (active) setAccount({ user, initial: profile });
      } catch (e) {
        if (!active) return;
        if (e instanceof ApiError && e.status === 401) await logout(true);
        else setOffline(true);
      } finally {
        if (active) setOpening(false);
      }
    }
    restore();
    return () => {
      active = false;
    };
  }, [attempt, logout]);

  async function login(user: Session) {
    try {
      await writeSecure('session', JSON.stringify(user));
    } catch {
      Alert.alert(
        'Session only',
        'Secure storage is unavailable. Sign in again next time.',
      );
    }
    setAccount({ user });
    setNotice('');
  }

  if (opening || offline)
    return (
      <View style={styles.start}>
        <Brand size={40} />
        {offline ? (
          <View style={S.stack}>
            <Notice
              text="Could not verify your saved sign-in. Check your connection and try again."
              tone="warning"
            />
            <Button
              label="Retry"
              onPress={() => {
                setOpening(true);
                setAttempt(n => n + 1);
              }}
            />
            <Button variant="quiet" label="Sign out" onPress={() => logout()} />
          </View>
        ) : (
          <ActivityIndicator color={colors.red} />
        )}
      </View>
    );
  if (!account) return <Auth onLogin={login} initialNotice={notice} />;
  return (
    <GridProvider key={account.user._id} {...account} onExpired={expire}>
      <Home onLogout={() => logout()} />
    </GridProvider>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar barStyle="light-content" />
      <SafeAreaView style={styles.screen}>
        <AppContent />
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  start: {
    ...S.content,
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 28,
  },
});
