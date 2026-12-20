// Centralized type -> color mapping and helpers

export type SourceType = 'resources' | 'tools' | 'prompts' | 'workspace';

// Tailwind utility class tokens and hex values for runtime styles
export const TYPE_COLORS: Record<SourceType, {
  bg50: string;
  text700: string;
  ring300: string;
  border500: string;
  solid500: string;
}> = {
  resources: {
    bg50: 'bg-blue-50',
    text700: 'text-blue-700',
    ring300: 'ring-blue-300',
    border500: 'border-blue-500',
    solid500: '#3b82f6',
  },
  tools: {
    bg50: 'bg-orange-50',
    text700: 'text-orange-700',
    ring300: 'ring-orange-300',
    border500: 'border-orange-500',
    solid500: '#f59e0b',
  },
  prompts: {
    bg50: 'bg-green-50',
    text700: 'text-green-700',
    ring300: 'ring-green-300',
    border500: 'border-green-500',
    solid500: '#10b981',
  },
  workspace: {
    bg50: 'bg-purple-50',
    text700: 'text-purple-700',
    ring300: 'ring-purple-300',
    border500: 'border-purple-500',
    solid500: '#8b5cf6',
  },
};

// Infer a broad source type for an artifact when possible
export function inferSourceType(opts: {
  activeSourceType?: 'workspace' | 'collection' | 'mcp-server' | null;
  contextType?: string | undefined; // e.g. 'mcp-tool' | 'mcp-prompt'
}): SourceType {
  if (opts.activeSourceType === 'collection') return 'resources';
  if (opts.activeSourceType === 'mcp-server') {
    if (opts.contextType === 'mcp-tool') return 'tools';
    if (opts.contextType === 'mcp-prompt') return 'prompts';
  }
  return 'workspace';
}

/** The share of a type colour its badge's background holds over white (the `22` of `#RRGGBB22`). */
export const BADGE_TINT = 0x22 / 255;
/** The least contrast badge text keeps against its background (WCAG 1.4.3, normal text). */
export const BADGE_CONTRAST = 4.5;

const rgbOf = (hex: string): number[] | null => {
  const h = hex.trim().replace(/^#/, '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  return /^[0-9a-f]{6}$/i.test(full) ? [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) : null;
};
const hexOf = (rgb: number[]): string => `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`;
const luminance = (rgb: number[]): number => {
  const [r, g, b] = rgb.map((c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** The contrast ratio of two colours, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [x, y] = [rgbOf(a), rgbOf(b)].map((c) => luminance(c ?? [0, 0, 0]));
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** A type badge's colours: a tint of the type colour behind it, and the type colour darkened just
 *  enough to read on that tint at BADGE_CONTRAST. A colour that is no hex reads as dark ink. */
export function badgeColors(color: string): { background: string; color: string } {
  const rgb = rgbOf(color);
  if (!rgb) return { background: '#F1F0F5', color: '#1F1D2B' };
  const background = hexOf(rgb.map((c) => 255 - (255 - c) * BADGE_TINT));
  let text = rgb;
  for (let k = 1; contrast(hexOf(text), background) < BADGE_CONTRAST && k <= 20; k += 1) {
    text = rgb.map((c) => c * (1 - k / 20));
  }
  return { background, color: hexOf(text) };
}
