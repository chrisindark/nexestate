'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  fetchActiveSessions,
  revokeOtherSessions,
} from '@nexestate/api-client';
import type {
  ActiveSessionsResponse,
  RevokeOtherSessionsResponse,
} from '@nexestate/types';

export function useActiveSessions() {
  const [data, setData] = useState<ActiveSessionsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revoking, setRevoking] = useState(false);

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
        return await revokeOtherSessions();
      } finally {
        setRevoking(false);
      }
    },
    [],
  );

  return {
    data,
    loading,
    error,
    revoking,
    reload,
    signOutOthers,
  };
}
