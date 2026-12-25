import { useCallback, useEffect, useRef, useState } from 'react';
import type { HouseRules } from '../types/game';
import type {
  ClientMessage,
  OnlineClientSnapshot,
  PublicRoomSummary,
  RoomVisibility,
  ServerMessage,
} from '../types/online';

const SESSION_KEY = 'zambia_monopoly_session_v1';
const NICKNAME_KEY = 'zambia_monopoly_nickname_v1';

function getOrCreateSessionId(): string {
  try {
    const existing = window.localStorage.getItem(SESSION_KEY);
    if (existing) return existing;
    const next =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `zm-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(SESSION_KEY, next);
    return next;
  } catch {
    return `zm-${Date.now()}`;
  }
}

function loadNickname(): string {
  try {
    return window.localStorage.getItem(NICKNAME_KEY) || 'Austin';
  } catch {
    return 'Austin';
  }
}

function saveNickname(name: string): void {
  try {
    window.localStorage.setItem(NICKNAME_KEY, name);
  } catch {
    // Ignore storage errors
  }
}

export function getInviteUrl(code: string): string {
  if (typeof window === 'undefined') return code;
  const url = new URL(window.location.href);
  url.searchParams.set('room', code.toUpperCase());
  return url.toString();
}

export function getRoomCodeFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const raw = new URLSearchParams(window.location.search).get('room');
  if (!raw) return null;
  const clean = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return clean.length >= 4 && clean.length <= 8 ? clean : null;
}

function setRoomCodeInUrl(code: string | null): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  if (code) {
    url.searchParams.set('room', code.toUpperCase());
  } else {
    url.searchParams.delete('room');
  }
  window.history.replaceState({}, '', url.toString());
}

export type OnlineConnectionState = 'idle' | 'connecting' | 'connected' | 'reconnecting';

export function useOnlineRoom() {
  const [sessionId] = useState<string>(() =>
    typeof window !== 'undefined' ? getOrCreateSessionId() : 'server',
  );
  const [nickname, setNicknameState] = useState<string>(() =>
    typeof window !== 'undefined' ? loadNickname() : 'Austin',
  );
  const [activeRoomCode, setActiveRoomCode] = useState<string | null>(null);
  const [room, setRoom] = useState<OnlineClientSnapshot | null>(null);
  const [connectionState, setConnectionState] = useState<OnlineConnectionState>('idle');
  const [error, setError] = useState<string | null>(null);
  const [publicRooms, setPublicRooms] = useState<PublicRoomSummary[]>([]);
  const [loadingPublicRooms, setLoadingPublicRooms] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const reconnectAttemptRef = useRef(0);
  const intentionalCloseRef = useRef(false);
  const nicknameRef = useRef(nickname);
  const publicRoomsInFlightRef = useRef(false);
  const lastPublicRoomsFetchRef = useRef(0);

  useEffect(() => {
    nicknameRef.current = nickname;
  }, [nickname]);

  const setNickname = useCallback((next: string) => {
    nicknameRef.current = next;
    setNicknameState(next);
    saveNickname(next);
  }, []);

  const refreshPublicRooms = useCallback(async () => {
    const now = Date.now();
    if (publicRoomsInFlightRef.current || now - lastPublicRoomsFetchRef.current < 1500) {
      return;
    }
    publicRoomsInFlightRef.current = true;
    lastPublicRoomsFetchRef.current = now;
    setLoadingPublicRooms(true);
    try {
      const res = await fetch('/api/rooms/public');
      if (!res.ok) throw new Error('Unable to load open tables');
      const data = (await res.json()) as { rooms?: PublicRoomSummary[] };
      setPublicRooms(data.rooms ?? []);
    } catch {
      // Offline or Worker not running locally yet
      setPublicRooms([]);
    } finally {
      publicRoomsInFlightRef.current = false;
      setLoadingPublicRooms(false);
    }
  }, []);

  const disconnectSocket = useCallback((sendLeave = false) => {
    intentionalCloseRef.current = true;
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    const existing = wsRef.current;
    wsRef.current = null;
    if (existing) {
      // Detach handlers first so an async close event on an old socket can NEVER
      // clobber a newly opened room socket or yank the user back into an old room!
      existing.onopen = null;
      existing.onmessage = null;
      existing.onerror = null;
      existing.onclose = null;
      if (sendLeave && existing.readyState === WebSocket.OPEN) {
        try {
          existing.send(JSON.stringify({ type: 'LEAVE' } satisfies ClientMessage));
        } catch {
          // Ignore send errors on closing socket
        }
      }
      existing.close();
    }
  }, []);

  const connectToRoom = useCallback(
    (code: string) => {
      disconnectSocket(false);
      intentionalCloseRef.current = false;
      const normalized = code.trim().toUpperCase();
      setActiveRoomCode(normalized);
      setRoomCodeInUrl(normalized);
      setError(null);
      setConnectionState(reconnectAttemptRef.current > 0 ? 'reconnecting' : 'connecting');

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/api/rooms/${normalized}/ws?sessionId=${encodeURIComponent(sessionId)}`;

      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (wsRef.current !== ws) return;
        reconnectAttemptRef.current = 0;
        setConnectionState('connected');
        const joinMsg: ClientMessage = {
          type: 'JOIN',
          sessionId,
          name: nicknameRef.current.trim() || 'Player',
        };
        ws.send(JSON.stringify(joinMsg));
      };

      ws.onmessage = (event) => {
        if (wsRef.current !== ws) return;
        try {
          const msg = JSON.parse(String(event.data)) as ServerMessage;
          if (msg.type === 'ROOM_STATE') {
            setRoom(msg.room);
            setError(null);
          } else if (msg.type === 'ERROR') {
            setError(msg.message);
          }
        } catch {
          // Ignore invalid payloads
        }
      };

      ws.onerror = () => {
        if (wsRef.current !== ws) return;
        setError('Connection error — retrying');
      };

      ws.onclose = () => {
        if (wsRef.current !== ws) return;
        wsRef.current = null;
        if (intentionalCloseRef.current) {
          setConnectionState('idle');
          return;
        }
        setConnectionState('reconnecting');
        const attempt = reconnectAttemptRef.current;
        if (attempt >= 10) {
          setConnectionState('idle');
          setError('Disconnected from table — please refresh or rejoin');
          return;
        }
        reconnectAttemptRef.current = attempt + 1;
        const delayMs = Math.min(15000, 1000 * Math.pow(1.6, Math.min(attempt, 6)));
        reconnectTimerRef.current = window.setTimeout(() => {
          connectToRoom(normalized);
        }, delayMs);
      };
    },
    [disconnectSocket, sessionId],
  );

  const createRoom = useCallback(
    async (visibility: RoomVisibility, rules?: Partial<HouseRules>) => {
      setError(null);
      try {
        const res = await fetch('/api/rooms', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            hostSessionId: sessionId,
            hostName: nicknameRef.current.trim() || 'Host',
            visibility,
            rules,
          }),
        });
        if (!res.ok) {
          throw new Error('Could not create room — make sure the Cloudflare Worker is running');
        }
        const data = (await res.json()) as { code: string };
        reconnectAttemptRef.current = 0;
        connectToRoom(data.code);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to create online room');
      }
    },
    [connectToRoom, sessionId],
  );

  const joinRoom = useCallback(
    async (rawCode: string) => {
      const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (code.length < 4) {
        setError('Enter a valid room code');
        return;
      }
      setError(null);
      try {
        const res = await fetch(`/api/rooms/${code}`);
        if (!res.ok) {
          setError('Room not found — check the code');
          return;
        }
        reconnectAttemptRef.current = 0;
        connectToRoom(code);
      } catch {
        setError('Could not reach online server');
      }
    },
    [connectToRoom],
  );

  const leaveRoom = useCallback(() => {
    disconnectSocket(true);
    setActiveRoomCode(null);
    setRoom(null);
    setConnectionState('idle');
    setError(null);
    setRoomCodeInUrl(null);
  }, [disconnectSocket]);

  const send = useCallback((msg: ClientMessage) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      setError('Reconnecting to table...');
      return;
    }
    ws.send(JSON.stringify(msg));
  }, []);

  useEffect(() => {
    return () => {
      disconnectSocket();
    };
  }, [disconnectSocket]);

  return {
    sessionId,
    nickname,
    setNickname,
    activeRoomCode,
    room,
    connectionState,
    error,
    clearError: () => setError(null),
    publicRooms,
    loadingPublicRooms,
    refreshPublicRooms,
    createRoom,
    joinRoom,
    leaveRoom,
    send,
  };
}
