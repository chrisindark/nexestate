export type ThemeChoice = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'nexestate-theme';
export const THEME_CHANGE_EVENT = 'nexestate-theme-change';

export const THEME_BOOTSTRAP_SCRIPT = `(function(){try{var t=window.localStorage.getItem('${THEME_STORAGE_KEY}');document.documentElement.classList.toggle('theme-light',t==='light')}catch(e){}})();`;

export function getCurrentTheme(): ThemeChoice {
  if (typeof document === 'undefined') return 'dark';
  return document.documentElement.classList.contains('theme-light') ? 'light' : 'dark';
}

export function applyTheme(theme: ThemeChoice): void {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('theme-light', theme === 'light');
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Storage may be unavailable; the in-memory choice still applies.
  }
  window.dispatchEvent(new CustomEvent<ThemeChoice>(THEME_CHANGE_EVENT, { detail: theme }));
}
