// Web Push for planned flights (flight number + date) on Cloudflare Workers.
//   GET    /api/push/key   the VAPID public key the page subscribes with
//   POST   /api/push/sub   {sub: PushSubscription JSON, flights: [...]}   store or update this device's planned flights
//   DELETE /api/push/sub   {endpoint}                                       forget this device
// A Cron Trigger runs runCron() every few minutes. It checks each active planned flight with the same rules as
// planCheck() in site/app.js and sends one takeoff and one landing notification per flight.
// Encryption is RFC 8291 (aes128gcm) and the sender's identity is RFC 8292 (VAPID, ES256 JWT), both with WebCrypto
// only. Storage is the KV namespace bound as PUSH. Without it, or without the VAPID secrets, every endpoint answers 501
// and the cron does nothing, so the page falls back to alerts while it is open.
//
// KV layout:  s:<hash of endpoint>  {sub, flights, at}       written only by the page's POST (and pruned by the cron)
//             t:<hash of endpoint>  {<flight id>: state}     written only by the cron
// Keeping them apart means a page update and a cron run never overwrite each other's data.
// This file has no imports, so Node 22 can load it directly for the unit tests (tests/push-worker.test.mjs).

export interface KV {
  get(key: string, type: "json"): Promise<any>
  put(key: string, value: string, opts?: { expiration?: number; expirationTtl?: number; metadata?: unknown }): Promise<void>
  delete(key: string): Promise<void>
  list(opts: { prefix?: string; cursor?: string; limit?: number }): Promise<{ keys: { name: string; metadata?: any }[]; list_complete: boolean; cursor?: string }>
}
export interface PushEnv { PUSH?: KV; VAPID_PUBLIC_KEY?: string; VAPID_PRIVATE_KEY?: string; VAPID_SUBJECT?: string }

const MIN = 60e3, HR = 60 * MIN, DAY = 24 * HR
const te = new TextEncoder()

// ---------- bytes ----------
export const b64e = (b: Uint8Array) => { let s = ""; for (const x of b) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") }
export const b64d = (s: string) => { const t = atob(String(s).replace(/-/g, "+").replace(/_/g, "/").replace(/\s+/g, "")); const o = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) o[i] = t.charCodeAt(i); return o }
export function cat(...parts: ArrayLike<number>[]): Uint8Array { const n = parts.reduce((a, p) => a + p.length, 0), o = new Uint8Array(n); let i = 0; for (const p of parts) { o.set(p, i); i += p.length } return o }
async function hmac(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"])
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, data))
}

// ---------- RFC 8291: message encryption for Web Push (one aes128gcm record) ----------
// uaPublic: the subscription's p256dh (65-byte uncompressed P-256 point); auth: its 16-byte auth secret.
// opts.asKeys and opts.salt are for the RFC's test vector; normally both are fresh for every message.
export async function encrypt(plain: Uint8Array, uaPublic: Uint8Array, auth: Uint8Array, opts: { asKeys?: CryptoKeyPair; salt?: Uint8Array; rs?: number } = {}): Promise<Uint8Array> {
  const rs = opts.rs || 4096
  if (plain.length + 17 > rs) throw new Error("payload too large")
  const as = opts.asKeys || (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair
  const asPublic = new Uint8Array(await crypto.subtle.exportKey("raw", as.publicKey) as ArrayBuffer)
  const ua = await crypto.subtle.importKey("raw", uaPublic, { name: "ECDH", namedCurve: "P-256" }, false, [])
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: ua } as any, as.privateKey, 256))
  // HKDF with the auth secret as salt, keyed to both public keys
  const prkKey = await hmac(auth, ecdh)
  const ikm = await hmac(prkKey, cat(te.encode("WebPush: info\0"), uaPublic, asPublic, [1]))
  const salt = opts.salt || crypto.getRandomValues(new Uint8Array(16))
  const prk = await hmac(salt, ikm)
  const cek = (await hmac(prk, cat(te.encode("Content-Encoding: aes128gcm\0"), [1]))).slice(0, 16)
  const nonce = (await hmac(prk, cat(te.encode("Content-Encoding: nonce\0"), [1]))).slice(0, 12)
  const key = await crypto.subtle.importKey("raw", cek, { name: "AES-GCM" }, false, ["encrypt"])
  // a single record, so its padding delimiter is 0x02 (last record)
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, cat(plain, [2])))
  const head = new Uint8Array(21); head.set(salt, 0); new DataView(head.buffer).setUint32(16, rs); head[20] = asPublic.length
  return cat(head, asPublic, ct)
}

