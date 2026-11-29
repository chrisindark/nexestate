'use client';

import React, { useEffect, useState } from 'react';
import { AlertTriangle, RefreshCw, X } from 'lucide-react';
import { useAuth } from '@/context/auth-context';
import { Button, IconButton } from '@/components/ui';

export function ProfileStatusBanner() {
  const { user, profileError, refreshProfile } = useAuth();
  const [dismissed, setDismissed] = useState(false);
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    if (!profileError) {
      setDismissed(false);
    }
  }, [profileError]);

  if (!user || !profileError || dismissed) {
    return null;
  }

  const handleRetry = async () => {
    setRetrying(true);
    try {
      await refreshProfile();
    } finally {
      setRetrying(false);
    }
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="border-b border-amber-500/25 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200 print:hidden"
    >
      <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
          <span>
            Unable to sync workspace profile details right now. Core features remain available.
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <Button
            variant="secondary"
            size="sm"
            loading={retrying}
            onClick={handleRetry}
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Retry</span>
          </Button>
          <IconButton
            aria-label="Dismiss profile sync warning"
            onClick={() => setDismissed(true)}
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </IconButton>
        </div>
      </div>
    </div>
  );
}
