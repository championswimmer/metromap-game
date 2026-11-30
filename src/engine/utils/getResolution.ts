export function getResolution(): number {
  return Math.min(2, Math.max(1, window.devicePixelRatio || 1));
}