// ---------- RFC 8292: VAPID ----------
// VAPID_PUBLIC_KEY: base64url 65-byte uncompressed point; VAPID_PRIVATE_KEY: base64url 32-byte private scalar
// (the format `npx web-push generate-vapid-keys` prints).
let vapidKey: { pub: string; key: CryptoKey } | null = null
async function vapidSigner(pub: string, priv: string): Promise<CryptoKey> {
  if (vapidKey && vapidKey.pub === pub + priv) return vapidKey.key
  const p = b64d(pub)
  if (p.length !== 65 || p[0] !== 4) throw new Error("VAPID_PUBLIC_KEY must be a base64url uncompressed P-256 key")
  const key = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", d: priv.trim(), x: b64e(p.slice(1, 33)), y: b64e(p.slice(33, 65)), ext: true }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"])
  vapidKey = { pub: pub + priv, key }
  return key
}
export async function vapidHeader(endpoint: string, pub: string, priv: string, subject: string, now = Date.now()): Promise<string> {
  const key = await vapidSigner(pub, priv)
  const enc = (o: unknown) => b64e(te.encode(JSON.stringify(o)))
  const unsigned = enc({ typ: "JWT", alg: "ES256" }) + "." + enc({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject })
  // WebCrypto's ECDSA signature is already the raw r||s form that JWS ES256 uses
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, te.encode(unsigned)))
  return `vapid t=${unsigned}.${b64e(sig)}, k=${pub.trim()}`
}

export const configured = (env: PushEnv) => !!(env && env.PUSH && env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY)

// Send one notification. Returns the push service's status (201 = accepted; 404/410 = subscription gone).
export async function sendPush(env: PushEnv, sub: Sub, msg: unknown, opts: { ttl?: number; fetch?: typeof fetch } = {}): Promise<number> {
  const body = await encrypt(te.encode(JSON.stringify(msg)), b64d(sub.keys.p256dh), b64d(sub.keys.auth))
  const auth = await vapidHeader(sub.endpoint, env.VAPID_PUBLIC_KEY!, env.VAPID_PRIVATE_KEY!, env.VAPID_SUBJECT || "mailto:owner@example.com")
  const f = opts.fetch || fetch
  // no redirects (a push service answers 201/404/410 itself) and a timeout, so one slow endpoint cannot stall the cron
  const r = await f(sub.endpoint, { method: "POST", headers: { authorization: auth, "content-encoding": "aes128gcm", "content-type": "application/octet-stream", ttl: String(opts.ttl ?? 3600), urgency: "high" }, body, redirect: "manual", signal: AbortSignal.timeout(5000) })
  return r.status
}

