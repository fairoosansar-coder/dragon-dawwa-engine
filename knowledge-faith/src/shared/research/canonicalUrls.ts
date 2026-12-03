/**
 * Normalize comparative source links to public canonical hosts.
 * Never expose internal session / API proxy URLs in the UI.
 */

export function canonicalQuranUrl(surah: number, ayah: number, endAyah?: number): string {
  if (endAyah && endAyah > ayah) return `https://quran.com/${surah}/${ayah}-${endAyah}`;
  return `https://quran.com/${surah}/${ayah}`;
}

export function canonicalSunnahUrl(collectionPath: string): string {
  // Preserve collection:number (e.g. bukhari:6013) — sunnah.com locators use a colon.
  const cleaned = collectionPath.replace(/^\/+/, '').replace(/\s+/g, '');
  return `https://sunnah.com/${cleaned}`;
}

export function canonicalSuttaCentralUrl(uid: string, translator = 'sujato'): string {
  const id = uid.trim().toLowerCase();
  return `https://suttacentral.net/${id}/en/${translator}`;
}

/** Rewrite known publisher URLs / locators into public canonical forms when possible. */
export function normalizeComparativeCanonicalUrl(
  url: string | null | undefined,
  hint?: { work?: string; locator?: string; tradition?: string },
): string | null {
  if (!url || !url.trim()) {
    return inferCanonicalFromLocator(hint) ?? null;
  }
  const raw = url.trim();
  try {
    const u = new URL(raw);
    // Strip internal / session hosts.
    if (
      /localhost|127\.0\.0\.1|railway\.internal|session|api\/research/i.test(u.hostname + u.pathname)
    ) {
      return inferCanonicalFromLocator(hint) ?? null;
    }
    // QuranEnc browse / API aya → quran.com (never leave api.quranenc internals in UI).
    if (/quranenc\.com/i.test(u.hostname)) {
      const browse = u.pathname.match(/\/browse\/[^/]+\/(\d+)\/(\d+)/i);
      if (browse) return canonicalQuranUrl(Number(browse[1]), Number(browse[2]));
      const aya = u.pathname.match(/\/(?:translation\/)?aya\/[^/]+\/(\d+)\/(\d+)/i);
      if (aya) return canonicalQuranUrl(Number(aya[1]), Number(aya[2]));
      const hint = inferCanonicalFromLocator({
        work: 'Qur’an',
        locator: u.pathname,
        tradition: 'islam',
      });
      if (hint) return hint;
    }
    if (/quran\.com$/i.test(u.hostname)) return raw.split('?')[0]!;
    if (/sunnah\.com$/i.test(u.hostname)) return raw.split('?')[0]!;
    if (/suttacentral\.net$/i.test(u.hostname)) return raw.split('?')[0]!;
    return raw;
  } catch {
    return inferCanonicalFromLocator(hint) ?? raw;
  }
}

function inferCanonicalFromLocator(hint?: {
  work?: string;
  locator?: string;
  tradition?: string;
}): string | null {
  if (!hint) return null;
  const work = (hint.work ?? '').toLowerCase();
  const loc = (hint.locator ?? '').trim();
  if (/qur/.test(work) || hint.tradition === 'islam') {
    const m = loc.match(/(\d+)\s*[:：]\s*(\d+)(?:\s*[-–]\s*(\d+))?/);
    if (m) return canonicalQuranUrl(Number(m[1]), Number(m[2]), m[3] ? Number(m[3]) : undefined);
  }
  if (/bukhari|muslim|tirmidhi|sunnah|hadith/i.test(work + loc)) {
    const path = loc.includes(':') ? loc : null;
    if (path && /^(bukhari|muslim|tirmidhi)/i.test(path)) return canonicalSunnahUrl(path);
  }
  if (/snp|mn|dn|an|sn|dhp|sutta/i.test(work + loc)) {
    const uid = loc.toLowerCase().replace(/[^a-z0-9.]+/g, '');
    if (uid) return canonicalSuttaCentralUrl(uid.startsWith('snp') || uid.match(/^[a-z]/) ? uid : `snp${uid}`);
  }
  return null;
}
