import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Lodge & Guesthouse | Nexestate',
};

export default function LodgeLayout({ children }: { children: React.ReactNode }) {
  return children;
}