// ---------- input checks ----------
export interface Sub { endpoint: string; keys: { p256dh: string; auth: string } }
export interface Flight { id: string; fn: string; cs: string; alts: string[]; label: string; a: number; b: number; up?: 1; ld?: 1 }
// Only real browser push services: the cron POSTs to whatever endpoint is stored, so anything else is refused.
const PUSH_HOSTS = ["fcm.googleapis.com", "android.googleapis.com", "push.services.mozilla.com", "push.apple.com", "notify.windows.com"]
export function cleanSub(s: any): Sub | null {
  if (!s || typeof s !== "object" || typeof s.endpoint !== "string" || s.endpoint.length > 1024 || !s.keys) return null
  let u: URL; try { u = new URL(s.endpoint) } catch (e) { return null }
  if (u.protocol !== "https:" || u.port || u.username || !PUSH_HOSTS.some(h => u.hostname === h || u.hostname.endsWith("." + h))) return null
  try {
    const p = b64d(s.keys.p256dh), a = b64d(s.keys.auth)
    if (p.length !== 65 || p[0] !== 4 || a.length !== 16) return null
  } catch (e) { return null }
  return { endpoint: s.endpoint, keys: { p256dh: String(s.keys.p256dh), auth: String(s.keys.auth) } }
}
const FN = /^[A-Z0-9]{2,3}\d{1,4}[A-Z]?$/, CS = /^[A-Z0-9]{3,10}$/
export function cleanFlight(x: any, now = Date.now()): Flight | null {
  if (!x || typeof x !== "object") return null
  const fn = String(x.fn || "").toUpperCase(), a = Number(x.a), b = Number(x.b)
  if (!/^[a-z0-9]{4,24}$/i.test(String(x.id ?? "")) || !FN.test(fn) || !isFinite(a) || !isFinite(b)) return null
  // the page's window: local midnight on the flight's date until 06:00 the next day (planActive in site/app.js)
  if (b - a < 20 * HR || b - a > 40 * HR || b < now - 3 * DAY || a > now + 370 * DAY) return null
  const cs = String(x.cs || "").toUpperCase()
  const alts = (Array.isArray(x.alts) ? x.alts : []).map((c: unknown) => String(c).toUpperCase()).filter((c: string) => CS.test(c)).slice(0, 6)
  const f: Flight = { id: String(x.id), fn, cs: CS.test(cs) ? cs : "", alts, label: String(x.label || "").replace(/\s+/g, " ").trim().slice(0, 40), a, b }
  if (x.up) f.up = 1; if (x.ld) f.ld = 1
  return f
}
export async function subKey(endpoint: string) { return b64e(new Uint8Array(await crypto.subtle.digest("SHA-256", te.encode(endpoint)))).slice(0, 32) }
// KV list metadata: the merged active windows in seconds, so the cron reads only records with a flight to check now
export function windows(flights: Flight[], now = Date.now()): number[][] {
  const w = flights.filter(f => f.b > now).map(f => [Math.floor(f.a / 1000), Math.ceil(f.b / 1000)]).sort((p, q) => p[0] - q[0]), out: number[][] = []
  for (const x of w) { const l = out[out.length - 1]; if (l && x[0] <= l[1]) l[1] = Math.max(l[1], x[1]); else out.push(x) }
  return out.slice(0, 30)
}

const json = (body: unknown, status = 200, cache = "no-store") =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": cache } })
const MAX_SUBS = 100 // stored devices; new ones are refused beyond this
const NOT_SET = "Push alerts are not set up on this server."

export async function handlePush(req: Request, env: PushEnv, now = Date.now()): Promise<Response> {
  const path = new URL(req.url).pathname
  if (!configured(env)) return json({ error: NOT_SET }, 501)
  if (path === "/api/push/key") return req.method === "GET" ? json({ key: env.VAPID_PUBLIC_KEY!.trim() }, 200, "public, max-age=300") : json({ error: "GET only" }, 405)
  if (path !== "/api/push/sub") return json({ error: "Not found" }, 404)
  if (req.method !== "POST" && req.method !== "DELETE") return json({ error: "POST or DELETE" }, 405)
  const len = Number(req.headers.get("content-length"))
  if (len > 32768) return json({ error: "Too large" }, 413)
  if (req.method === "POST") {
    // only the page itself may register: the Origin header must name this very host (browsers always send it on a POST)
    const o = req.headers.get("origin")
    let oh = ""; try { oh = o ? new URL(o).host : "" } catch (e) {}
    if (!oh || oh !== new URL(req.url).host) return json({ error: "Forbidden" }, 403)
  }
  const txt = await req.text()
  if (txt.length > 32768) return json({ error: "Too large" }, 413)
  let body: any; try { body = JSON.parse(txt) } catch (e) { return json({ error: "Bad JSON" }, 400) }
  const kv = env.PUSH!
  if (req.method === "DELETE") {
    const ep = body && (typeof body.endpoint === "string" ? body.endpoint : body.sub && body.sub.endpoint)
    if (typeof ep !== "string" || ep.length > 1024) return json({ error: "Give the endpoint." }, 400)
    const k = await subKey(ep)
    await Promise.all([kv.delete("s:" + k), kv.delete("t:" + k)])
    return json({ ok: true })
  }
  const sub = cleanSub(body && body.sub)
  if (!sub) return json({ error: "Not a push subscription this server accepts." }, 400)
  const flights = (Array.isArray(body.flights) ? body.flights : []).slice(0, 50).map((x: unknown) => cleanFlight(x, now)).filter(Boolean) as Flight[]
  const k = await subKey(sub.endpoint)
  const exists = await kv.get("s:" + k, "json")
  if (!flights.length) {
    // nothing to watch: an existing record is dropped (the page cleared its list); a new one is not stored
    if (!exists) return json({ error: "No valid flights." }, 400)
    await Promise.all([kv.delete("s:" + k), kv.delete("t:" + k)])
    return json({ ok: true, flights: 0 })
  }
  if (!exists) { const l = await kv.list({ prefix: "s:", limit: MAX_SUBS + 1 }); if (l.keys.length >= MAX_SUBS) return json({ error: "Full" }, 503) }
  // keep the record a while after its last flight; the page re-sends it at least daily while it is used
  const last = flights.reduce((m, f) => Math.max(m, f.b), 0)
  const expiration = Math.ceil(Math.max(now + 7 * DAY, last + 3 * DAY) / 1000)
  await kv.put("s:" + k, JSON.stringify({ sub, flights, at: now }), { expiration, metadata: { w: windows(flights, now) } })
  return json({ ok: true, flights: flights.length })
}

