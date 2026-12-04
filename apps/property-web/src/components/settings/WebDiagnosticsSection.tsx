'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Activity, Check, ChevronDown, Copy, Trash2 } from 'lucide-react';
import {
  clearWebLogs,
  getWebLogs,
  subscribeWebLogs,
  type WebLogEntry,
} from '@nexestate/supabase';
import { Badge, Button, Card, useToast } from '@/components/ui';

type FilterMode = 'all' | 'supabase' | 'api' | 'errors';

export function WebDiagnosticsSection() {
  const toast = useToast();
  const [expanded, setExpanded] = useState(false);
  const [filter, setFilter] = useState<FilterMode>('all');
  const [logs, setLogs] = useState<WebLogEntry[]>(() => getWebLogs());
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setLogs(getWebLogs());
    return subscribeWebLogs((entries) => {
      setLogs(entries);
    });
  }, []);

  const filteredLogs = useMemo(() => {
    if (filter === 'supabase') return logs.filter((l) => l.kind === 'supabase');
    if (filter === 'api') return logs.filter((l) => l.kind === 'api');
    if (filter === 'errors') {
      return logs.filter((l) => !l.ok || l.level === 'error' || l.level === 'warn');
    }
    return logs;
  }, [logs, filter]);

  const supabaseErrorCount = useMemo(
    () => logs.filter((l) => l.kind === 'supabase' && !l.ok).length,
    [logs],
  );

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(filteredLogs, null, 2));
      setCopied(true);
      toast.success('Diagnostics logs copied');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error('Could not copy diagnostics logs');
    }
  };

  return (
    <Card padding="lg" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Activity className="w-4 h-4 text-emerald-400" aria-hidden="true" />
          <div>
            <h2 className="text-base font-semibold text-zinc-100">
              Web &amp; Supabase Request Activity
            </h2>
            <p className="text-xs text-zinc-400">
              Inspect direct browser Supabase auth calls and correlated API requests from this session.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {supabaseErrorCount > 0 && (
            <Badge variant="danger">{supabaseErrorCount} Supabase errors</Badge>
          )}
          <Badge variant="neutral">{logs.length} captured</Badge>
        </div>
      </div>

      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((prev) => !prev)}
        className="inline-flex items-center gap-1.5 min-h-9 text-xs font-medium text-zinc-400 hover:text-zinc-100 transition-colors cursor-pointer"
      >
        <ChevronDown
          className={`w-4 h-4 transition-transform ${expanded ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
        <span>{expanded ? 'Hide request & response log' : 'Show request & response log'}</span>
      </button>

      {expanded && (
        <div className="space-y-3 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'supabase', label: 'Supabase' },
                  { id: 'api', label: 'API' },
                  { id: 'errors', label: 'Errors' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                    filter === tab.id
                      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                      : 'border-zinc-800 bg-zinc-950/60 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleCopyJson}
                disabled={filteredLogs.length === 0}
              >
                {copied ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>Copy JSON</span>
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => clearWebLogs()}
                disabled={logs.length === 0}
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Clear</span>
              </Button>
            </div>
          </div>

          {filteredLogs.length === 0 ? (
            <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-4 text-xs text-zinc-400">
              No matching requests captured in this browser session yet.
            </div>
          ) : (
            <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
              {filteredLogs.map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-3 text-xs space-y-1.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <Badge variant={entry.kind === 'supabase' ? 'accent' : 'neutral'}>
                        {entry.kind}
                      </Badge>
                      <Badge variant={entry.ok ? 'success' : 'danger'}>
                        {entry.status !== null ? entry.status : 'NET_ERR'}
                      </Badge>
                      <span className="font-mono font-semibold text-zinc-200">
                        {entry.method}
                      </span>
                      <span className="font-mono text-zinc-300 truncate">
                        {entry.operation}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-zinc-500">
                      {entry.durationMs}ms · {new Date(entry.timestamp).toLocaleTimeString()}
                    </span>
                  </div>

                  <p className="font-mono text-[11px] text-zinc-400 break-all">
                    {entry.url}
                  </p>

                  {entry.errorMessage && (
                    <p className="text-rose-300 text-xs">{entry.errorMessage}</p>
                  )}

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-zinc-500 font-mono">
                    <span>cid: {entry.correlationId}</span>
                    {entry.organizationId && <span>org: {entry.organizationId}</span>}
                    {entry.userId && <span>user: {entry.userId}</span>}
                  </div>

                  {(entry.requestSummary || entry.responseSummary) && (
                    <pre className="mt-1 rounded-lg bg-black/40 border border-zinc-800/70 p-2 text-[11px] text-zinc-300 overflow-x-auto">
                      {JSON.stringify(
                        {
                          ...(entry.requestSummary ? { request: entry.requestSummary } : {}),
                          ...(entry.responseSummary ? { response: entry.responseSummary } : {}),
                        },
                        null,
                        2,
                      )}
                    </pre>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
