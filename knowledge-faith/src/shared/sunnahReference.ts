/** URL-safe form of a printed Sunnah number (`"8 a"` → `"8a"`). Source string is unchanged elsewhere. */
export function sunnahNumberForUrl(sunnahNumber: string): string {
  return String(sunnahNumber).replace(/\s+/g, '');
}

export function sunnahComHadithUrl(collection: string, sunnahNumber: string): string {
  return `https://sunnah.com/${collection}:${sunnahNumberForUrl(sunnahNumber)}`;
}