// ---------- the flight check: a port of planCheck() in site/app.js ----------
// Live data comes from io.lookup(cs) (the same /api/traffic handler the page uses): {now, ac: [[hex, cs, lat, lon,
// alt (-1 = ground), gs, track, rate, type, reg, seenPos, ...]]}, or null when every feed failed. io.route(cs) is the
// adsbdb callsign lookup: {o, d, icao} with o/d = {code, city, ll: [lon, lat]}, or null.
export interface State {
  s?: "wait" | "air" | "landed"; air?: boolean; seenAt?: number; eta?: number | null; hex?: string | null; cs?: string
  up?: 1; ld?: 1            // the page's x.up / x.ld flags, kept here (the page sends its own as hints)
  nUp?: 1; nLd?: 1          // notifications sent
  rt?: { cs: string; at: number; r: Route | null }
}
export interface Route { o: { code: string; city: string; ll: number[] }; d: { code: string; city: string; ll: number[] }; icao?: string }
// Subrequests left in one cron run (Workers' free plan allows 50): lookups and route calls take from it, and the run stops at the limit.
export interface Budget { take(n?: number): boolean; left(): number }
export const budget = (limit = 40): Budget => { let n = limit; return { take: (c = 1) => { if (n < c) { n = 0; return false } n -= c; return true }, left: () => n } }
export interface IO { lookup(cs: string, budget?: Budget): Promise<{ now?: number; ac?: unknown[][] } | null>; route(cs: string, budget?: Budget): Promise<Route | null> }
export type Ev = { ev: "up" | "air" | "ld"; route: Route | null; eta: number | null }

