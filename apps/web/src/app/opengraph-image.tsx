import { ImageResponse } from 'next/og';

export const alt = 'Nexestate — Property & Business Operations';
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = 'image/png';

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          backgroundColor: '#09090b',
          color: '#fafafa',
          padding: '64px',
          fontFamily: 'system-ui, sans-serif',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '20px' }}>
          <div
            style={{
              width: '56px',
              height: '56px',
              borderRadius: '14px',
              backgroundColor: '#059669',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '30px',
              fontWeight: 800,
              color: '#ffffff',
            }}
          >
            N
          </div>
          <span style={{ fontSize: '32px', fontWeight: 700, letterSpacing: '-0.02em' }}>
            Nexestate
          </span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', maxWidth: '900px' }}>
          <div
            style={{
              fontSize: '58px',
              fontWeight: 700,
              lineHeight: 1.12,
              letterSpacing: '-0.03em',
            }}
          >
            Your properties, spaces, and daily shop operations in one place.
          </div>
          <div style={{ fontSize: '26px', color: '#a1a1aa', lineHeight: 1.4 }}>
            Organize buildings, floors, and units alongside business occupancy, inventory, and point-of-sale billing.
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '28px', fontSize: '20px', color: '#10b981' }}>
          <span>Properties &amp; Hierarchy</span>
          <span style={{ color: '#3f3f46' }}>•</span>
          <span>Business Occupancy</span>
          <span style={{ color: '#3f3f46' }}>•</span>
          <span>Point of Sale &amp; Cash Register</span>
        </div>
      </div>
    ),
    {
      ...size,
    }
  );
}
