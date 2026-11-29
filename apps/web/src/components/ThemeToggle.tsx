'use client';

import { Moon, Sun } from 'lucide-react';
import { applyTheme, getCurrentTheme } from '@/lib/theme';

export function ThemeToggle({ className = '' }: { className?: string }) {
  const toggleTheme = () => {
    applyTheme(getCurrentTheme() === 'light' ? 'dark' : 'light');
  };

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label="Toggle light and dark theme"
      title="Toggle light and dark theme"
      className={`inline-flex items-center justify-center min-h-9 w-9 rounded-lg border border-zinc-800 bg-zinc-900/70 text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100 transition-colors cursor-pointer ${className}`}
    >
      <Sun className="theme-icon-light w-4 h-4" aria-hidden="true" />
      <Moon className="theme-icon-dark w-4 h-4" aria-hidden="true" />
    </button>
  );
}
