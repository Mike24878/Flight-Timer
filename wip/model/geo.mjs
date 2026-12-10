export const R = 3440.065, rad = Math.PI / 180
export function gcd(a, b) { // [lon,lat] -> nm
  const la1 = a[1] * rad, la2 = b[1] * rad, dl = (b[0] - a[0]) * rad, dp = la2 - la1
  const h = Math.sin(dp / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dl / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}
export function bearing(a, b) {
  const la1 = a[1] * rad, la2 = b[1] * rad, dl = (b[0] - a[0]) * rad
  const y = Math.sin(dl) * Math.cos(la2), x = Math.cos(la1) * Math.sin(la2) - Math.sin(la1) * Math.cos(la2) * Math.cos(dl)
  return (Math.atan2(y, x) / rad + 360) % 360
}
export const angDiff = (a, b) => { const d = Math.abs(((a - b) % 360 + 360) % 360); return d > 180 ? 360 - d : d }
// cross-track (nm, abs) and along-track (nm) of q relative to great circle a->b
export function xtat(a, b, q) {
  const d13 = gcd(a, q) / R, t13 = bearing(a, q) * rad, t12 = bearing(a, b) * rad
  const x = Math.asin(Math.sin(d13) * Math.sin(t13 - t12))
  const at = Math.acos(Math.max(-1, Math.min(1, Math.cos(d13) / Math.cos(x))))
  return { x: Math.abs(x) * R, a: at * R * (Math.cos(t13 - t12) < 0 ? -1 : 1) }
}
