import type { Config } from "@netlify/functions"

// Calendar relay for the Ramp board: POST /api/ics with JSON {"u": <https URL of an .ics feed>} and the header
// x-flight-timer: 1 -> the feed as text/calendar. The address travels in the body so platform request logs don't
// record it, and other sites can't send the header without a preflight this never approves.
// GET /api/ics?u=... still works for pages that were already open before the change.
// Browsers can't read Google/Apple/Outlook feeds directly (no CORS), so this fetches them once on the user's behalf.
// The URL is a secret ("secret address"): it is never logged, never stored, never cached (private, no-store), and only
// https URLs on known calendar hosts are fetched, so this is not an open proxy.

export const MAX_BYTES = 2 * 1024 * 1024
const TIMEOUT_MS = 8000
const MAX_HOPS = 3

// calendar.google.com, iCloud (p01-caldav.icloud.com ...), Outlook.com / Microsoft 365
export function hostOk(host: string): boolean {
  const h = host.toLowerCase()
  return h === "calendar.google.com" || h === "outlook.office365.com" || h === "outlook.live.com" || /^p\d{1,3}-caldav\.icloud\.com$/.test(h)
}

// Returns the URL when it is an allowed https calendar address, else null (no credentials, no odd ports).
export function allowedUrl(raw: string | null | undefined): URL | null {
  if (!raw || raw.length > 2048) return null
  let u: URL
  try { u = new URL(raw) } catch { return null }
  if (u.protocol !== "https:" || u.username || u.password || (u.port && u.port !== "443") || !hostOk(u.hostname)) return null
  return u
}

const reply = (body: string, status: number, type: string) =>
  new Response(body, {
    status,
    headers: { "content-type": type, "content-disposition": "attachment", "cache-control": "private, no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" },
  })
const fail = (status: number, error: string) => reply(JSON.stringify({ error }), status, "application/json")

// {"u": "..."} from a small request body, else null (never more than 8 KB read)
async function bodyAddress(req: Request): Promise<string | null> {
  try {
    const reader = req.body?.getReader()
    if (!reader) return null
    const decoder = new TextDecoder()
    let text = "", n = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      n += value.byteLength
      if (n > 8192) { try { await reader.cancel() } catch { /* ignore */ } return null }
      text += decoder.decode(value, { stream: true })
    }
    const u = JSON.parse(text + decoder.decode())?.u
    return typeof u === "string" ? u : null
  } catch { return null }
}

export async function handle(req: Request, fetchImpl: typeof fetch = fetch): Promise<Response> {
  const allow = "GET, HEAD, OPTIONS, POST"
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { allow, "cache-control": "private, no-store" } })
  let raw: string | null
  if (req.method === "POST") {
    if (req.headers.get("x-flight-timer") !== "1") return fail(403, "Not allowed")
    raw = await bodyAddress(req)
  } else if (req.method === "GET" || req.method === "HEAD") raw = new URL(req.url).searchParams.get("u")
  else { const no = fail(405, "POST only"); no.headers.set("allow", allow); return no }
  let u = allowedUrl(raw)
  if (!u) return fail(400, "Give u=<https address of a Google, Apple or Outlook calendar feed>")
  try {
    let res: Response | null = null
    for (let hop = 0; hop <= MAX_HOPS; hop++) {
      // redirects are followed by hand so every hop is checked against the same allow-list
      res = await fetchImpl(u.href, { redirect: "manual", headers: { accept: "text/calendar, text/plain;q=0.8, */*;q=0.1", "user-agent": "FlightTimer/1.0 (calendar import)" }, signal: AbortSignal.timeout(TIMEOUT_MS) })
      if (res.status >= 300 && res.status < 400) {
        const next = allowedUrl(res.headers.get("location") ? new URL(res.headers.get("location") as string, u).href : null)
        if (!next) return fail(502, "The calendar sent us somewhere we don't follow.")
        u = next; res = null; continue
      }
      break
    }
    if (!res) return fail(502, "Too many redirects.")
    if (!res.ok) return fail(res.status === 404 || res.status === 403 || res.status === 401 ? 404 : 502, "The calendar address didn't answer. Check that it is the secret iCal address.")
    const declared = Number(res.headers.get("content-length") || 0)
    if (declared > MAX_BYTES) return fail(413, "That calendar is too large (over 2 MB).")
    // read at most MAX_BYTES, so a missing or wrong content-length can't make us buffer more
    const reader = res.body?.getReader()
    const chunks: Uint8Array[] = []
    let n = 0
    if (reader) {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        n += value.byteLength
        if (n > MAX_BYTES) { try { await reader.cancel() } catch { /* ignore */ } return fail(413, "That calendar is too large (over 2 MB).") }
        chunks.push(value)
      }
    }
    const buf = new Uint8Array(n)
    let o = 0
    for (const c of chunks) { buf.set(c, o); o += c.byteLength }
    const text = new TextDecoder("utf-8").decode(buf)
    if (!/BEGIN:VCALENDAR/i.test(text.slice(0, 4096))) return fail(422, "That address isn't an iCal calendar feed.")
    return reply(req.method === "HEAD" ? "" : text, 200, "text/calendar; charset=utf-8")
  } catch {
    // never log the address: the error says nothing about it
    return fail(502, "Couldn't reach the calendar.")
  }
}

export default (req: Request) => handle(req)

export const config: Config = { path: "/api/ics", method: ["GET", "HEAD", "OPTIONS", "POST"] }
