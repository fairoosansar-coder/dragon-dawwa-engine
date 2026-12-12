/**
 * Museum-grade 1080×1350 Islamic calligraphic share poster.
 * Zero-dependency canvas renderer (uses document.fonts when available).
 * Seven named luxury editorial themes — never a single shared palette.
 */

import { wrapWords } from '../../lib/verseShare.ts';
import type { Lang } from '../../shared/sources.ts';

export const POSTER_WIDTH = 1080;
export const POSTER_HEIGHT = 1350;
export const POSTER_BRAND_SITE = 'openpassage.page';
export const POSTER_BRAND_NAME = 'DRAGON DAWWA';

/** localStorage key for last Share Poster theme choice (`theme-id` or `random`). */
export const POSTER_THEME_STORAGE_KEY = 'open-passage.poster-theme';

const OUTER_FRAME = 36;
const INNER_FRAME = 46;
const CONTENT_PAD_X = 88;
const CONTENT_WIDTH = POSTER_WIDTH - CONTENT_PAD_X * 2;

export type PosterThemeId =
  | 'emerald-noir'
  | 'lapis-night'
  | 'rosewood-mihrab'
  | 'ink-and-brass'
  | 'malachite-vault'
  | 'saffron-obsidian'
  | 'azure-minaret';

export type PosterThemeChoice = PosterThemeId | 'random';

export interface PosterThemePalette {
  id: PosterThemeId;
  /** Display name for the theme picker. */
  name: string;
  /** Short label under the swatch. */
  shortName: string;
  /** Outer radial stop (lighter / ambient). */
  bgOuter: string;
  /** Inner radial stop (deepest field). */
  bgInner: string;
  /** Primary metal / ink accent. */
  gold: string;
  /** Soft arabesque + Rub el Hizb fill (rgba). */
  goldSoft: string;
  /** Ambient glow behind Arabic (center stop rgba). */
  goldGlowCore: string;
  /** Mid glow stop. */
  goldGlowMid: string;
  /** Outer frame stroke. */
  frameOuter: string;
  /** Inner frame stroke. */
  frameInner: string;
  /** Crest / brand / divider metal. */
  metalSolid: string;
  /** Crest hairline + divider stroke. */
  metalLine: string;
  /** Corner diamond fill. */
  diamond: string;
  /** Arabic glyph fill. */
  arabic: string;
  /** Arabic soft shadow. */
  arabicShadow: string;
  /** Translation / meaning fill. */
  ivory: string;
  /** Crest subtitle. */
  subtitle: string;
  /** DD medallion fill / strokes / glyph. */
  medallionFill: string;
  medallionStroke: string;
  medallionRing: string;
  medallionText: string;
  /** Theme picker swatch (solid chip). */
  swatch: string;
  /** Optional second swatch ring color. */
  swatchAccent: string;
}

/**
 * Seven distinct luxury Islamic editorial palettes.
 * Intentionally avoids generic purple-on-white and warm-cream AI defaults.
 */
