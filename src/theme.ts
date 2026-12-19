export type Theme = 'light' | 'dark';

export interface Palette {
  bg: string;
  panel: string;
  fg: string;
  muted: string;
  border: string;
  fieldBg: string;
  accent: string;
  accentFg: string;
  error: string;
  focus: string;
}

/**
 * Every text color is chosen to clear 4.5:1 against its background
 * (border clears 3:1 as a non-text UI color). test/build.test.ts checks it.
 */
export const PALETTES: Record<Theme, Palette> = {
  light: {
    bg: '#ffffff',
    panel: '#ffffff',
    fg: '#1b1f24',
    muted: '#4b5563',
    border: '#6b7280',
    fieldBg: '#ffffff',
    accent: '#1d4ed8',
    accentFg: '#ffffff',
    error: '#b42318',
    focus: '#1d4ed8',
  },
  dark: {
    bg: '#0f141b',
    panel: '#161d26',
    fg: '#e6e9ee',
    muted: '#a9b4c2',
    border: '#5b6675',
    fieldBg: '#121a23',
    accent: '#9cc0ff',
    accentFg: '#0a1220',
    error: '#ff9b8f',
    focus: '#9cc0ff',
  },
};

export function isTheme(value: string): value is Theme {
  return value === 'light' || value === 'dark';
}

function cssVars(palette: Palette): string {
  return [
    `  --bg: ${palette.bg};`,
    `  --panel: ${palette.panel};`,
    `  --fg: ${palette.fg};`,
    `  --muted: ${palette.muted};`,
    `  --border: ${palette.border};`,
    `  --field-bg: ${palette.fieldBg};`,
    `  --accent: ${palette.accent};`,
    `  --accent-fg: ${palette.accentFg};`,
    `  --error: ${palette.error};`,
    `  --focus: ${palette.focus};`,
  ].join('\n');
}

export function themeCss(): string {
  return [
    ':root {',
    '  color-scheme: light;',
    cssVars(PALETTES.light),
    '}',
    ':root[data-theme="dark"] {',
    '  color-scheme: dark;',
    cssVars(PALETTES.dark),
    '}',
  ].join('\n');
}
