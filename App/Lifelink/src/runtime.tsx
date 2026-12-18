import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { AppState } from 'react-native';
import { io, type Socket } from 'socket.io-client';
import { origin } from './device';
import {
  ApiError,
  currentProfile,
  message,
  request,
  type Session,
  type Profile,
  type Method,
} from './transport';
export { message, openReport, type Profile, type Session } from './transport';

type Grid = {
  user: Session;
  profile?: Profile;
  profileError: string;
  connected: boolean;
  socket: Socket;
  revision: number;
  refreshProfile: () => Promise<void>;
  api: <T>(path: string, method?: Method, body?: object) => Promise<T>;
};
const Context = createContext<Grid | null>(null);
export function useGrid() {
  const context = useContext(Context);
  if (!context) throw new Error('Missing signed-in session');
  return context;
}

export function GridProvider({
  user,
  initial,
  onExpired,
  children,
}: React.PropsWithChildren<{
  user: Session;
  initial?: Profile;
  onExpired: () => void;
}>) {
  const [socket] = useState(() =>
    io(origin, {
      autoConnect: false,
      forceNew: true,
      transports: ['websocket', 'polling'],
      tryAllTransports: true,
      reconnection: true,
      reconnectionDelayMax: 10000,
      timeout: 12000,
    }),
  );
  const [connected, setConnected] = useState(false);
  const [revision, reconcile] = useState(0);
  const [profile, setProfile] = useState(initial);
  const [profileError, setError] = useState('');
  const active = useRef(true);
  const sequence = useRef(0);
  const handleError = useCallback(
    (e: unknown) => {
      if (e instanceof ApiError && e.status === 401 && active.current) {
        active.current = false;
        socket.disconnect();
        onExpired();
      }
    },
    [onExpired, socket],
  );

  const api = useCallback(
    async <T,>(path: string, method?: Method, body?: object) => {
      if (!active.current) throw new Error('Sign in again.');
      try {
        return await request<T>(path, method, body, user.token);
      } catch (e) {
        handleError(e);
        throw e;
      }
    },
    [user.token, handleError],
  );

  const refreshProfile = useCallback(async () => {
    const ticket = ++sequence.current;
    try {
      const next = await currentProfile(user);
      if (ticket === sequence.current && active.current) {
        setProfile(next);
        setError('');
      }
    } catch (e) {
      handleError(e);
      if (ticket === sequence.current && active.current) setError(message(e));
    }
  }, [user, handleError]);

  useEffect(() => {
    active.current = true;
    let retryJoin: ReturnType<typeof setTimeout> | undefined;
    const join = () => {
      if (!socket.connected || !active.current) return;
      if (user.role === 'donor') {
        // A connected transport alone does not mean the donor is in the room.
        clearTimeout(retryJoin);
        setConnected(false);
        retryJoin = setTimeout(join, 8000);
        socket.emit('join_grid', user._id);
      }
      if (user.role === 'hospital') socket.emit('hospital_join', user._id);
      if (user.role === 'admin') socket.emit('admin_join');
    };
    const gridStatus = (event: { status: string; userId: string }) => {
      if (
        user.role === 'donor' &&
        socket.connected &&
        event?.userId === user._id &&
        event.status === 'online'
      ) {
        clearTimeout(retryJoin);
        setConnected(true);
      }
    };
    const online = () => {
      join();
      // The server has no join acknowledgement for hospital or admin rooms.
      if (user.role !== 'donor') setConnected(true);
      reconcile(n => n + 1);
    };
    const offline = () => {
      clearTimeout(retryJoin);
      // Never replay an action from an earlier connection.
      socket.sendBuffer.length = 0;
      setConnected(false);
    };
    if (user.role === 'donor') socket.on('grid_status', gridStatus);
    if (user.role === 'hospital')
      socket.on('hospital_status_updated', refreshProfile);
    socket.on('connect', online);
    socket.on('disconnect', offline);
    socket.on('connect_error', offline);
    socket.connect();
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active' || !active.current) return;
      if (socket.connected) join();
      else socket.connect();
      reconcile(n => n + 1);
    });
    return () => {
      active.current = false;
      clearTimeout(retryJoin);
      subscription.remove();
      socket.off('grid_status', gridStatus);
      socket.off('hospital_status_updated', refreshProfile);
      socket.off('connect', online);
      socket.off('disconnect', offline);
      socket.off('connect_error', offline);
      socket.disconnect();
    };
  }, [socket, user, refreshProfile]);

  useEffect(() => {
    if (!initial || revision > 0) refreshProfile();
  }, [initial, refreshProfile, revision]);

  // Availability changes made on the web do not emit a donor event.
  useEffect(() => {
    if (user.role !== 'donor') return;
    const poll = setInterval(() => {
      if (AppState.currentState === 'active') refreshProfile();
    }, 30000);
    return () => clearInterval(poll);
  }, [user.role, refreshProfile]);

  return (
    <Context.Provider
      value={{
        user,
        profile,
        profileError,
        connected,
        revision,
        socket,
        api,
        refreshProfile,
      }}
    >
      {children}
    </Context.Provider>
  );
}
