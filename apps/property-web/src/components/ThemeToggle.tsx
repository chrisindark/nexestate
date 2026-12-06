'use client';

import { Moon, Sun } from 'lucide-react';
import { applyTheme, getCurrentTheme } from '@/lib/theme';
import { IconButton, Tooltip } from '@/components/ui';

export function ThemeToggle({ className = '' }: { className?: string }) {
  const toggleTheme = () => {
    applyTheme(getCurrentTheme() === 'light' ? 'dark' : 'light');
  };

  return (
    <Tooltip
      label="Toggle theme"
      description="Switch between dark and light mode"
      placement="bottom"
    >
      <IconButton
        variant="secondary"
        onClick={toggleTheme}
        aria-label="Toggle light and dark theme"
        className={className}
      >
        <Sun className="theme-icon-light h-4 w-4" aria-hidden="true" />
        <Moon className="theme-icon-dark h-4 w-4" aria-hidden="true" />
      </IconButton>
    </Tooltip>
  );
}
