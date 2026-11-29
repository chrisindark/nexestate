'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Flashlight,
  RefreshCw,
  SwitchCamera,
} from 'lucide-react';
import { Badge, Button, Modal } from '@/components/ui';

interface NativeBarcodeResult {
  rawValue?: string;
}

interface NativeBarcodeDetector {
  detect(source: HTMLVideoElement): Promise<NativeBarcodeResult[]>;
}

interface NativeBarcodeDetectorConstructor {
  new (options?: { formats?: string[] }): NativeBarcodeDetector;
  getSupportedFormats?: () => Promise<string[]>;
}

const DESIRED_FORMATS = [
  'ean_13',
  'ean_8',
  'upc_a',
  'upc_e',
  'code_128',
  'code_39',
  'itf',
  'qr_code',
];

export interface CameraBarcodeModalProps {
  open: boolean;
  onClose: () => void;
  onDetected: (barcode: string) => void;
  /**
   * 'continuous' keeps the camera open for rapid multi-item POS scanning;
   * 'single' closes immediately after capturing one barcode (ideal for Inventory form lookup).
   */
  mode?: 'continuous' | 'single';
  title?: string;
  description?: string;
  lastScannedLabel?: string | null;
}

export function CameraBarcodeModal({
  open,
  onClose,
  onDetected,
  mode = 'continuous',
  title = 'Scan barcode with camera',
  description = 'Point your phone or webcam at a product barcode (EAN-13, UPC, Code-128).',
  lastScannedLabel,
}: CameraBarcodeModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const zxingControlsRef = useRef<{ stop: () => void } | null>(null);
  const rafRef = useRef<number | null>(null);
  const activeRunIdRef = useRef<number>(0);
  const onDetectedRef = useRef(onDetected);
  const cooldownMapRef = useRef<Map<string, number>>(new Map());

  const [engineLabel, setEngineLabel] = useState<'native' | 'zxing' | null>(null);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchEnabled, setTorchEnabled] = useState(false);
  const [scanCount, setScanCount] = useState(0);
  const [lastCode, setLastCode] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isStarting, setIsStarting] = useState(false);

  useEffect(() => {
    onDetectedRef.current = onDetected;
  }, [onDetected]);

  const stopCamera = useCallback(() => {
    activeRunIdRef.current += 1;
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (zxingControlsRef.current) {
      try {
        zxingControlsRef.current.stop();
      } catch {
        // ignore stop errors
      }
      zxingControlsRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setTorchEnabled(false);
    setTorchSupported(false);
  }, []);

  const handleBarcodeHit = useCallback(
    (rawCode: string) => {
      const code = rawCode.trim();
      if (!code) return;

      const now = Date.now();
      const lastHit = cooldownMapRef.current.get(code) ?? 0;
      if (now - lastHit < 1400) {
        return;
      }
      cooldownMapRef.current.set(code, now);

      setLastCode(code);
      setScanCount((c) => c + 1);
      onDetectedRef.current(code);

      if (mode === 'single') {
        stopCamera();
        onClose();
      }
    },
    [mode, onClose, stopCamera],
  );

  const startCamera = useCallback(async () => {
    if (!open) return;
    stopCamera();
    const runId = activeRunIdRef.current;
    setCameraError(null);
    setIsStarting(true);

    if (typeof window === 'undefined') {
      setIsStarting(false);
      return;
    }

    if (!window.isSecureContext) {
      setCameraError(
        'Camera access requires HTTPS (or localhost on the same device). When deployed on Vercel it works automatically; on local LAN HTTP, use a USB/Bluetooth infrared scanner or open via HTTPS.',
      );
      setIsStarting(false);
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('Camera API is not supported in this browser.');
      setIsStarting(false);
      return;
    }

    try {
      const videoConstraint: MediaTrackConstraints = selectedDeviceId
        ? { deviceId: { exact: selectedDeviceId } }
        : {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          };

      const stream = await navigator.mediaDevices.getUserMedia({
        video: videoConstraint,
        audio: false,
      });

      if (activeRunIdRef.current !== runId) {
        for (const t of stream.getTracks()) t.stop();
        return;
      }

      streamRef.current = stream;

      const track = stream.getVideoTracks()[0];
      if (track && typeof track.getCapabilities === 'function') {
        const caps = track.getCapabilities() as MediaTrackCapabilities & {
          torch?: boolean;
        };
        setTorchSupported(Boolean(caps?.torch));
      }

      if (navigator.mediaDevices.enumerateDevices) {
        const allDevices = await navigator.mediaDevices.enumerateDevices();
        setDevices(allDevices.filter((d) => d.kind === 'videoinput'));
      }

      const videoEl = videoRef.current;
      if (!videoEl) {
        setIsStarting(false);
        return;
      }
      videoEl.srcObject = stream;
      await videoEl.play();

      // Prefer Chrome Android's native BarcodeDetector API when available & supports EAN-13
      const BarcodeDetectorCtor = (
        window as unknown as { BarcodeDetector?: NativeBarcodeDetectorConstructor }
      ).BarcodeDetector;

      let useNative = false;
      let detectorFormats = DESIRED_FORMATS;

      if (BarcodeDetectorCtor) {
        try {
          const supported = BarcodeDetectorCtor.getSupportedFormats
            ? await BarcodeDetectorCtor.getSupportedFormats()
            : DESIRED_FORMATS;
          const filtered = DESIRED_FORMATS.filter((f) => supported.includes(f));
          if (filtered.length > 0) {
            detectorFormats = filtered;
            useNative = true;
          }
        } catch {
          useNative = false;
        }
      }

      if (useNative && BarcodeDetectorCtor) {
        setEngineLabel('native');
        const detector = new BarcodeDetectorCtor({ formats: detectorFormats });
        let lastDetectMs = 0;

        const tick = async () => {
          if (!streamRef.current || !videoRef.current) return;
          const now = performance.now();
          if (now - lastDetectMs >= 120 && videoRef.current.readyState >= 2) {
            lastDetectMs = now;
            try {
              const results = await detector.detect(videoRef.current);
              if (results.length > 0 && results[0].rawValue) {
                handleBarcodeHit(results[0].rawValue);
              }
            } catch {
              // ignore transient frame decode errors
            }
          }
          rafRef.current = requestAnimationFrame(() => {
            void tick();
          });
        };

        rafRef.current = requestAnimationFrame(() => {
          void tick();
        });
      } else {
        setEngineLabel('zxing');
        const { BrowserMultiFormatReader } = await import('@zxing/browser');
        const reader = new BrowserMultiFormatReader();
        const controls = await reader.decodeFromStream(
          stream,
          videoEl,
          (result) => {
            if (result) {
              handleBarcodeHit(result.getText());
            }
          },
        );
        zxingControlsRef.current = controls;
      }
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to access camera. Check browser camera permissions.';
      setCameraError(msg);
      stopCamera();
    } finally {
      if (activeRunIdRef.current === runId) {
        setIsStarting(false);
      }
    }
  }, [open, selectedDeviceId, handleBarcodeHit, stopCamera]);

  useEffect(() => {
    if (open) {
      setScanCount(0);
      setLastCode(null);
      cooldownMapRef.current.clear();
      void startCamera();
    } else {
      stopCamera();
    }
    return () => stopCamera();
  }, [open, startCamera, stopCamera]);

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const next = !torchEnabled;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchEnabled(next);
    } catch {
      // Ignore unsupported constraint failure
    }
  };

  const switchToNextCamera = () => {
    if (devices.length < 2) return;
    const currentIdx = devices.findIndex((d) => d.deviceId === selectedDeviceId);
    const nextIdx = currentIdx < 0 ? 0 : (currentIdx + 1) % devices.length;
    setSelectedDeviceId(devices[nextIdx].deviceId);
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        stopCamera();
        onClose();
      }}
      title={title}
      description={description}
      size="md"
      footer={
        <div className="w-full flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {torchSupported && (
              <Button
                type="button"
                variant={torchEnabled ? 'primary' : 'secondary'}
                size="sm"
                onClick={toggleTorch}
              >
                <Flashlight className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{torchEnabled ? 'Light on' : 'Flash'}</span>
              </Button>
            )}
            {devices.length > 1 && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={switchToNextCamera}
              >
                <SwitchCamera className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Switch camera</span>
              </Button>
            )}
          </div>
          <Button
            type="button"
            variant="primary"
            size="md"
            onClick={() => {
              stopCamera();
              onClose();
            }}
          >
            Done
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        {cameraError ? (
          <div
            role="alert"
            className="p-4 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-200 text-xs space-y-3"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{cameraError}</span>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void startCamera()}
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Retry camera</span>
            </Button>
          </div>
        ) : (
          <div className="relative rounded-xl overflow-hidden bg-black border border-zinc-800 aspect-[4/3]">
            <video
              ref={videoRef}
              playsInline
              muted
              className="w-full h-full object-cover"
            />
            {/* Target Aim Reticle */}
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="w-3/4 h-28 rounded-xl border-2 border-emerald-400/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)] relative">
                <div className="absolute inset-x-3 top-1/2 h-0.5 bg-emerald-400/70" />
              </div>
            </div>

            <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2">
              <Badge variant="neutral">
                <Camera className="w-3 h-3 mr-1 text-emerald-400" aria-hidden="true" />
                <span>
                  {isStarting
                    ? 'Starting camera...'
                    : engineLabel === 'native'
                      ? 'Native Scanner'
                      : 'ZXing Scanner'}
                </span>
              </Badge>
              {mode === 'continuous' && scanCount > 0 && (
                <Badge variant="success">
                  {scanCount} {scanCount === 1 ? 'scan' : 'scans'}
                </Badge>
              )}
            </div>
          </div>
        )}

        {lastCode && (
          <div className="p-3 rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-xs flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <span className="font-mono font-semibold text-emerald-200">{lastCode}</span>
                {lastScannedLabel && (
                  <p className="text-zinc-300 truncate">{lastScannedLabel}</p>
                )}
              </div>
            </div>
            <span className="text-[11px] text-emerald-300 shrink-0">Captured</span>
          </div>
        )}
      </div>
    </Modal>
  );
}
