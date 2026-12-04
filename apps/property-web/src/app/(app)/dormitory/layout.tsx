import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Dormitory | Nexestate',
};

export default function DormitoryLayout({ children }: { children: React.ReactNode }) {
  return children;
}
