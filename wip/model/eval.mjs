// Calibrate on val, pick threshold, report on test.  node eval.mjs [examples.json] [model.json]
import fs from 'fs'
const [, , IN = 'data/examples.json', MOD = 'data/model.json'] = process.argv
const { ex, T1, T2 } = JSON.parse(fs.readFileSync(IN)), W = JSON.parse(fs.readFileSync(MOD))
const TARGET = +(process.env.TARGET || 0.96)
const mlp = x => { let s = W.b2; for (let h = 0; h < W.b1.length; h++) { let z = W.b1[h]; for (let i = 0; i < x.length; i++) z += W.W1[h][i] * x[i]; s += W.W2[h] * Math.tanh(z) } return s }
for (const e of ex) e.sc = e.X.map(mlp)
const probs = (e, T) => { if (!e.sc.length) return []; const mx = Math.max(...e.sc), z = e.sc.map(s => Math.exp((s - mx) / T)), Z = z.reduce((a, b) => a + b, 0); return z.map(v => v / Z) }
const val = ex.filter(e => e.split === 'val'), test = ex.filter(e => e.split === 'test')
// temperature: min NLL on val (examples whose truth survived elimination)
let bestT = 1, bn = 1e9
for (let T = 0.3; T <= 3.01; T += 0.05) { let n = 0; for (const e of val) if (e.y >= 0) n -= Math.log(probs(e, T)[e.y] + 1e-12); if (n < bn) { bn = n; bestT = +T.toFixed(2) } }
const pred = (e, T = bestT) => { const p = probs(e, T); if (!p.length) return { k: -1, c: 0, ok: false }; let k = 0; for (let i = 1; i < p.length; i++) if (p[i] > p[k]) k = i; return { k, c: p[k], ok: k === e.y, code: e.codes[k] } }
for (const e of ex) e.pr = pred(e)
// threshold: smallest t such that precision of {conf>=t} on val >= TARGET for t and every higher cut (with >=30 answered)
const curve = set => { const s = set.map(e => e.pr).sort((a, b) => b.c - a.c); let ok = 0; return s.map((p, i) => { ok += p.ok; return { c: p.c, prec: ok / (i + 1), n: i + 1 } }) }
const vc = curve(val.filter(e => e.trail)); let thr = 1
{ let minPrecAbove = 1; for (let i = 0; i < vc.length; i++) { if (i + 1 < 30) continue } 
  // walk from the top: keep the lowest cut whose precision and all stricter cuts' precision >= TARGET
  for (let i = 0; i < vc.length; i++) { if (vc[i].prec < TARGET && i >= 29) break; if (i >= 29) thr = vc[i].c } }
const pct = x => (100 * x).toFixed(1) + '%'
const acc = set => set.length ? pct(set.filter(e => e.pr.ok).length / set.length) + ` (n=${set.length}, flights=${new Set(set.map(e => e.fid)).size})` : 'n=0'
const sel = (set, t = thr) => { const a = set.filter(e => e.pr.c >= t); return `prec ${a.length ? pct(a.filter(e => e.pr.ok).length / a.length) : '-'} cov ${pct(a.length / Math.max(1, set.length))} (${a.filter(e => e.pr.ok).length}/${a.length} of ${set.length})` }
const bucket = d => d < 100 ? '<100' : d < 300 ? '100-300' : d < 800 ? '300-800' : '>800'
const out = []
const log = (...a) => { out.push(a.join(' ')); console.log(...a) }
// baselines (same elimination, no network)
const base1 = e => { if (!e.codes.length) return false; let k = -1; for (let i = 0; i < e.codes.length; i++) if (e.hub[i] >= 0.3 && (k < 0 || e.d[i] < e.d[k])) k = i
  if (k < 0) for (let i = 0; i < e.codes.length; i++) if (k < 0 || (e.big[i] - e.big[k]) * 1000 - (e.d[i] - e.d[k]) > 0) k = i; return k === e.y }