const NM = 3440.065, rad = (d: number) => d * Math.PI / 180, deg = (r: number) => r * 180 / Math.PI
export function gcd(a: number[], b: number[]) { const [l1, p1] = [rad(a[0]), rad(a[1])], [l2, p2] = [rad(b[0]), rad(b[1])]; return 2 * Math.asin(Math.min(1, Math.sqrt(Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin((l2 - l1) / 2) ** 2))) * NM }
function bearing(a: number[], b: number[]) { const [l1, p1] = [rad(a[0]), rad(a[1])], [l2, p2] = [rad(b[0]), rad(b[1])]; return (deg(Math.atan2(Math.sin(l2 - l1) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(l2 - l1))) + 360) % 360 }
const angDiff = (a: number, b: number) => Math.abs(((a - b) % 360 + 540) % 360 - 180)
function along(p: number[], brg: number, nm: number) { const d = nm / NM, b = rad(brg), f1 = rad(p[1]), l1 = rad(p[0]); const f2 = Math.asin(Math.sin(f1) * Math.cos(d) + Math.cos(f1) * Math.sin(d) * Math.cos(b)); const l2 = l1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(f1), Math.cos(d) - Math.sin(f1) * Math.sin(f2)); return [((deg(l2) + 540) % 360) - 180, deg(f2)] }
interface Plane { hex: string; cs: string; lat: number; lon: number; alt: number | null; gs: number; trk: number | null; rate: number; type: string; t: number }
const plane = (a: any[], now: number): Plane => ({ hex: String(a[0]), cs: String(a[1] || ""), lat: a[2], lon: a[3], alt: a[4], gs: a[5] || 0, trk: a[6], rate: a[7] || 0, type: String(a[8] || ""), t: now - (a[10] || 0) * 1000 })
// same projection and ETA model as pos() / etaBase() in site/app.js (without the selected plane's trail average)
function pos(p: Plane, now: number) { if (p.alt === -1 || !p.gs || p.trk == null) return [p.lon, p.lat]; const dt = Math.min(Math.max(0, now - p.t), (p.alt || 0) > 8000 && p.gs > 150 ? 20 * MIN : 3 * MIN); return along([p.lon, p.lat], p.trk, p.gs * dt / HR) }
const cruiseKt = (t: string) => /^AT[4-7]|^DH8|^SF34|^B190|^C208|^PC12|^SW4|^JS4|^D328/.test(t) ? 270 : /^CRJ|^E1[79]\d|^E75|^E29/.test(t) ? 410 : 450
export function etaBase(p: Plane, left: number) {
  const alt = p.alt || 0, cr = alt >= 25000 && Math.abs(p.rate || 0) < 300, g = cr ? p.gs || 0 : 0, gg = cr && g >= 100 ? g : p.gs || 0
  const far = cr && g >= 100 ? g : Math.max(p.gs || 0, cruiseKt(p.type) * Math.min(1, .75 + left / 2000)), near = Math.max(gg, 160), w = Math.min(1, Math.max(0, (left - 150) / 100)), v = near + (far - near) * w
  return left / v * 60 + Math.min(10, left / 20)
}
// A short form of the page's route checks: the plane must lie between the two airports and, when it is still far
// out, head roughly toward the destination. The listed route is tried both ways round.
export function fitRoute(r: Route | null, p: Plane): Route | null {
  if (!r || !r.o || !r.d) return null
  const q = [p.lon, p.lat], ok = (o: number[], d: number[]) => { const D = gcd(o, d), dd = gcd(q, d); return D > 20 && dd <= D + 100 && gcd(q, o) <= D + 100 && (dd < 80 || p.trk == null || angDiff(p.trk, bearing(q, d)) < 90) }
  if (ok(r.o.ll, r.d.ll)) return r
  if (ok(r.d.ll, r.o.ll)) return { ...r, o: r.d, d: r.o }
  return null
}