export const POSTER_THEMES: readonly PosterThemePalette[] = [
  {
    id: 'emerald-noir',
    name: 'Emerald Noir',
    shortName: 'Emerald',
    bgOuter: '#08291f',
    bgInner: '#03130e',
    gold: '#D4AF37',
    goldSoft: 'rgba(212, 175, 55, 0.14)',
    goldGlowCore: 'rgba(212, 175, 55, 0.16)',
    goldGlowMid: 'rgba(212, 175, 55, 0.05)',
    frameOuter: 'rgba(212, 175, 55, 0.62)',
    frameInner: 'rgba(212, 175, 55, 0.32)',
    metalSolid: '#D4AF37',
    metalLine: 'rgba(212, 175, 55, 0.4)',
    diamond: 'rgba(212, 175, 55, 0.7)',
    arabic: '#FFFFFF',
    arabicShadow: 'rgba(212, 175, 55, 0.28)',
    ivory: '#f4f1ea',
    subtitle: 'rgba(244, 241, 234, 0.55)',
    medallionFill: '#073C30',
    medallionStroke: '#C6A15A',
    medallionRing: '#E6D3A1',
    medallionText: '#F6E7C1',
    swatch: '#08291f',
    swatchAccent: '#D4AF37',
  },
  {
    id: 'lapis-night',
    name: 'Lapis Night',
    shortName: 'Lapis',
    bgOuter: '#0b1f45',
    bgInner: '#040a18',
    gold: '#C9A64B',
    goldSoft: 'rgba(201, 166, 75, 0.15)',
    goldGlowCore: 'rgba(120, 160, 220, 0.14)',
    goldGlowMid: 'rgba(201, 166, 75, 0.05)',
    frameOuter: 'rgba(201, 166, 75, 0.58)',
    frameInner: 'rgba(160, 190, 230, 0.28)',
    metalSolid: '#C9A64B',
    metalLine: 'rgba(201, 166, 75, 0.42)',
    diamond: 'rgba(201, 166, 75, 0.72)',
    arabic: '#F7F4EC',
    arabicShadow: 'rgba(120, 160, 220, 0.32)',
    ivory: '#DCE4F0',
    subtitle: 'rgba(220, 228, 240, 0.58)',
    medallionFill: '#0A1840',
    medallionStroke: '#C9A64B',
    medallionRing: '#9BB4D8',
    medallionText: '#E8D9A8',
    swatch: '#0b1f45',
    swatchAccent: '#C9A64B',
  },
  {
    id: 'rosewood-mihrab',
    name: 'Rosewood Mihrab',
    shortName: 'Rosewood',
    bgOuter: '#3a141c',
    bgInner: '#14070b',
    gold: '#D4A574',
    goldSoft: 'rgba(212, 165, 116, 0.16)',
    goldGlowCore: 'rgba(180, 70, 80, 0.18)',
    goldGlowMid: 'rgba(212, 165, 116, 0.06)',
    frameOuter: 'rgba(212, 165, 116, 0.6)',
    frameInner: 'rgba(212, 165, 116, 0.3)',
    metalSolid: '#D4A574',
    metalLine: 'rgba(212, 165, 116, 0.42)',
    diamond: 'rgba(212, 165, 116, 0.75)',
    arabic: '#FFF8F0',
    arabicShadow: 'rgba(212, 165, 116, 0.3)',
    ivory: '#F2E0D0',
    subtitle: 'rgba(242, 224, 208, 0.58)',
    medallionFill: '#2A0E14',
    medallionStroke: '#D4A574',
    medallionRing: '#E8C4A0',
    medallionText: '#F5E0C8',
    swatch: '#3a141c',
    swatchAccent: '#D4A574',
  },
  {
    id: 'ink-and-brass',
    name: 'Ink & Brass',
    shortName: 'Brass',
    bgOuter: '#1c1812',
    bgInner: '#080706',
    gold: '#B8923A',
    goldSoft: 'rgba(184, 146, 58, 0.16)',
    goldGlowCore: 'rgba(184, 146, 58, 0.14)',
    goldGlowMid: 'rgba(184, 146, 58, 0.04)',
    frameOuter: 'rgba(184, 146, 58, 0.64)',
    frameInner: 'rgba(184, 146, 58, 0.34)',
    metalSolid: '#C9A24A',
    metalLine: 'rgba(184, 146, 58, 0.45)',
    diamond: 'rgba(201, 162, 74, 0.78)',
    arabic: '#F5F0E4',
    arabicShadow: 'rgba(184, 146, 58, 0.26)',
    ivory: '#E8DFC8',
    subtitle: 'rgba(232, 223, 200, 0.55)',
    medallionFill: '#14110C',
    medallionStroke: '#B8923A',
    medallionRing: '#D4BC7A',
    medallionText: '#EAD9A8',
    swatch: '#1c1812',
    swatchAccent: '#B8923A',
  },
  {
    id: 'malachite-vault',
    name: 'Malachite Vault',
    shortName: 'Malachite',
    bgOuter: '#0a322c',
    bgInner: '#021612',
    gold: '#E0C070',
    goldSoft: 'rgba(224, 192, 112, 0.14)',
    goldGlowCore: 'rgba(40, 160, 130, 0.16)',
    goldGlowMid: 'rgba(224, 192, 112, 0.05)',
    frameOuter: 'rgba(224, 192, 112, 0.58)',
    frameInner: 'rgba(80, 180, 150, 0.28)',
    metalSolid: '#E0C070',
    metalLine: 'rgba(224, 192, 112, 0.4)',
    diamond: 'rgba(224, 192, 112, 0.72)',
    arabic: '#FFFFFF',
    arabicShadow: 'rgba(40, 160, 130, 0.3)',
    ivory: '#E6F2EC',
    subtitle: 'rgba(230, 242, 236, 0.58)',
    medallionFill: '#064038',
    medallionStroke: '#E0C070',
    medallionRing: '#A8D4C0',
    medallionText: '#F0E2B0',
    swatch: '#0a322c',
    swatchAccent: '#E0C070',
  },
  {
    id: 'saffron-obsidian',
    name: 'Saffron Obsidian',
    shortName: 'Saffron',
    bgOuter: '#1a1206',
    bgInner: '#070503',
    gold: '#E8A317',
    goldSoft: 'rgba(232, 163, 23, 0.15)',
    goldGlowCore: 'rgba(232, 163, 23, 0.18)',
    goldGlowMid: 'rgba(232, 163, 23, 0.05)',
    frameOuter: 'rgba(232, 163, 23, 0.62)',
    frameInner: 'rgba(232, 163, 23, 0.3)',
    metalSolid: '#E8A317',
    metalLine: 'rgba(232, 163, 23, 0.45)',
    diamond: 'rgba(232, 163, 23, 0.78)',
    arabic: '#FFF8E8',
    arabicShadow: 'rgba(232, 163, 23, 0.32)',
    ivory: '#F5E6C0',
    subtitle: 'rgba(245, 230, 192, 0.58)',
    medallionFill: '#120C04',
    medallionStroke: '#E8A317',
    medallionRing: '#F0C866',
    medallionText: '#FFE8B0',
    swatch: '#1a1206',
    swatchAccent: '#E8A317',
  },
  {
    id: 'azure-minaret',
    name: 'Azure Minaret',
    shortName: 'Azure',
    bgOuter: '#0c2c3a',
    bgInner: '#041018',
    gold: '#D4B56A',
    goldSoft: 'rgba(212, 181, 106, 0.14)',
    goldGlowCore: 'rgba(60, 140, 170, 0.16)',
    goldGlowMid: 'rgba(212, 181, 106, 0.05)',
    frameOuter: 'rgba(212, 181, 106, 0.58)',
    frameInner: 'rgba(100, 170, 190, 0.28)',
    metalSolid: '#D4B56A',
    metalLine: 'rgba(212, 181, 106, 0.4)',
    diamond: 'rgba(212, 181, 106, 0.72)',
    arabic: '#F5FBFF',
    arabicShadow: 'rgba(60, 140, 170, 0.3)',
    ivory: '#D8E8EE',
    subtitle: 'rgba(216, 232, 238, 0.58)',
    medallionFill: '#0A2834',
    medallionStroke: '#D4B56A',
    medallionRing: '#9CC8D4',
    medallionText: '#EDE0B8',
    swatch: '#0c2c3a',
    swatchAccent: '#D4B56A',
  },
] as const;

