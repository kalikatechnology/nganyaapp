import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ClientWsMessage,
  LocationReport,
  Nganya,
  ServerWsMessage,
  TransitRoute,
} from '../types';

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting';

export function useRadaSocket() {
  const [routes, setRoutes] = useState<TransitRoute[]>([]);
  const [nganyas, setNganyas] = useState<Nganya[]>([]);
  const [reports, setReports] = useState<LocationReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [connectionStatus, setConnectionStatus] =
    useState<ConnectionStatus>('connecting');

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);

  const applyInitialState = useCallback(async () => {
    try {
      const res = await fetch('/api/state');
      if (!res.ok) throw new Error('Failed to fetch initial fleet state');
      const data = await res.json();
      setRoutes(data.routes ?? []);
      setNganyas(data.nganyas ?? []);
      setReports(data.reports ?? []);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let unmounted = false;
    applyInitialState();

    function connect() {
      if (unmounted) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (unmounted) return;
        setConnectionStatus('connected');
        setError(null);
      };

      ws.onmessage = (event) => {
        if (unmounted) return;
        try {
          const msg = JSON.parse(event.data) as ServerWsMessage;
          if (msg.type === 'state:init' || msg.type === 'state:sync') {
            setRoutes(msg.payload.routes);
            setNganyas(msg.payload.nganyas);
            setReports(msg.payload.reports);
            setLoading(false);
          } else if (msg.type === 'nganya:telemetry') {
            setNganyas((prev) => {
              const idx = prev.findIndex((n) => n.id === msg.nganya.id);
              if (idx === -1) return [...prev, msg.nganya];
              const next = [...prev];
              next[idx] = msg.nganya;
              return next;
            });
          }
        } catch {
          // Ignore malformed WS frame
        }
      };

      ws.onclose = () => {
        if (unmounted) return;
        setConnectionStatus('reconnecting');
        reconnectTimerRef.current = window.setTimeout(connect, 2000);
      };

      ws.onerror = () => {
        ws.close();
      };
    }

    connect();

    return () => {
      unmounted = true;
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
      }
      wsRef.current?.close();
    };
  }, [applyInitialState]);

  const sendCrewMessage = useCallback((msg: ClientWsMessage): boolean => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    ws.send(JSON.stringify(msg));
    return true;
  }, []);

  return {
    routes,
    nganyas,
    reports,
    loading,
    error,
    connectionStatus,
    sendCrewMessage,
    refreshState: applyInitialState,
  };
}
