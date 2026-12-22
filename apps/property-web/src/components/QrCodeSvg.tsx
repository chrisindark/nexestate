'use client';

import React, { useMemo } from 'react';
import QRCode from 'qrcode';

/**
 * Renders a crisp vector QR code directly as React SVG elements
 * (zero `dangerouslySetInnerHTML`, zero `data:` CSP requirements).
 */
export function QrCodeSvg({
  value,
  size = 200,
  label = 'UPI payment QR code',
}: {
  value: string;
  size?: number;
  label?: string;
}) {
  const matrix = useMemo(() => {
    try {
      const qr = QRCode.create(value, { errorCorrectionLevel: 'M' });
      return qr.modules;
    } catch {
      return null;
    }
  }, [value]);

  if (!matrix) return null;

  const count = matrix.size;
  const quiet = 2;
  const viewSize = count + quiet * 2;
  const rects: React.ReactNode[] = [];

  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (matrix.get(row, col)) {
        rects.push(
          <rect
            key={`${row}-${col}`}
            x={col + quiet}
            y={row + quiet}
            width={1}
            height={1}
          />,
        );
      }
    }
  }

  return (
    <svg
      role="img"
      aria-label={label}
      width={size}
      height={size}
      viewBox={`0 0 ${viewSize} ${viewSize}`}
      className="rounded-lg bg-white p-2 shadow-sm"
    >
      <rect width={viewSize} height={viewSize} fill="#ffffff" />
      <g fill="#09090b">{rects}</g>
    </svg>
  );
}
