'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  fetchActiveSessions,
  revokeOtherSessions,
  revokeSessionById,
} from '@nexestate/api-client';
import type {
  ActiveSessionsResponse,
  RevokeOtherSessionsResponse,
  RevokeSessionResponse,
} from '@nexestate/types';

export function useActiveSessions() {
  const [data, setData] = useState<ActiveSessionsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchActiveSessions();
      setData(res);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Could not load session details.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const signOutOthers = useCallback(
    async (): Promise<RevokeOtherSessionsResponse> => {
      setRevoking(true);
      try {
        const res = await revokeOtherSessions();
        await reload();
        return res;
      } finally {
        setRevoking(false);
      }
    },
    [reload],
  );

  const signOutSession = useCallback(
    async (sessionRecordId: string): Promise<RevokeSessionResponse> => {
      setRevokingId(sessionRecordId);
      try {
        const res = await revokeSessionById(sessionRecordId);
        setData((prev) =>
          prev
            ? {
                ...prev,
                sessions: prev.sessions.filter((s) => s.id !== sessionRecordId),
              }
            : prev,
        );
        return res;
      } finally {
        setRevokingId(null);
      }
    },
    [],
  );

  return {
    data,
    loading,
    error,
    revoking,
    revokingId,
    reload,
    signOutOthers,
    signOutSession,
  };
}