export async function checkFlight(x: Flight, st: State, now: number, io: IO): Promise<Ev[]> {
  const evs: Ev[] = [], was = st.s
  if (x.up) st.up = 1
  // the page alerted for this flight itself, so the push for it is not sent again
  if (x.up && !st.nUp) st.nUp = 1
  let cs = st.cs || x.cs
  if (!cs) { try { const r = await io.route(x.fn); if (r && /^[A-Z]{3}\d[A-Z0-9]{0,6}$/.test(r.icao || "") && r.icao !== x.fn) cs = st.cs = r.icao } catch (e) {} }
  const ld = () => !!(st.ld || x.ld)
  if (!cs) { st.s = ld() ? "landed" : "wait"; return evs }
  let ac: unknown[][] = [], tnow = now
  for (const c of [cs, ...x.alts].filter((c, i, l) => l.indexOf(c) === i)) {
    let j: Awaited<ReturnType<IO["lookup"]>>
    try { j = await io.lookup(c) } catch (e) { j = null }
    if (!j) return evs // a feed gap keeps the previous state
    ac = Array.isArray(j.ac) ? j.ac : []; if (j.now) tnow = j.now < 1e11 ? j.now * 1000 : j.now
    if (ac.length) { if (c !== cs && /^[A-Z]{3}\d/.test(c) && c !== x.fn) st.cs = c; break }
  }
  const cand = ac.filter(a => Array.isArray(a) && a[0] && typeof a[2] === "number" && typeof a[3] === "number").map(a => plane(a, tnow)).sort((a, b) => Number(a.alt === -1) - Number(b.alt === -1))
  const p = cand[0]
  const land = () => {
    st.s = "landed"; st.air = false; st.hex = p ? p.hex : null; const eta = st.eta; st.eta = null
    if (!st.ld) { st.ld = 1; if (!st.nLd && !x.ld) { st.nLd = 1; evs.push({ ev: "ld", route: st.rt && st.rt.r || null, eta: eta || null }) } }
    return evs
  }
  // one empty answer is a coverage gap, not a landing: only a ground report, or a long silence near the end of the trip, counts
  if (!p) { if (st.air && st.seenAt && now - st.seenAt > 20 * MIN && st.eta && now > st.eta - 20 * MIN) return land(); if (!st.air) st.s = ld() ? "landed" : "wait"; return evs }
  if (p.alt === -1) { if (st.air || st.up || ld()) return land(); st.s = "wait"; st.hex = p.hex; st.eta = null; return evs }
  if (st.ld) delete st.ld
  st.seenAt = now
  // the route is looked up once per callsign; a miss is retried after 6 hours, a failed lookup next time
  if (p.cs && (!st.rt || st.rt.cs !== p.cs || (!st.rt.r && now - st.rt.at > 6 * HR))) { try { st.rt = { cs: p.cs, at: now, r: await io.route(p.cs) } } catch (e) {} }
  const r = st.rt && st.rt.cs === p.cs ? fitRoute(st.rt.r, p) : null
  st.s = "air"; st.hex = p.hex
  st.eta = r ? now + etaBase(p, gcd(pos(p, now), r.d.ll)) * MIN : null
  if (!st.up) { st.up = 1; if (!st.nUp) { st.nUp = 1; evs.push({ ev: was === "wait" ? "up" : "air", route: r, eta: st.eta }) } }
  st.air = true
  return evs
}

// What the service worker shows (site/sw.js writes the words, in the phone's own language settings and time zone).
export function message(x: Flight, e: Ev) {
  const r = e.route
  return { v: 1, id: x.id, ev: e.ev, fn: x.fn.replace(/^([A-Z0-9]{2})(\d{1,4}[A-Z]?)$/, "$1 $2"), label: x.label, eta: e.eta ? Math.round(e.eta) : null, o: r ? r.o.city || r.o.code : "", d: r ? r.d.city || r.d.code : "" }
}

