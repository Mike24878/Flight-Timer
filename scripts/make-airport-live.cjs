// Builds site/airport_live.json (the live airport cameras the app offers near landing) from the research file.
// Source: wip/research/airport_live.json on the `research` branch (notes: wip/research/_notes/feeds.md).
// Run:  node scripts/make-airport-live.cjs [path/to/research/airport_live.json]
//       (default: ../research/wip/research/airport_live.json, i.e. a `research` worktree next to this one)
// Output, keyed by IATA code; keys starting with "_" are metadata:
//   {k:'yt', v:videoId, c:channelId, n:channel name, t:title, s:'24/7'|'', w:what it shows, u:watch URL}  embed by video ID
//   {k:'ch', c, n, t, s:'24/7', w, u:channel URL}   embed the channel's current live stream (single-airport 24/7 channels only)
//   {k:'link', n, t, w, u}                          outbound link only (official webcam pages, LiveATC, channels with no usable video)
//   {k:'audio', n, t, u}                            embeddable audio player (only when the source allows embedding)
// Several channels rotate between airports (see the notes), so embed/live_stream?channel= is used only for a channel that
// is listed under one airport and says 24/7; everything else embeds the example video by its ID.
const fs = require('fs'), path = require('path')
const SRC_REL = 'wip/research/airport_live.json'
const src = process.argv[2] || path.join(__dirname, '..', '..', 'research', SRC_REL)
const out = path.join(__dirname, '..', 'site', 'airport_live.json')
const raw = JSON.parse(fs.readFileSync(src, 'utf8'))
const VID = /^https:\/\/(?:www\.)?youtube\.com\/watch\?v=([\w-]{11})$/, CH = /^UC[\w-]{22}$/, IATA = /^[A-Z]{3}$/
const httpsUrl = u => { try { const x = new URL(u); return x.protocol === 'https:' && !x.username && !x.password ? x.href : '' } catch (e) { return '' } }
// how many airports list each channel: a channel under more than one airport rotates, so its live_stream embed can show the wrong one
const seen = {}
for (const [iata, list] of Object.entries(raw)) for (const e of list || []) if (e && e.channel_id) (seen[e.channel_id] = seen[e.channel_id] || new Set()).add(iata)
const ROTATES = /several|other airports|another airport|multi|also stream|covers/i
const clean = s => String(s || '').replace(/\s+/g, ' ').trim()
const split = title => { const t = clean(title), i = t.indexOf(' - '); return i > 0 ? [t.slice(0, i), t.slice(i + 3)] : ['', t] }
// "view" mixes what the camera shows with notes for developers; keep only the part about the view
const viewOf = v => clean(v).split(/;\s*/).filter(x => x && !/embed|channel|example video|wikipedia|per the|sessions?\)?$/i.test(x)).join('; ').replace(/\s*\((?:[^()]*(?:channel|other|sessions|per )[^()]*)\)/gi, '').trim()
// a video listed under several airports belongs to the one its notes name ("Example video is ATL runway action")
const vidAt = {}
for (const [iata, list] of Object.entries(raw)) for (const e of list || []) { const m = e && /v=([\w-]{11})/.exec(e.example_url || ''); if (m) (vidAt[m[1]] = vidAt[m[1]] || []).push(iata) }
const ownerOf = (e, iata) => { const m = /example video is (?:of )?([A-Z]{3})\b/i.exec(e.view || ''); return m ? m[1].toUpperCase() : iata }
const trimNote = t => t.replace(/\s*\([^()]*(?:channel|occasional|some days|home base|;)[^()]*\)\s*$/i, '').trim()
const res = { _meta: { source: `research branch: ${SRC_REL}`, notes: 'research branch: wip/research/_notes/feeds.md', script: 'scripts/make-airport-live.cjs', generated: new Date().toISOString().slice(0, 10) } }
let n = 0, skipped = 0
for (const iata of Object.keys(raw).sort()) {
  if (!IATA.test(iata)) { skipped++; continue }
  const items = []
  for (const e of raw[iata] || []) {
    if (!e || e.verified === false) { skipped++; continue }
    const [name, rest] = split(e.title), t = trimNote(rest), w = viewOf(e.view), s = e.schedule === '24/7' ? '24/7' : ''
    const ch = CH.test(e.channel_id || '') ? e.channel_id : ''
    if (e.type === 'audio') { const u = httpsUrl(e.example_url || ''); if (u && e.embeddable === true) items.push({ k: 'audio', n: name, t, u }); else if (u) items.push({ k: 'link', n: name, t, w, u }); else skipped++; continue }
    if (e.type === 'link') { const u = httpsUrl(e.example_url || String(e.source || '').split(' | ')[0]); if (u) items.push({ k: 'link', n: (name || t).replace(/\s*\([^()]*\)\s*$/, ''), t: name ? t : '', w, u }); else skipped++; continue }
    if (e.type !== 'video') { skipped++; continue }
    const m = VID.exec(e.example_url || '')
    if (m && e.embeddable !== false && (vidAt[m[1]].length === 1 || ownerOf(e, iata) === iata)) { items.push({ k: 'yt', v: m[1], c: ch, n: name, t, s, w, u: `https://www.youtube.com/watch?v=${m[1]}` }); continue }
    const single = ch && seen[ch].size === 1 && !ROTATES.test(`${e.title} ${e.view} ${e.terms}`)
    if (ch && s === '24/7' && single && e.embeddable !== false) { items.push({ k: 'ch', c: ch, n: name, t, s, w, u: `https://www.youtube.com/channel/${ch}/live` }); continue }
    if (ch) { items.push({ k: 'link', n: name, t, w, u: `https://www.youtube.com/channel/${ch}` }); continue }
    skipped++
  }
  // 24/7 embeds first, then other embeds, then links
  const rank = x => (x.k === 'yt' || x.k === 'ch' ? (x.s === '24/7' ? 0 : 1) : x.k === 'audio' ? 2 : 3)
  items.sort((a, b) => rank(a) - rank(b))
  if (items.length) { res[iata] = items; n += items.length }
}
fs.writeFileSync(out, JSON.stringify(res, null, 0).replace(/\],"/g, '],\n"').replace(/^\{"_meta":(\{[^}]*\}),/, '{"_meta":$1,\n') + '\n')
console.log(`${Object.keys(res).length - 1} airports, ${n} entries written to ${path.relative(process.cwd(), out)} (${skipped} skipped)`)