const THEME_BY_ID: Record<PosterThemeId, PosterThemePalette> = Object.fromEntries(
  POSTER_THEMES.map(theme => [theme.id, theme]),
) as Record<PosterThemeId, PosterThemePalette>;

export function isPosterThemeId(value: unknown): value is PosterThemeId {
  return typeof value === 'string' && value in THEME_BY_ID;
}

export function isPosterThemeChoice(value: unknown): value is PosterThemeChoice {
  return value === 'random' || isPosterThemeId(value);
}

export function getPosterTheme(id: PosterThemeId): PosterThemePalette {
  return THEME_BY_ID[id];
}

export function pickRandomPosterTheme(excludeId?: PosterThemeId): PosterThemePalette {
  const pool = excludeId ? POSTER_THEMES.filter(theme => theme.id !== excludeId) : [...POSTER_THEMES];
  const index = Math.floor(Math.random() * pool.length);
  return pool[index] ?? POSTER_THEMES[0];
}

/** Resolve a stored / UI choice into a concrete palette for one PNG render. */
export function resolvePosterTheme(choice: PosterThemeChoice = 'random'): PosterThemePalette {
  if (choice === 'random') return pickRandomPosterTheme();
  return getPosterTheme(choice);
}

export function loadStoredPosterThemeChoice(): PosterThemeChoice {
  try {
    // Accessing localStorage can throw SecurityError when storage is blocked.
    if (typeof localStorage === 'undefined') return 'random';
    const raw = localStorage.getItem(POSTER_THEME_STORAGE_KEY);
    if (isPosterThemeChoice(raw)) return raw;
  } catch {
    // private mode / blocked storage
  }
  return 'random';
}

