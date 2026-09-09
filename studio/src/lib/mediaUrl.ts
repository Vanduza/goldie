/** Resolve a capture, bezel or font url for an <img> / @font-face src. */
export function mediaUrl(url: string): string {
  if (!url) return url;
  if (/^(blob:|data:|https?:\/\/|\/|\.\/)/.test(url)) return url;
  return `/${url}`;
}