// ---------- the cron ----------
const MAX_CHECKS = 8 // flights checked per run (Workers' free plan allows 50 outgoing requests per run)
export async function runCron(env: PushEnv, io: IO, now = Date.now(), send = sendPush): Promise<{ checked: number; sent: number; gone: number; pruned: number }> {
  const out = { checked: 0, sent: 0, gone: 0, pruned: 0 }
  if (!configured(env)) return out
  const kv = env.PUSH!, s = now / 1000, bud = budget(40)
  // every outgoing request of this run draws on the same budget (a lookup can try several feeds, so it costs 4)
  const bio: IO = { lookup: cs => io.lookup(cs, bud), route: cs => io.route(cs, bud) }
  const keys: { name: string; metadata?: any }[] = []
  let cursor: string | undefined
  do { const l = await kv.list({ prefix: "s:", cursor }); keys.push(...l.keys); cursor = l.list_complete ? undefined : l.cursor } while (cursor)
  // records with a flight in its window now, or whose old windows say a flight has ended (to prune it)
  const due = keys.filter(k => { const w = k.metadata && k.metadata.w; return !Array.isArray(w) || w.some((x: number[]) => x[0] <= s && s < x[1] + 2 * 86400) })
  const jobs: { key: string; rec: any; st: Record<string, State>; f: Flight }[] = []
  const recs: { key: string; rec: any; st: Record<string, State>; st0: string }[] = []
  for (const k of due) {
    const key = k.name.slice(2), rec = await kv.get(k.name, "json")
    if (!rec || !rec.sub) continue
    const st: Record<string, State> = (await kv.get("t:" + key, "json")) || {}
    recs.push({ key, rec, st, st0: JSON.stringify(st) })
    for (const f of rec.flights as Flight[]) { const x = st[f.id]; if (f.a <= now && now < f.b && !(x && x.ld) && !f.ld) jobs.push({ key, rec, st, f }) }
  }
  // more than MAX_CHECKS: start somewhere else each run, so a long list is covered across runs
  const off = jobs.length > MAX_CHECKS ? Math.floor(now / (3 * MIN)) % jobs.length : 0
  const gone = new Set<string>()
  for (const j of jobs.slice(off).concat(jobs.slice(0, off)).slice(0, MAX_CHECKS)) {
    if (gone.has(j.key)) continue
    if (bud.left() < 8) break // keep room for the lookups and sends of one more flight
    const st = j.st[j.f.id] || (j.st[j.f.id] = {})
    out.checked++
    const evs = await checkFlight(j.f, st, now, bio).catch(() => [] as Ev[])
    // save the state (nUp / nLd) BEFORE sending: if the write fails nothing is sent, so a KV error can never repeat an alert
    if (evs.length) {
      const rc = recs.find(r => r.key === j.key)!, st1 = JSON.stringify(j.st)
      try { await kv.put("t:" + j.key, st1, { expirationTtl: 10 * 86400 }); rc.st0 = st1 } catch (err) { continue }
    }
    for (const e of evs) {
      let code = 0
      try { code = await send(env, j.rec.sub, message(j.f, e)) } catch (err) { code = 0 }
      if (code === 404 || code === 410) { gone.add(j.key); break }
      if (code >= 200 && code < 300) out.sent++
    }
  }
  for (const r of recs) {
    if (gone.has(r.key)) { out.gone++; await Promise.all([kv.delete("s:" + r.key), kv.delete("t:" + r.key)]); continue }
    // past flights (two days after their window, like planPrune) and their state go
    const live = (r.rec.flights as Flight[]).filter(f => now < f.b + 2 * DAY), ids = new Set(live.map(f => f.id))
    for (const id of Object.keys(r.st)) if (!ids.has(id)) delete r.st[id]
    if (live.length !== r.rec.flights.length) {
      out.pruned += r.rec.flights.length - live.length
      const last = live.reduce((m, f) => Math.max(m, f.b), 0)
      try { await kv.put("s:" + r.key, JSON.stringify({ ...r.rec, flights: live }), { expiration: Math.ceil(Math.max(now + 7 * DAY, last + 3 * DAY) / 1000), metadata: { w: windows(live, now) } }) } catch (e) {}
    }
    const st1 = JSON.stringify(r.st)
    if (st1 !== r.st0) { try { if (st1 === "{}") await kv.delete("t:" + r.key); else await kv.put("t:" + r.key, st1, { expirationTtl: 10 * 86400 }) } catch (e) {} }
  }
  return out
}

// adsbdb's callsign -> route lookup, as routeFor() in site/app.js does it. null = no route listed; throws on a
// temporary failure so it is tried again next run.
export async function adsbdbRoute(cs: string, f: typeof fetch = fetch): Promise<Route | null> {
  const r = await f("https://api.adsbdb.com/v0/callsign/" + encodeURIComponent(cs), { headers: { accept: "application/json", "user-agent": "flight-timer/2.0" }, signal: AbortSignal.timeout(5000) })
  if (r.status === 404) return null
  if (!r.ok) throw new Error("route lookup " + r.status)
  const j: any = await r.json().catch(() => null), fr = j && j.response && j.response.flightroute
  if (!fr || !fr.origin || !fr.destination) return null
  const ap = (a: any) => ({ code: a.iata_code || a.icao_code || "", city: String(a.municipality || a.name || a.iata_code || ""), ll: [Number(a.longitude), Number(a.latitude)] })
  const o = ap(fr.origin), d = ap(fr.destination)
  if (![...o.ll, ...d.ll].every(isFinite)) return null
  return { o, d, icao: fr.callsign_icao || fr.callsign || cs }
}