const base2 = e => { if (!e.codes.length) return false; let k = 0; for (let i = 1; i < e.codes.length; i++) if (e.hub[i] > e.hub[k]) k = i; return k === e.y }
const base3 = e => { if (!e.codes.length) return false; let k = 0; for (let i = 1; i < e.codes.length; i++) if (e.X[i][0] * 45 / 20 * 50 + e.d[i] < e.X[k][0] * 45 / 20 * 50 + e.d[k]) k = i; return k === e.y }
const bacc = (set, f) => pct(set.filter(f).length / Math.max(1, set.length))
log(`T1 ${new Date(T1 * 1e3).toISOString()} T2 ${new Date(T2 * 1e3).toISOString()} temperature ${bestT} threshold ${thr.toFixed(3)} (val target ${TARGET})`)
for (const [name, S] of [['VAL', val], ['TEST', test]]) {
  for (const tr of [1, 0]) {
    const s = S.filter(e => e.trail === tr)
    log(`\n== ${name} ${tr ? 'with trail' : 'no trail (instantaneous only)'} ==`)
    log('100%-coverage top-1, all labels:', acc(s))
    const obs = s.filter(e => e.src !== 'routedb'), strictObs = s.filter(e => e.src === 'touch')
    log('  observed landings (touch+approach):', acc(obs), '| touch only:', acc(strictObs), '| routedb-fit labels:', acc(s.filter(e => e.src === 'routedb')))
    log('  truth removed by elimination (observed):', pct(obs.filter(e => e.y < 0).length / Math.max(1, obs.length)))
    log('  baselines on observed (same elimination, no NN): nearest-hub-ahead', bacc(obs, base1), '| biggest-hub', bacc(obs, base2), '| nearest-ahead', bacc(obs, base3))
    for (const ph of ['climb', 'cruise', 'descent']) log(`  phase ${ph}:`, acc(obs.filter(e => e.phase === ph)), '|', sel(obs.filter(e => e.phase === ph)))
    for (const b of ['<100', '100-300', '300-800', '>800']) log(`  remaining ${b} nm:`, 'obs', acc(obs.filter(e => bucket(e.dTrue) === b)), '| routedb', acc(s.filter(e => e.src === 'routedb' && bucket(e.dTrue) === b)))
    log(`  origin known:`, acc(obs.filter(e => e.origin)), '| unknown:', acc(obs.filter(e => !e.origin)))
    log(`  circling/turning:`, acc(obs.filter(e => e.circ)))
    log(`  SELECTIVE @thr observed:`, sel(obs), '| touch:', sel(strictObs), '| routedb:', sel(s.filter(e => e.src === 'routedb')))
    if (name === 'TEST' && tr) {
      const later = obs.filter(e => e.t >= T1); log('  strict-time subset (snapshot taken after every training label):', acc(later), '|', sel(later))
      log('  precision-coverage (test observed, trail):'); const c = curve(obs)
      for (const q of [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1]) { const r = c[Math.max(0, Math.round(q * c.length) - 1)]; if (r) log(`    cov ${pct(q)} conf>=${r.c.toFixed(3)} prec ${pct(r.prec)}`) }
      for (const t of [0.5, 0.6, 0.7, 0.8, 0.9, 0.95]) log(`    thr ${t}:`, sel(obs, t))
      const byAl = {}; for (const e of obs) (byAl[e.al] ||= []).push(e)
      log('  top airlines:'); for (const [al, s2] of Object.entries(byAl).sort((a, b) => b[1].length - a[1].length).slice(0, 10)) log(`    ${al}: top1 ${acc(s2)} | ${sel(s2)}`)
      log('  failures (confident & wrong):')
      for (const e of obs.filter(e => e.pr.c >= thr && !e.pr.ok).slice(0, 12)) log(`    ${e.cs} ${e.type} ${e.phase} alt ${e.alt} truth ${e.label} (${e.dTrue} nm, ${e.y < 0 ? 'eliminated: ' + e.why : 'rank ' + (1 + [...e.sc].sort((a, b) => b - a).indexOf(e.sc[e.y]))}) said ${e.pr.code} conf ${e.pr.c.toFixed(2)}`)
      const whys = {}; for (const e of obs.filter(e => e.y < 0)) whys[e.why] = (whys[e.why] || 0) + 1; log('  elimination misses by rule:', JSON.stringify(whys))
    }
  }
}
{ const trn = ex.filter(e => e.split === 'train' && e.src !== 'routedb'), whys = {}; for (const e of trn.filter(e => e.y < 0)) whys[e.why] = (whys[e.why] || 0) + 1
  log(`\nTRAIN observed: truth removed by elimination ${pct(trn.filter(e => e.y < 0).length / trn.length)} of ${trn.length}`, JSON.stringify(whys))
  const tw = ex.filter(e => e.split === 'train' && e.src === 'routedb'); log(`TRAIN routedb: removed ${pct(tw.filter(e => e.y < 0).length / Math.max(1, tw.length))} of ${tw.length}`)
  log('mean candidates after elimination:', (ex.reduce((a, e) => a + e.codes.length, 0) / ex.length).toFixed(1)) }
fs.writeFileSync(MOD.replace('.json', '_cal.json'), JSON.stringify({ T: bestT, THR: +thr.toFixed(4) }))
fs.writeFileSync('data/report.txt', out.join('\n'))