export function storePosterThemeChoice(choice: PosterThemeChoice): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(POSTER_THEME_STORAGE_KEY, choice);
  } catch {
    // ignore quota / private mode / blocked storage
  }
}

export type PosterLang = Lang;

export interface IslamicPosterInput {
  /** Crest / citation line, e.g. "Surah Al-Baqarah · 2:255" */
  citation: string;
  arabic: string;
  translation: string;
  lang: PosterLang;
  /** Optional subtitle under the crest (kept short). */
  subtitle?: string;
  /**
   * Concrete theme for this PNG. When omitted, Emerald Noir is used for
   * deterministic callers; SharePosterModal passes a resolved palette.
   */
  themeId?: PosterThemeId;
}

export interface IslamicPosterResult {
  blob: Blob;
  width: number;
  height: number;
  themeId: PosterThemeId;
}

async function fontReady(family: string, size: number, sample: string): Promise<boolean> {
  if (typeof document === 'undefined' || !document.fonts) return false;
  const spec = `${size}px "${family}"`;
  try {
    await document.fonts.load(spec, sample);
    if (typeof document.fonts.ready?.then === 'function') {
      await document.fonts.ready;
    }
  } catch {
    return false;
  }
  return document.fonts.check(spec, sample);
}

function drawDiamond(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  fill: string,
) {
  ctx.save();
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(cx, cy - size);
  ctx.lineTo(cx + size, cy);
  ctx.lineTo(cx, cy + size);
  ctx.lineTo(cx - size, cy);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/** Procedural Rub el Hizb (۞-style 8-pointed star from overlapping squares). */
function drawRubElHizb(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  palette: PosterThemePalette,
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = palette.goldSoft;
  ctx.fillStyle = palette.goldSoft;
  ctx.lineWidth = 1.5;

  for (let i = 0; i < 2; i += 1) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 4);
    ctx.strokeRect(-radius * 0.55, -radius * 0.55, radius * 1.1, radius * 1.1);
    ctx.restore();
  }

  for (const scale of [0.32, 0.62, 0.92]) {
    ctx.beginPath();
    ctx.arc(0, 0, radius * scale, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Center diamond
  ctx.beginPath();
  ctx.moveTo(0, -radius * 0.18);
  ctx.lineTo(radius * 0.18, 0);
  ctx.lineTo(0, radius * 0.18);
  ctx.lineTo(-radius * 0.18, 0);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawCornerArabesque(ctx: CanvasRenderingContext2D, palette: PosterThemePalette) {
  const corners = [
    { x: INNER_FRAME + 8, y: INNER_FRAME + 8, sx: 1, sy: 1 },
    { x: POSTER_WIDTH - INNER_FRAME - 8, y: INNER_FRAME + 8, sx: -1, sy: 1 },
    { x: INNER_FRAME + 8, y: POSTER_HEIGHT - INNER_FRAME - 8, sx: 1, sy: -1 },
    { x: POSTER_WIDTH - INNER_FRAME - 8, y: POSTER_HEIGHT - INNER_FRAME - 8, sx: -1, sy: -1 },
  ];

  ctx.save();
  ctx.strokeStyle = palette.goldSoft;
  ctx.fillStyle = palette.goldSoft;
  ctx.lineWidth = 1.25;

  for (const c of corners) {
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.scale(c.sx, c.sy);

    // Vine curve
    ctx.beginPath();
    ctx.moveTo(0, 54);
    ctx.quadraticCurveTo(4, 18, 28, 10);
    ctx.quadraticCurveTo(48, 4, 62, 0);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, 42);
    ctx.quadraticCurveTo(10, 22, 34, 16);
    ctx.stroke();

    // Leaf buds
    ctx.beginPath();
    ctx.ellipse(22, 14, 7, 3.5, -0.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(40, 8, 6, 3, -0.35, 0, Math.PI * 2);
    ctx.fill();

    // Corner diamond accent on the frame join
    drawDiamond(ctx, 0, 0, 5, palette.diamond);
    ctx.restore();
  }
  ctx.restore();
}

function paintBackground(ctx: CanvasRenderingContext2D, palette: PosterThemePalette) {
  const radial = ctx.createRadialGradient(
    POSTER_WIDTH / 2,
    POSTER_HEIGHT * 0.42,
    40,
    POSTER_WIDTH / 2,
    POSTER_HEIGHT * 0.48,
    POSTER_HEIGHT * 0.72,
  );
  radial.addColorStop(0, palette.bgOuter);
  radial.addColorStop(1, palette.bgInner);
  ctx.fillStyle = radial;
  ctx.fillRect(0, 0, POSTER_WIDTH, POSTER_HEIGHT);

  // Ambient metal glow behind Arabic zone
  const glow = ctx.createRadialGradient(
    POSTER_WIDTH / 2,
    POSTER_HEIGHT * 0.46,
    20,
    POSTER_WIDTH / 2,
    POSTER_HEIGHT * 0.46,
    420,
  );
  glow.addColorStop(0, palette.goldGlowCore);
  glow.addColorStop(0.45, palette.goldGlowMid);
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, POSTER_WIDTH, POSTER_HEIGHT);

  drawRubElHizb(ctx, POSTER_WIDTH / 2, POSTER_HEIGHT * 0.48, 210, palette);
  drawRubElHizb(ctx, 160, 180, 70, palette);
  drawRubElHizb(ctx, POSTER_WIDTH - 160, POSTER_HEIGHT - 200, 70, palette);

  // Double hairline frames
  ctx.save();
  ctx.strokeStyle = palette.frameOuter;
  ctx.lineWidth = 1.25;
  ctx.strokeRect(OUTER_FRAME, OUTER_FRAME, POSTER_WIDTH - OUTER_FRAME * 2, POSTER_HEIGHT - OUTER_FRAME * 2);

  ctx.strokeStyle = palette.frameInner;
  ctx.lineWidth = 1;
  ctx.strokeRect(INNER_FRAME, INNER_FRAME, POSTER_WIDTH - INNER_FRAME * 2, POSTER_HEIGHT - INNER_FRAME * 2);
  ctx.restore();

  drawCornerArabesque(ctx, palette);

  // Frame corner diamond accents
  const diamondPts = [
    [OUTER_FRAME, OUTER_FRAME],
    [POSTER_WIDTH - OUTER_FRAME, OUTER_FRAME],
    [OUTER_FRAME, POSTER_HEIGHT - OUTER_FRAME],
    [POSTER_WIDTH - OUTER_FRAME, POSTER_HEIGHT - OUTER_FRAME],
    [INNER_FRAME, INNER_FRAME],
    [POSTER_WIDTH - INNER_FRAME, INNER_FRAME],
    [INNER_FRAME, POSTER_HEIGHT - INNER_FRAME],
    [POSTER_WIDTH - INNER_FRAME, POSTER_HEIGHT - INNER_FRAME],
  ] as const;
  for (const [x, y] of diamondPts) {
    drawDiamond(ctx, x, y, 4.5, palette.diamond);
  }
}

function paintCitationCrest(
  ctx: CanvasRenderingContext2D,
  citation: string,
  palette: PosterThemePalette,
  subtitle?: string,
) {
  const crestY = 118;
  ctx.save();
  ctx.direction = 'ltr';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Small Rub el Hizb above crest
  drawRubElHizb(ctx, POSTER_WIDTH / 2, crestY - 36, 18, palette);
  ctx.strokeStyle = palette.frameOuter;
  ctx.lineWidth = 1.25;
  ctx.strokeRect(POSTER_WIDTH / 2 - 18 * 0.55, crestY - 36 - 18 * 0.55, 18 * 1.1, 18 * 1.1);

  ctx.fillStyle = palette.metalSolid;
  ctx.font = '600 22px "Plus Jakarta Sans", "Outfit", system-ui, sans-serif';
  const maxCrestWidth = CONTENT_WIDTH * 0.92;
  let label = citation.trim().toUpperCase();
  while (label.length > 12 && ctx.measureText(label).width > maxCrestWidth) {
    label = `${label.slice(0, Math.max(12, label.length - 4)).trimEnd()}…`;
  }
  ctx.fillText(label, POSTER_WIDTH / 2, crestY);

  // Hairline under crest
  ctx.strokeStyle = palette.metalLine;
  ctx.lineWidth = 1;
  const crestWidth = Math.min(CONTENT_WIDTH * 0.72, ctx.measureText(label).width + 48);
  ctx.beginPath();
  ctx.moveTo(POSTER_WIDTH / 2 - crestWidth / 2, crestY + 22);
  ctx.lineTo(POSTER_WIDTH / 2 + crestWidth / 2, crestY + 22);
  ctx.stroke();

  if (subtitle?.trim()) {
    ctx.fillStyle = palette.subtitle;
    ctx.font = '500 16px "Plus Jakarta Sans", system-ui, sans-serif';
    let sub = subtitle.trim();
    while (sub.length > 12 && ctx.measureText(sub).width > maxCrestWidth) {
      sub = `${sub.slice(0, Math.max(12, sub.length - 4)).trimEnd()}…`;
    }
    ctx.fillText(sub, POSTER_WIDTH / 2, crestY + 46);
  }
  ctx.restore();
}

function paintGoldDivider(ctx: CanvasRenderingContext2D, y: number, palette: PosterThemePalette) {
  ctx.save();
  ctx.strokeStyle = palette.metalLine;
  ctx.fillStyle = palette.metalSolid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(POSTER_WIDTH / 2 - 90, y);
  ctx.lineTo(POSTER_WIDTH / 2 - 14, y);
  ctx.moveTo(POSTER_WIDTH / 2 + 14, y);
  ctx.lineTo(POSTER_WIDTH / 2 + 90, y);
  ctx.stroke();
  drawDiamond(ctx, POSTER_WIDTH / 2, y, 5, palette.metalSolid);
  ctx.restore();
}

function paintBrand(ctx: CanvasRenderingContext2D, palette: PosterThemePalette) {
  const right = POSTER_WIDTH - CONTENT_PAD_X;
  const bottom = POSTER_HEIGHT - 78;
  const medallionR = 18;
  const brandLine = `${POSTER_BRAND_NAME} · ${POSTER_BRAND_SITE}`;
  // Measure brand line so the DD medallion stays flush to the bottom-right cluster.
  ctx.save();
  ctx.font = '600 13px "Plus Jakarta Sans", system-ui, sans-serif';
  const brandWidth = ctx.measureText(brandLine).width;
  ctx.restore();
  const medallionCx = right - brandWidth - 12 - medallionR;
  const medallionCy = bottom;

  ctx.save();
  // Mini DD medallion
  ctx.beginPath();
  ctx.arc(medallionCx, medallionCy, medallionR, 0, Math.PI * 2);
  ctx.fillStyle = palette.medallionFill;
  ctx.fill();
  ctx.strokeStyle = palette.medallionStroke;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(medallionCx, medallionCy, medallionR - 3.2, 0, Math.PI * 2);
  ctx.strokeStyle = palette.medallionRing;
  ctx.lineWidth = 0.7;
  ctx.stroke();

  ctx.fillStyle = palette.medallionText;
  ctx.font = '600 11px "Cormorant Garamond", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.direction = 'ltr';
  ctx.fillText('DD', medallionCx, medallionCy + 0.5);

  // Single bottom-right wordmark: DRAGON DAWWA · openpassage.page (no query params)
  const textX = medallionCx + medallionR + 12;
  ctx.textAlign = 'left';
  ctx.fillStyle = palette.metalSolid;
  ctx.font = '600 13px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(brandLine, textX, medallionCy + 0.5);
  ctx.restore();
}

function meaningFontStack(lang: PosterLang): { primary: string; fallbacks: string[]; sample: string } {
  if (lang === 'ta') {
    return {
      primary: 'Noto Sans Tamil',
      fallbacks: ['Anek Tamil', 'Arima'],
      sample: 'அல்லாஹ்',
    };
  }
  if (lang === 'si') {
    return {
      primary: 'Noto Sans Sinhala',
      fallbacks: ['Anek Sinhala', 'Gemunu Libre'],
      sample: 'අල්ලාහ්',
    };
  }
  return {
    primary: 'Plus Jakarta Sans',
    fallbacks: ['Cormorant Garamond', 'Georgia'],
    sample: 'Allah',
  };
}

function arabicFontCandidates(): string[] {
  return ['Amiri Quran', 'Scheherazade New', 'Amiri'];
}

interface FittedPosterLayout {
  arabicSize: number;
  arabicLines: string[];
  meaningSize: number;
  meaningLines: string[];
  meaningFamily: string;
  arabicFamily: string;
}

function measurePosterLayout(
  ctx: CanvasRenderingContext2D,
  arabic: string,
  translation: string,
  arabicFamily: string,
  meaningFamily: string,
  arabicSize: number,
  meaningSize: number,
): FittedPosterLayout {
  ctx.font = `${arabicSize}px "${arabicFamily}", serif`;
  ctx.direction = 'rtl';
  const arabicLines = wrapWords(arabic, CONTENT_WIDTH - 24, sample => ctx.measureText(sample).width);

  ctx.font = `400 ${meaningSize}px "${meaningFamily}", sans-serif`;
  ctx.direction = 'ltr';
  const meaningLines = wrapWords(translation, CONTENT_WIDTH - 40, sample => ctx.measureText(sample).width);

  return {
    arabicSize,
    arabicLines,
    meaningSize,
    meaningLines,
    meaningFamily,
    arabicFamily,
  };
}

function layoutHeight(layout: FittedPosterLayout): number {
  const arabicBlock = layout.arabicLines.length * layout.arabicSize * 1.75;
  const meaningBlock = layout.meaningLines.length * layout.meaningSize * 1.45;
  const divider = layout.arabicLines.length && layout.meaningLines.length ? 48 : 0;
  return arabicBlock + divider + meaningBlock;
}

function cleanTranslation(text: string): string {
  return text.replace(/\[\d+\]/g, '').replace(/\s+/g, ' ').trim();
}

/** PNG share/clipboard caption: citation + site only — never Arabic or translation. */
export function formatPosterCitationText(input: IslamicPosterInput): string {
  const citation = input.citation.trim();
  return [citation, `https://${POSTER_BRAND_SITE}`].filter(Boolean).join('\n');
}

/** Native share title for PNG files. */
export function formatPosterShareTitle(citation: string): string {
  const clean = citation.trim() || 'Open Passage';
  return `${clean} · Dragon Dawwa`;
}

export function posterFilename(citation: string, themeId?: PosterThemeId): string {
  const slug = citation
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  const themeSuffix = themeId ? `-${themeId}` : '';
  return `open-passage-${slug || 'poster'}${themeSuffix}.png`;
}

/**
 * Render a museum-grade Islamic calligraphic poster and return a PNG blob.
 */
export async function generateIslamicPosterPng(input: IslamicPosterInput): Promise<IslamicPosterResult> {
  if (typeof document === 'undefined') {
    throw new Error('Poster rendering requires a browser document.');
  }

  const palette = getPosterTheme(input.themeId ?? 'emerald-noir');
  const arabic = input.arabic.trim();
  const translation = cleanTranslation(input.translation);
  const meaningMeta = meaningFontStack(input.lang);

  let arabicFamily = arabicFontCandidates()[0];
  for (const family of arabicFontCandidates()) {
    if (await fontReady(family, 56, 'بِسْمِ ٱللَّهِ')) {
      arabicFamily = family;
      break;
    }
  }

  let meaningFamily = meaningMeta.primary;
  const meaningOk =
    (await fontReady(meaningMeta.primary, 32, meaningMeta.sample)) ||
    (await (async () => {
      for (const family of meaningMeta.fallbacks) {
        if (await fontReady(family, 32, meaningMeta.sample)) {
          meaningFamily = family;
          return true;
        }
      }
      return false;
    })());

  // Soft-fail fonts: still paint with CSS fallbacks so share never hard-blocks.
  void meaningOk;

  const canvas = document.createElement('canvas');
  canvas.width = POSTER_WIDTH;
  canvas.height = POSTER_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not create poster canvas.');

  paintBackground(ctx, palette);
  paintCitationCrest(ctx, input.citation, palette, input.subtitle);

  const topBound = 188;
  const bottomBound = POSTER_HEIGHT - 140;
  const available = bottomBound - topBound;

  const arabicSteps = [64, 58, 52, 48, 44];
  const meaningSteps = [40, 36, 34, 32, 30];

  let chosen = measurePosterLayout(ctx, arabic, translation, arabicFamily, meaningFamily, 44, 30);
  for (let i = 0; i < arabicSteps.length; i += 1) {
    const candidate = measurePosterLayout(
      ctx,
      arabic,
      translation,
      arabicFamily,
      meaningFamily,
      arabicSteps[i],
      meaningSteps[i],
    );
    // Cap lines so long passages still fit without clipping harakah
    if (candidate.arabicLines.length > 10 || candidate.meaningLines.length > 12) {
      continue;
    }
    if (layoutHeight(candidate) <= available) {
      chosen = candidate;
      break;
    }
    chosen = candidate;
  }

  // If still too tall, trim with an explicit ellipsis so excerpts are never silent cuts
  const markOmission = (lines: string[]): string[] => {
    if (!lines.length) return lines;
    const kept = lines.slice(0, -1);
    const last = (kept[kept.length - 1] ?? lines[0] ?? '').replace(/…$/, '').trimEnd();
    if (!kept.length) return [`${last}…`];
    return [...kept.slice(0, -1), `${last}…`];
  };
  while (layoutHeight(chosen) > available && chosen.meaningLines.length > 3) {
    chosen = { ...chosen, meaningLines: markOmission(chosen.meaningLines) };
  }
  while (layoutHeight(chosen) > available && chosen.arabicLines.length > 4) {
    chosen = { ...chosen, arabicLines: markOmission(chosen.arabicLines) };
  }

  const total = layoutHeight(chosen);
  let y = topBound + Math.max(0, (available - total) / 2);

  if (chosen.arabicLines.length > 0) {
    ctx.save();
    ctx.font = `${chosen.arabicSize}px "${chosen.arabicFamily}", "Scheherazade New", Amiri, serif`;
    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = palette.arabic;
    ctx.shadowColor = palette.arabicShadow;
    ctx.shadowBlur = 28;
    const lineAdvance = chosen.arabicSize * 1.75;
    for (const line of chosen.arabicLines) {
      y += chosen.arabicSize;
      ctx.fillText(line, POSTER_WIDTH / 2, y);
      y += lineAdvance - chosen.arabicSize;
    }
    ctx.restore();
  }

  if (chosen.arabicLines.length > 0 && chosen.meaningLines.length > 0) {
    const midY = y + 24;
    paintGoldDivider(ctx, midY, palette);
    y += 48;
  }

  if (chosen.meaningLines.length > 0) {
    ctx.save();
    ctx.font = `400 ${chosen.meaningSize}px "${chosen.meaningFamily}", "Noto Sans Tamil", "Noto Sans Sinhala", sans-serif`;
    ctx.direction = 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = palette.ivory;
    ctx.shadowColor = 'transparent';
    const lineAdvance = chosen.meaningSize * 1.45;
    for (const line of chosen.meaningLines) {
      y += chosen.meaningSize;
      ctx.fillText(line, POSTER_WIDTH / 2, y);
      y += lineAdvance - chosen.meaningSize;
    }
    ctx.restore();
  }

  paintBrand(ctx, palette);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(result => {
      if (result) resolve(result);
      else reject(new Error('Poster PNG export failed.'));
    }, 'image/png');
  });

  return { blob, width: POSTER_WIDTH, height: POSTER_HEIGHT, themeId: palette.id };
}

/** Convenience: File ready for navigator.share({ files }). */
export async function generateIslamicPosterFile(
  input: IslamicPosterInput,
  filename?: string,
): Promise<File> {
  const { blob, themeId } = await generateIslamicPosterPng(input);
  const name = filename || posterFilename(input.citation, themeId);
  return new File([blob], name, { type: 'image/png' });
}

export function canSharePosterFiles(file: File): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return false;
  if (typeof navigator.canShare !== 'function') return true;
  try {
    return navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}
