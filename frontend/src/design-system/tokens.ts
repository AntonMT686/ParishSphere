/** Design tokens – single source of truth for colours, radii, shadows and typography (docs/07-ui-ux-navigation.md). */
export const palette = {
  light: {
    primary: '#2C3A8C',
    secondary: '#B8862B',
    success: '#1F7A4D',
    warning: '#C26A0A',
    error: '#C0362C',
    info: '#1D6FB8',
    background: '#F3F5F9',
    paper: '#FFFFFF',
    subtle: '#F8F9FC',
    textPrimary: '#121831',
    textSecondary: '#596079',
    divider: '#E3E7EF',
    border: '#D5DBE7',
  },
  dark: {
    primary: '#9AA8FF',
    secondary: '#E3B65A',
    success: '#4CC38A',
    warning: '#F0A04B',
    error: '#F07167',
    info: '#62B0F2',
    background: '#0B1020',
    paper: '#131A31',
    subtle: '#18203B',
    textPrimary: '#E9ECF7',
    textSecondary: '#A3AAC4',
    divider: '#232C4B',
    border: '#2E3860',
  },
} as const;

/** The navigation rail: deep navy in both modes so the shell reads as one frame around the content. */
export const sidebar = {
  light: {
    background: 'linear-gradient(180deg, #121A3D 0%, #0E1533 100%)',
    text: '#C7CEE6',
    muted: '#7D88AD',
    hover: 'rgba(255,255,255,0.06)',
    selected: 'rgba(255,255,255,0.10)',
    selectedText: '#FFFFFF',
    accent: '#E3B65A',
    divider: 'rgba(255,255,255,0.08)',
  },
  dark: {
    background: 'linear-gradient(180deg, #0A0F22 0%, #080C1B 100%)',
    text: '#BFC6DE',
    muted: '#6E7899',
    hover: 'rgba(255,255,255,0.05)',
    selected: 'rgba(154,168,255,0.14)',
    selectedText: '#FFFFFF',
    accent: '#E3B65A',
    divider: 'rgba(255,255,255,0.06)',
  },
} as const;

export const radius = { card: 14, control: 8, chip: 6 } as const;

/** Soft, layered elevation (index = MUI elevation level 0–24). */
export function shadowScale(mode: 'light' | 'dark'): string[] {
  const c = mode === 'light' ? '16, 24, 48' : '0, 0, 0';
  const a = mode === 'light' ? 1 : 2.2;
  const s = (y: number, blur: number, o: number, y2: number, blur2: number, o2: number) =>
    `0 ${y}px ${blur}px rgba(${c}, ${(o * a).toFixed(3)}), 0 ${y2}px ${blur2}px rgba(${c}, ${(o2 * a).toFixed(3)})`;
  const levels = [
    'none',
    s(1, 2, 0.05, 1, 3, 0.06),
    s(2, 4, 0.05, 4, 10, 0.06),
    s(4, 8, 0.05, 8, 20, 0.07),
    s(6, 12, 0.06, 14, 28, 0.08),
  ];
  const top = s(12, 24, 0.08, 24, 48, 0.12);
  return Array.from({ length: 25 }, (_, i) => levels[i] ?? top);
}

export const fontFamily = ['Inter', '"Noto Sans Tamil"', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'].join(
  ',',
);
