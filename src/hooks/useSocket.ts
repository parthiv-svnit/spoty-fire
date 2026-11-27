'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { io, Socket } from 'socket.io-client';
import { usePlayerStore } from '@/store/playerStore';

const SOCKET_URL = process.env.NEXT_PUBLIC_SOCKET_URL || 'http://localhost:3001';

// Module-level singleton so it survives React re-mounts
let _socket: Socket | null = null;

function getSocket(): Socket {
  if (!_socket) {
    _socket = io(SOCKET_URL, {
      autoConnect: false,
      transports: ['polling', 'websocket'], // polling first — reliable everywhere
      reconnectionAttempts: 15,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      timeout: 20000,
    });
  }
  return _socket;
}

export interface SyncPlaybackPayload {
  videoId: string;
  title: string;
  channelTitle: string;
  thumbnailUrl: string;
  executeAt: number;  // server-clock ms when playback must start
  seekTo: number;     // seconds into the track
}

export function useSocket() {
  const [isConnected, setIsConnected]   = useState(false);
  const [clockOffset, setClockOffset]   = useState(0);
  const offsetSamples = useRef<number[]>([]);
  const { setTrack, setSync, clearSync, setIsPlaying, setCurrentTime } = usePlayerStore();

  useEffect(() => {
    const sock = getSocket();
    if (!sock.connected) sock.connect();

    // ── Connection lifecycle ───────────────────────────────────────────────
    const onConnect = () => {
      setIsConnected(true);
      setSync({ connectionQuality: 'connected' });
      ntpPing(); // immediate calibration on connect
    };

    const onDisconnect = () => {
      setIsConnected(false);
      setSync({ connectionQuality: 'disconnected' });
    };

    const onReconnecting = () => setSync({ connectionQuality: 'reconnecting' });
    const onReconnect    = () => setSync({ connectionQuality: 'connected' });
    const onError        = (err: Error) => console.warn('[Socket]', err.message);

    sock.on('connect',          onConnect);
    sock.on('disconnect',       onDisconnect);
    sock.on('reconnect_attempt', onReconnecting);
    sock.on('reconnect',        onReconnect);
    sock.on('connect_error',    onError);

    // ── NTP clock calibration ──────────────────────────────────────────────
    const ntpPing = () => {
      const t0 = Date.now();
      sock.emit('ntp_ping', { t0 });
    };

    const onNtpPong = ({ t0, serverTime }: { t0: number; serverTime: number }) => {
      const t2  = Date.now();
      const rtt = t2 - t0;
      // offset = amount to ADD to local time to get server time
      const offset = serverTime + rtt / 2 - t2;
      offsetSamples.current.push(offset);
      if (offsetSamples.current.length > 8) offsetSamples.current.shift();
      // Median for stability
      const sorted = [...offsetSamples.current].sort((a, b) => a - b);
      const median = sorted[Math.floor(sorted.length / 2)];
      setClockOffset(median);
      setSync({ clockOffset: median });
    };

    sock.on('ntp_pong', onNtpPong);
    const ntpInterval = setInterval(ntpPing, 10_000);
    if (sock.connected) ntpPing();

    // ── Sync events ────────────────────────────────────────────────────────
    const onSyncPlayback = (payload: SyncPlaybackPayload) => {
      const { videoId, title, channelTitle, thumbnailUrl, executeAt, seekTo } = payload;
      setSync({ connectionQuality: 'syncing' });

      // Load the track immediately
      setTrack({ videoId, title, channelTitle, thumbnailUrl });

      // Schedule seek/play at the precise server-synced moment
      const localOffset = offsetSamples.current.length > 0
        ? offsetSamples.current.reduce((a, b) => a + b, 0) / offsetSamples.current.length
        : 0;
      const localExecuteAt = executeAt - localOffset;
      const delay = Math.max(0, localExecuteAt - Date.now());

      setTimeout(() => {
        setCurrentTime(seekTo);
        setIsPlaying(true);
        setSync({ connectionQuality: 'connected' });
      }, delay);
    };

    const onSyncPause = () => {
      setIsPlaying(false);
    };

    const onSessionJoined = ({ sessionId, isHost, pin, peers }: any) => {
      setSync({
        sessionId,
        isHost,
        pin: pin ?? null,
        connectedPeers: peers,
        connectionQuality: 'connected',
      });
    };

    const onPeerCount = ({ count }: { count: number }) => {
      setSync({ connectedPeers: count });
    };

    const onSessionEnded = () => {
      clearSync();
    };

    const onServerError = ({ message }: { message: string }) => {
      console.error('[Session error]', message);
    };

    sock.on('sync_playback',  onSyncPlayback);
    sock.on('sync_pause',     onSyncPause);
    sock.on('session_joined', onSessionJoined);
    sock.on('peer_count',     onPeerCount);
    sock.on('session_ended',  onSessionEnded);
    sock.on('error',          onServerError);

    return () => {
      sock.off('connect',           onConnect);
      sock.off('disconnect',        onDisconnect);
      sock.off('reconnect_attempt', onReconnecting);
      sock.off('reconnect',         onReconnect);
      sock.off('connect_error',     onError);
      sock.off('ntp_pong',          onNtpPong);
      sock.off('sync_playback',     onSyncPlayback);
      sock.off('sync_pause',        onSyncPause);
      sock.off('session_joined',    onSessionJoined);
      sock.off('peer_count',        onPeerCount);
      sock.off('session_ended',     onSessionEnded);
      sock.off('error',             onServerError);
      clearInterval(ntpInterval);
    };
  }, [setTrack, setSync, clearSync, setIsPlaying, setCurrentTime]);

  // ── Exposed actions ────────────────────────────────────────────────────────
  const createSession = useCallback((hostId: string) => {
    getSocket().emit('create_session', { hostId });
  }, []);

  const joinByPin = useCallback((pin: string, guestId?: string) => {
    getSocket().emit('join_by_pin', { pin, guestId });
  }, []);

  const broadcastPlay = useCallback(
    (payload: Omit<SyncPlaybackPayload, 'executeAt'> & { sessionId: string }) => {
      getSocket().emit('host_play', payload);
    },
    []
  );

  const broadcastPause = useCallback((sessionId: string) => {
    getSocket().emit('host_pause', { sessionId });
  }, []);

  const endSession = useCallback((sessionId: string) => {
    getSocket().emit('end_session', { sessionId });
  }, []);

  return {
    isConnected,
    clockOffset,
    createSession,
    joinByPin,
    broadcastPlay,
    broadcastPause,
    endSession,
    socket: getSocket(),
  };
}
