'use client';

import { useEffect, useRef, useState } from 'react';

interface UseBarcodeScannerOptions {
  onScan: (barcode: string) => void;
  minChars?: number;
  maxDelayMs?: number;
  autoSubmitDelayMs?: number;
  autoSubmitMinChars?: number;
  enabled?: boolean;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

export function useBarcodeScanner({
  onScan,
  minChars = 4,
  maxDelayMs = 80,
  autoSubmitDelayMs = 180,
  autoSubmitMinChars = 6,
  enabled = true,
}: UseBarcodeScannerOptions) {
  const [lastScanned, setLastScanned] = useState<string | null>(null);
  const bufferRef = useRef<string>('');
  const lastTimeRef = useRef<number>(0);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onScanRef = useRef(onScan);

  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  useEffect(() => {
    const clearIdleTimer = () => {
      if (idleTimerRef.current !== null) {
        clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
    };

    if (!enabled) {
      clearIdleTimer();
      bufferRef.current = '';
      return;
    }

    const flushBuffer = () => {
      clearIdleTimer();
      const barcode = bufferRef.current.trim();
      bufferRef.current = '';
      if (barcode.length >= minChars) {
        setLastScanned(barcode);
        onScanRef.current(barcode);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      // Let focused inputs, textareas, and selects handle their own typing and auto-detect
      if (isEditableElement(e.target)) {
        clearIdleTimer();
        bufferRef.current = '';
        return;
      }

      if (
        e.key === 'Shift' ||
        e.key === 'Control' ||
        e.key === 'Alt' ||
        e.key === 'Meta'
      ) {
        return;
      }

      const now = Date.now();
      const elapsed = now - lastTimeRef.current;
      lastTimeRef.current = now;

      if (bufferRef.current.length > 0 && elapsed > maxDelayMs) {
        clearIdleTimer();
        bufferRef.current = '';
      }

      const isTerminator =
        e.key === 'Enter' ||
        (e.key === 'Tab' &&
          bufferRef.current.length >= minChars &&
          elapsed <= maxDelayMs);

      if (isTerminator) {
        if (bufferRef.current.trim().length >= minChars) {
          e.preventDefault();
          flushBuffer();
        } else {
          clearIdleTimer();
          bufferRef.current = '';
        }
      } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        bufferRef.current += e.key;
        clearIdleTimer();
        if (bufferRef.current.trim().length >= autoSubmitMinChars) {
          idleTimerRef.current = setTimeout(() => {
            if (bufferRef.current.trim().length >= autoSubmitMinChars) {
              flushBuffer();
            }
          }, autoSubmitDelayMs);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      clearIdleTimer();
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [enabled, minChars, maxDelayMs, autoSubmitDelayMs, autoSubmitMinChars]);

  return { lastScanned };
}
