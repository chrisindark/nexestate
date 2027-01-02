import type { Metadata, Viewport } from 'next';
import React from 'react';
import { AuthProvider } from '@nexestate/auth';
import { initSentryStub } from '../lib/pms';
import './globals.css';

initSentryStub('server');

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_SITE_URL ??
      process.env.NEXT_PUBLIC_APP_URL ??
      'http://localhost:3002',
  ),
  title: { default: 'Nexestate PMS — Hospitality Property Management', template: '%s | Nexestate PMS' },
  description: 'Standalone hospitality PMS for hotels, lodges, and dormitories with zero property setup.',
  applicationName: 'Nexestate PMS',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  colorScheme: 'dark',
  themeColor: '#09090b',
};

const PMS_GLOBAL_CSS = `
*{box-sizing:border-box}html{color-scheme:dark}a{color:inherit}
html,body{margin:0;padding:0;min-height:100%;background:#09090b;color:#f4f4f5;font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;line-height:1.5}
.pms-shell{min-height:100vh;display:flex;flex-direction:column;background:#09090b}
.pms-header{position:sticky;top:0;z-index:20;display:flex;align-items:center;justify-content:space-between;gap:.75rem;padding:.75rem 1.25rem;border-bottom:1px solid #27272a;background:rgba(9,9,11,.94)}
.pms-nav{display:flex;align-items:center;gap:.35rem;flex-wrap:wrap}
.pms-brand{font-weight:700;font-size:1rem;text-decoration:none;color:#fff;margin-right:.5rem}.pms-brand span{color:#34d399}
.pms-link{display:inline-flex;align-items:center;gap:.35rem;padding:.4rem .65rem;border-radius:.5rem;border:1px solid transparent;background:transparent;color:#a1a1aa;font-size:.8rem;font-weight:500;text-decoration:none;cursor:pointer}
.pms-link:hover{color:#f4f4f5;background:#18181b}.pms-link.is-active{color:#6ee7b7;border-color:#065f46;background:rgba(5,150,105,.14)}
.pms-main{flex:1;width:100%;max-width:68rem;margin:0 auto;padding:1.5rem 1.25rem 3rem}.pms-card{background:#111113;border:1px solid #27272a;border-radius:1rem;padding:1.5rem}
.pms-auth-wrap{min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:1.5rem;background:radial-gradient(circle at top,#0f2a22,#09090b 55%)}
.pms-auth-card{width:100%;max-width:26rem;background:#111113;border:1px solid #27272a;border-radius:1rem;padding:1.75rem;display:flex;flex-direction:column;gap:1rem}
.pms-auth-card h1{margin:0;font-size:1.4rem;letter-spacing:-.02em}.pms-muted{color:#a1a1aa;font-size:.82rem;margin:0}.pms-small{color:#71717a;font-size:.72rem}
.pms-stack{display:flex;flex-direction:column;gap:.85rem}.pms-row{display:flex;align-items:center;justify-content:space-between;gap:.75rem;flex-wrap:wrap}
.pms-field{display:flex;flex-direction:column;gap:.3rem;font-size:.78rem;color:#a1a1aa}
.pms-input{width:100%;padding:.65rem .75rem;border-radius:.65rem;border:1px solid #3f3f46;background:#09090b;color:#f4f4f5;font-size:.88rem}.pms-input:focus{outline:2px solid #059669;outline-offset:1px;border-color:#059669}
.pms-btn{display:inline-flex;align-items:center;justify-content:center;gap:.4rem;padding:.65rem .9rem;border-radius:.65rem;border:1px solid #065f46;background:#059669;color:#fff;font-size:.84rem;font-weight:600;text-decoration:none;cursor:pointer}
.pms-btn:hover{background:#047857}.pms-btn:disabled{opacity:.6;cursor:not-allowed}
.pms-btn-secondary{background:#18181b;border-color:#3f3f46;color:#e4e4e7}.pms-btn-secondary:hover{background:#27272a}
.pms-btn-ghost{background:transparent;border-color:transparent;color:#a1a1aa}.pms-btn-ghost:hover{background:#18181b;color:#f4f4f5}
.pms-error,.pms-success,.pms-notice{margin:0;padding:.65rem .75rem;border-radius:.65rem;font-size:.78rem;border:1px solid}
.pms-error{border-color:rgba(244,63,94,.35);background:rgba(244,63,94,.12);color:#fecdd3}.pms-success{border-color:rgba(16,185,129,.35);background:rgba(16,185,129,.12);color:#a7f3d0}
.pms-notice{border-color:rgba(245,158,11,.35);background:rgba(245,158,11,.1);color:#fde68a}
.pms-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(13rem,1fr));gap:.85rem}
.pms-badge{display:inline-flex;align-items:center;padding:.15rem .5rem;border-radius:999px;border:1px solid #065f46;background:rgba(5,150,105,.15);color:#6ee7b7;font-size:.68rem;font-weight:600}
.pms-badge-muted{border-color:#3f3f46;background:#18181b;color:#a1a1aa}
.pms-menu-wrap{position:relative}.pms-menu{position:absolute;right:0;top:calc(100% + .4rem);z-index:30;min-width:15rem;background:#111113;border:1px solid #27272a;border-radius:.85rem;padding:.5rem;display:flex;flex-direction:column;gap:.25rem;box-shadow:0 18px 40px rgba(0,0,0,.45)}
.pms-menu-meta{padding:.4rem .5rem .55rem;border-bottom:1px solid #27272a;margin-bottom:.15rem}.pms-menu-meta strong{display:block;font-size:.8rem;color:#f4f4f5}
.pms-footer{border-top:1px solid #18181b;padding:1rem 1.25rem;text-align:center;color:#71717a;font-size:.7rem}
.pms-hero{display:flex;flex-direction:column;gap:1rem;padding:2.5rem 1.25rem;max-width:56rem;margin:0 auto}.pms-hero h1{margin:0;font-size:clamp(1.8rem,4vw,2.6rem);letter-spacing:-.03em}
.pms-feature{padding:1rem;border-radius:.85rem;border:1px solid #27272a;background:#111113}.pms-feature h3{margin:.4rem 0 .25rem;font-size:.92rem}
`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className="h-full">
      <head>
        <style dangerouslySetInnerHTML={{ __html: PMS_GLOBAL_CSS }} />
      </head>
      <body>
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
