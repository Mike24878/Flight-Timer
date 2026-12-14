// Merge the sourced research tables (../research/*_sourced.csv) into the model lookup tables in data/.
// Called at the end of make_features.mjs, so `node make_features.mjs` always gives merged tables. Can also run alone,
// but only on freshly built (unmerged) tables: it refuses to run twice, so the result is always the same.
// Cities, arrivals and live feeds are deliberately NOT merged. Also writes data/merge_report.md, merge_text_differences.csv, merge_summary.json.
import fs from 'fs'; import zlib from 'zlib'; import path from 'path'
import { fileURLToPath } from 'url'
const HERE = path.dirname(fileURLToPath(import.meta.url))
export function mergeResearch({ dataDir = HERE + '/data/', researchDir = HERE + '/../research/' } = {}) {
  const D = dataDir, I = researchDir, O = dataDir
  if (/(^|,)copied_from(,|$)/.test(fs.readFileSync(D + 'aircraft.csv', 'utf8').split('\n')[0])) throw new Error('data/aircraft.csv is already merged; run make_features.mjs to rebuild the base tables first')

  // ---------- csv ----------
  function parse(t) { const rows = []; let r = [], f = '', q = false
    for (let i = 0; i < t.length; i++) { const c = t[i]
      if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++ } else q = false } else f += c }
      else if (c === '"') q = true; else if (c === ',') { r.push(f); f = '' }
      else if (c === '\n') { r.push(f); rows.push(r); r = []; f = '' } else if (c !== '\r') f += c }
    if (f || r.length) { r.push(f); rows.push(r) } return rows }
  const table = t => { const [h, ...b] = parse(t).filter(r => r.length > 1 || r[0]); return { cols: h, rows: b.map(r => Object.fromEntries(h.map((k, i) => [k, r[i] ?? '']))) } }
  const esc = v => { v = v == null ? '' : String(v); return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v }
  const writeCSV = (f, cols, rows) => fs.writeFileSync(f, cols.join(',') + '\n' + rows.map(r => cols.map(c => esc(r[c])).join(',')).join('\n') + '\n')
  const num = v => { if (v === '' || v == null) return null; const n = Number(v); return Number.isFinite(n) ? n : null }

  // per-field source URLs: "a,b=url1 ; url2 | c=url3"  (split on first '=' only, URLs may hold '=')
  function urlMap(s) { const m = {}
    for (const g of (s || '').split(' | ')) { const i = g.indexOf('='); if (i < 0) continue
      const urls = g.slice(i + 1).split(' ; ').map(x => x.trim()).filter(x => /^https?:/.test(x))
      for (const c of g.slice(0, i).split(',')) if (c.trim() && urls.length) m[c.trim()] = urls }
    return m }

  // ---------- dataset rows ----------
  const ds = []
  for (const s of ['train', 'val', 'test']) { const t = table(zlib.gunzipSync(fs.readFileSync(D + s + '.csv.gz')).toString('utf8'))
    for (const r of t.rows) ds.push({ type: r.aircraft_type, label: r.label, airline: (r.callsign || '').slice(0, 3) }) }
  const N = ds.length
  const dsCount = (key) => { const m = new Map(); for (const r of ds) if (r[key]) m.set(r[key], (m.get(r[key]) || 0) + 1); return m }
  const cnt = { type: dsCount('type'), label: dsCount('label'), airline: dsCount('airline') }
  const cov = (tbl, keyCol, dkey, pred) => { let n = 0; const idx = new Map(tbl.map(r => [r[keyCol], r])); for (const [k, c] of cnt[dkey]) { const r = idx.get(k); if (r && pred(r)) n += c } return n }
  const pct = n => (100 * n / N).toFixed(1) + '%'
  const filled = c => r => r[c] !== '' && r[c] != null

  // ---------- generic merge ----------
  // spec: { name, keyOld, keyNew, oldFile, newFile, overlap: {oldCol: {from: newCol, kind: 'num'|'text'|'deg'}}, addCols: {newCol: outCol},
  //         suffix: '_openap'|'_prev', fillBlank: {oldCol: newCol}, force: (row, newRow) => ..., }
  const disagreements = [], textDiffs = [], notes = []
  function merge(spec) {
    const old = table(fs.readFileSync(D + spec.oldFile, 'utf8')), neu = table(fs.readFileSync(I + spec.newFile, 'utf8'))
    const nk = new Map(); let dups = 0, nokey = 0
    for (const r of neu.rows) { const k = r[spec.keyNew]; if (!k) { nokey++; continue } if (nk.has(k)) { dups++; continue } nk.set(k, r) }
    const outRows = old.rows.map(r => ({ ...r })), seen = new Set(outRows.map(r => r[spec.keyOld]))
    let addedRows = 0
    for (const [k, nr] of nk) if (!seen.has(k) && (!spec.addRowIf || spec.addRowIf(nr))) { const r = Object.fromEntries(old.cols.map(c => [c, ''])); r[spec.keyOld] = k; r.__new = 1; outRows.push(r); addedRows++ }
    const suffixCols = new Set(), changed = new Set(), unsourcedSkipped = {}
    const newCols = Object.entries(spec.addCols)
    for (const r of outRows) { const nr = nk.get(r[spec.keyOld]); if (!nr) continue
      const um = urlMap(nr.source_urls); const old0 = { ...r }
      const note = []
      for (const [oc, o] of Object.entries(spec.overlap)) { const nv = nr[o.from]; if (nv === '') continue
        const ov = r[oc]; const sourced = !!um[o.from] || (spec.forceFields || []).includes(r[spec.keyOld] + ':' + oc)
        if (!sourced) { unsourcedSkipped[oc] = (unsourcedSkipped[oc] || 0) + 1; continue }
        if (o.kind === 'text') { if (ov !== '' && ov.toLowerCase() !== nv.toLowerCase()) { r[oc + spec.suffix] = ov; suffixCols.add(oc + spec.suffix); textDiffs.push({ table: spec.name, key: r[spec.keyOld], field: oc, old: ov, new: nv, src: (um[o.from] || [])[0] || '' }) } }
        else { const a = num(ov), b = num(nv); if (b == null) continue
          if (a == null) {} // old blank: just fill
          else { const tol = o.kind === 'deg' ? Math.abs(a - b) > 0.01 : (a !== 0 && Math.abs(b - a) / Math.abs(a) > 0.05)
            if (tol) { r[oc + spec.suffix] = ov; suffixCols.add(oc + spec.suffix) }
            const big = o.kind === 'deg' ? Math.abs(a - b) > 0.1 : (a !== 0 && Math.abs(b - a) / Math.abs(a) > 0.10)
            if (big) disagreements.push({ table: spec.name, key: r[spec.keyOld], field: oc, old: ov, new: nv, rel: o.kind === 'deg' ? Math.abs(a - b) : Math.abs(b - a) / Math.abs(a), unit: o.kind, src: (um[o.from] || [])[0] || '', alias: r.based_on || '' }) } }
        r[oc] = nv }
      for (const [oc, nc] of Object.entries(spec.fillBlank || {})) if (r[oc] === '' && nr[nc] !== '' && um[nc]) r[oc] = nr[nc]
      for (const [nc, oc] of newCols) if (nr[nc] !== '') r[oc] = nr[nc]
      r.sources = nr.source_urls
      if (spec.post) spec.post(r, nr, old0, um)
      if (r.__new || Object.keys(r).some(c => c !== 'sources' && r[c] !== old0[c])) changed.add(r[spec.keyOld]) }
    const outCols = [...old.cols, ...newCols.map(([, oc]) => oc).filter(c => !old.cols.includes(c)), ...[...suffixCols].sort(), ...(spec.extraCols || []), 'sources']
    writeCSV(O + spec.oldFile, outCols, outRows)
    return { old: old.rows, out: outRows, outCols, oldCols: old.cols, changed, addedRows, dups, nokey, unsourcedSkipped, nResearch: nk.size, spec }
  }

  // ================= AIRCRAFT =================
  const AUDIT = []   // audit fixes applied, recorded in the report
  const fixAircraft = (r, nr, old0, um) => {
    const t = r.icao_type
    if (t === 'B78X') { const was = r.range_published_km; r.range_published_km = '11730'; AUDIT.push(`B78X range_published_km: research value ${nr.range_published_km} was copied from the 777; set to 11730 km (6,330 nm, Boeing 787-10). Old table value ${old0.range_published_km || 'blank'}.`)
      r.sources += ' | range_published_km=audit fix: 6,330 nm Boeing 787-10 (replaces wrong research value)' }
    if (t === 'F2TH' || t === 'F900') { AUDIT.push(`${t} range_published_km: research ${nr.range_published_km} (7408, same as CL60 = copy across three types) blanked. Old table value ${old0.range_published_km || 'blank'}.`); r.range_published_km = old0.range_published_km && !r.__new ? old0.range_published_km : ''
      if (r.range_published_km) AUDIT[AUDIT.length - 1] += ' Kept the old value.' }
    if (t === 'CL60') AUDIT.push(`CL60 range_published_km: kept research 7408 (old ${old0.range_published_km || 'blank'}).`)
    if (t === 'A306') AUDIT.push(`A306 range_published_km: used research ${nr.range_published_km} over old ${old0.range_published_km}.`)
    if (old0.based_on) { // alias row: research replaces the copied numbers, based_on cleared, old base kept in copied_from
      const rep = [], left = []
      for (const c of ['mtow_kg', 'mlw_kg', 'oew_kg', 'max_fuel_l', 'range_published_km']) (r[c] !== old0[c] ? rep : left).push(c)
      r.copied_from = old0.based_on; r.based_on = ''
      AUDIT.push(`${t} (alias of ${old0.based_on}): based_on cleared, copied_from=${old0.based_on}. Replaced by research: ${rep.join(', ') || 'nothing'}; not covered by research (still the copied value): ${left.join(', ') || 'none'}. range_km (OpenAP typical trip) untouched; other copied columns (pax, cruise, WRAP) are still the base type's.`) } }
  const AC = merge({ name: 'aircraft', keyOld: 'icao_type', keyNew: 'icao_type', oldFile: 'aircraft.csv', newFile: 'aircraft_sourced.csv', suffix: '_openap',
    forceFields: ['A306:range_published_km'],
    overlap: { engines: { from: 'engines', kind: 'num' }, engine_type: { from: 'engine_type', kind: 'text' }, mtow_kg: { from: 'mtow_kg', kind: 'num' }, mlw_kg: { from: 'mlw_kg', kind: 'num' },
      oew_kg: { from: 'oew_kg', kind: 'num' }, max_fuel_l: { from: 'max_fuel_l', kind: 'num' }, range_published_km: { from: 'range_published_km', kind: 'num' },
      cruise_mach: { from: 'cruise_mach', kind: 'num' }, ceiling_ft: { from: 'max_ceiling_ft', kind: 'num' }, wingspan_m: { from: 'wingspan_m', kind: 'num' } },   // range_km is never touched
    fillBlank: { name: 'model' },
    addCols: Object.fromEntries(['manufacturer', 'model', 'variant_notes', 'wake_category', 'mzfw_kg', 'max_payload_kg', 'pax_max_cert', 'typical_seats_2class', 'typical_seats_1class', 'range_payload_basis', 'cruise_ktas', 'typical_cruise_fl_band', 'length_m', 'takeoff_field_length_m', 'landing_field_length_m', 'approach_speed_kt', 'icao_aerodrome_ref_code', 'faa_adg', 'faa_aac', 'freighter_variant', 'first_flight_year', 'in_production', 'as_of'].map(c => [c, c === 'as_of' ? 'research_as_of' : c])),
    extraCols: ['copied_from'], post: fixAircraft })
  // name for rows new from research: "Manufacturer Model"
  for (const r of AC.out) if (r.__new && !r.name) r.name = [r.manufacturer, r.model].filter(Boolean).join(' ')
  // post() ran before name was set for new rows; rewrite file with final names
  writeCSV(O + 'aircraft.csv', AC.outCols, AC.out)

  // ================= AIRPORTS =================
  const labelSet = new Set(cnt.label.keys())
  const AP = merge({ name: 'airports', keyOld: 'code', keyNew: 'iata', oldFile: 'airports.csv', newFile: 'airports_sourced.csv', suffix: '_prev',
    addRowIf: nr => labelSet.has(nr.iata) || true,
    overlap: { icao: { from: 'icao', kind: 'text' }, elevation_ft: { from: 'elevation_ft', kind: 'num' }, n_runways: { from: 'n_runways', kind: 'num' }, longest_runway_ft: { from: 'longest_runway_ft', kind: 'num' },
      lat: { from: 'lat', kind: 'deg' }, lon: { from: 'lon', kind: 'deg' }, iso_country: { from: 'country', kind: 'text' } },
    addCols: Object.fromEntries(['name', 'city', 'metro_area', 'timezone', 'pax_annual', 'pax_year', 'movements_annual', 'movements_year', 'cargo_tonnes_annual', 'cargo_year', 'runway_list', 'curfew', 'slot_coordinated', 'main_airlines',
      'is_hub_for', 'is_cargo_hub_for', 'international', 'customs', 'typical_runway_config', 'row_reason', 'us_enplanements', 'us_enplanements_year', 'world_pax_rank', 'ils_by_runway', 'as_of'].map(c => [c, c === 'is_hub_for' ? 'is_hub_for_raw' : c === 'as_of' ? 'research_as_of' : c])) })

  // ================= AIRLINES =================
  const AL = merge({ name: 'airlines', keyOld: 'icao', keyNew: 'icao', oldFile: 'airlines.csv', newFile: 'airlines_sourced.csv', suffix: '_prev',
    overlap: { iata: { from: 'iata', kind: 'text' }, radio_callsign: { from: 'radio_callsign', kind: 'text' }, country: { from: 'country', kind: 'text' } },
    fillBlank: { name: 'name' },
    addCols: Object.fromEntries(['name', 'alliance', 'business_model', 'parent_group', 'fleet_size', 'fleet_by_type', 'hubs', 'focus_cities', 'bases', 'operates_for', 'flight_number_ranges', 'long_haul', 'as_of'].map(c => [c, c === 'name' ? 'name_legal' : c === 'hubs' ? 'official_hubs' : c === 'as_of' ? 'research_as_of' : c])) })
  // hub1..hub3 (route-derived) are untouched; official_hubs is the research list.

  // ---------- coverage ----------
  const cr = [], add = (t, label, bt, at, k, dk, pred) => cr.push({ t, label, before: cov(bt, k, dk, pred), after: cov(at, k, dk, pred) })
  add('aircraft', 'type present in table', AC.old, AC.out, 'icao_type', 'type', () => true)
  add('aircraft', 'has mtow_kg', AC.old, AC.out, 'icao_type', 'type', filled('mtow_kg'))
  add('aircraft', 'has range_published_km', AC.old, AC.out, 'icao_type', 'type', filled('range_published_km'))
  add('aircraft', 'has wake_category', AC.old, AC.out, 'icao_type', 'type', filled('wake_category'))
  add('aircraft', 'exact numbers (not copied from a base type)', AC.old, AC.out, 'icao_type', 'type', r => !r.based_on)
  add('airports', 'label airport present in table', AP.old, AP.out, 'code', 'label', () => true)
  add('airports', 'has longest_runway_ft', AP.old, AP.out, 'code', 'label', filled('longest_runway_ft'))
  add('airports', 'has timezone', AP.old, AP.out, 'code', 'label', filled('timezone'))
  add('airports', 'has pax_annual', AP.old, AP.out, 'code', 'label', filled('pax_annual'))
  add('airports', 'has movements_annual', AP.old, AP.out, 'code', 'label', filled('movements_annual'))
  add('airlines', 'airline present in table', AL.old, AL.out, 'icao', 'airline', () => true)
  add('airlines', 'has name', AL.old, AL.out, 'icao', 'airline', filled('name'))
  add('airlines', 'has hub1 (route-derived)', AL.old, AL.out, 'icao', 'airline', filled('hub1'))
  add('airlines', 'has official_hubs', AL.old, AL.out, 'icao', 'airline', filled('official_hubs'))
  add('airlines', 'has fleet_size', AL.old, AL.out, 'icao', 'airline', filled('fleet_size'))
  add('airlines', 'has alliance or business_model', AL.old, AL.out, 'icao', 'airline', r => !!(r.alliance || r.business_model))

  // ---------- report ----------
  disagreements.sort((a, b) => (b.unit === 'deg' ? 1e9 : 0) - (a.unit === 'deg' ? 1e9 : 0) || b.rel - a.rel)
  const numDis = disagreements.filter(d => d.unit !== 'deg').sort((a, b) => b.rel - a.rel), degDis = disagreements.filter(d => d.unit === 'deg').sort((a, b) => b.rel - a.rel)
  const dis = [...numDis, ...degDis]
  const fmtRel = d => d.unit === 'deg' ? (d.rel.toFixed(3) + ' deg') : (100 * d.rel).toFixed(0) + '%'
  const disRow = d => `| ${d.table} | ${d.key}${d.alias ? ' (alias of ' + d.alias + ')' : ''} | ${d.field} | ${d.old} | ${d.new} | ${fmtRel(d)} | ${d.src} |`
  let md = `# Research merge report\n\nDataset rows: ${N} (train+val+test). "Covered" = share of dataset rows whose key (aircraft_type / label / first 3 letters of callsign) is in the table with that field filled. Generated by merge_research.mjs.\n\n`
  md += `Left out on purpose: cities, arrivals, live feeds. Research \`range_km\` is never touched (OpenAP typical trip, different meaning from published range). Old values are kept in \`<field>_openap\` (aircraft) or \`<field>_prev\` (airports, airlines) where numbers differ by more than 5% (coordinates: more than 0.01 degree; text: any difference).\n\n`
  md += `## Audit fixes applied\n\n` + AUDIT.map(a => '- ' + a).join('\n') + `\n- Airports: research \`is_hub_for\` kept only as \`is_hub_for_raw\` (mixes bases and regionals; do not use as a hub feature).\n- Airlines: our route-derived \`hub1..hub3\` kept; research hubs added as \`official_hubs\` (only ${AL.out.filter(r => r.official_hubs).length}/${AL.out.length} rows filled; research hub list is ~59% filled).\n\n`
  for (const [T, name] of [[AC, 'aircraft'], [AP, 'airports'], [AL, 'airlines']]) {
    md += `## ${name}\n\n- Rows before: ${T.old.length}; after: ${T.out.length} (${T.addedRows} new rows from research). Research rows read: ${T.nResearch}${T.dups ? `; ${T.dups} duplicate keys ignored (first kept)` : ''}${T.nokey ? `; ${T.nokey} rows without key skipped` : ''}.\n- Existing rows that gained or changed data: ${T.changed.size - T.addedRows}. Total rows touched by research: ${T.changed.size}.\n- Columns before: ${T.oldCols.length}; after: ${T.outCols.length}. New: ${T.outCols.filter(c => !T.oldCols.includes(c)).join(', ')}.\n`
    const us = Object.entries(T.unsourcedSkipped); if (us.length) md += `- Research values for overlapping fields skipped because they had no source URL: ${us.map(([k, v]) => k + ' ' + v).join(', ')}.\n`
    md += `\n| Coverage of dataset rows | before | after |\n|---|---|---|\n` + cr.filter(c => c.t === name).map(c => `| ${c.label} | ${pct(c.before)} | ${pct(c.after)} |`).join('\n') + '\n\n'
    const dd = dis.filter(d => d.table === name)
    md += `### Fields where old and new differ by more than 10% (${dd.length}${name === 'airports' ? '; coordinates: more than 0.1 degree' : ''})\n\n` + (dd.length ? `| table | key | field | old | new | diff | source |\n|---|---|---|---|---|---|---|\n` + dd.map(disRow).join('\n') : 'None.') + '\n\n'
    const tt = textDiffs.filter(d => d.table === name)
    if (tt.length) md += `### Text fields that differ (${tt.length}; research value used, old kept in \`_${T.spec.suffix.slice(1)}\`)\n\n` + (() => { const by = {}; for (const d of tt) by[d.field] = (by[d.field] || 0) + 1; return Object.entries(by).map(([k, v]) => `- ${k}: ${v}`).join('\n') })() + '\n\nFull list: out/text_differences.csv\n\n'
  }
  fs.writeFileSync(O + 'merge_report.md', md)
  writeCSV(O + 'merge_text_differences.csv', ['table', 'key', 'field', 'old', 'new', 'src'], textDiffs)
  fs.writeFileSync(O + 'merge_summary.json', JSON.stringify({ N, cr, top: dis.slice(0, 15), counts: Object.fromEntries([['aircraft', AC], ['airports', AP], ['airlines', AL]].map(([n, T]) => [n, { before: T.old.length, after: T.out.length, added: T.addedRows, gained: T.changed.size - T.addedRows, newCols: T.outCols.filter(c => !T.oldCols.includes(c)).length }])) }, null, 1))
  console.log('merge_research: ' + ['aircraft', 'airports', 'airlines'].map(n => { const c = JSON.parse(fs.readFileSync(O + 'merge_summary.json', 'utf8')).counts[n]; return `${n} ${c.before}->${c.after} rows, +${c.newCols} cols` }).join('; '))
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) mergeResearch()
