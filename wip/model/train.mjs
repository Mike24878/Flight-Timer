// Tiny MLP candidate scorer: score = w2 . tanh(W1 x + b1) + b2, softmax over a plane's candidates. Adam, written from scratch.
//   node train.mjs [examples.json] [out.json] [H]
import fs from 'fs'
const [, , IN = 'data/examples.json', OUT = 'data/model.json', Hs = '12'] = process.argv
const H = +Hs
const { ex } = JSON.parse(fs.readFileSync(IN))
const tr = ex.filter(e => e.split === 'train' && e.y >= 0 && e.X.length > 1)
const nf = tr[0].X[0].length
// weight: each flight counts once in total
const perF = {}; for (const e of tr) perF[e.fid] = (perF[e.fid] || 0) + 1
let s = 7; const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd())
const W = { W1: Array.from({ length: H }, () => Array.from({ length: nf }, () => gauss() * 0.3)), b1: Array(H).fill(0), W2: Array.from({ length: H }, () => gauss() * 0.3), b2: 0 }
const params = () => [...W.W1.flatMap((r, h) => r.map((_, i) => [W.W1[h], i])), ...W.b1.map((_, h) => [W.b1, h]), ...W.W2.map((_, h) => [W.W2, h])]
const P = params(), m = new Float64Array(P.length), v = new Float64Array(P.length)
const L2 = 1e-4, EPOCHS = +(process.env.EPOCHS || 80), BS = 64
let step = 0
for (let ep = 0; ep < EPOCHS; ep++) {
  const lr = 0.01 * (ep < EPOCHS * 0.7 ? 1 : 0.2)
  const order = tr.map((_, i) => i).sort(() => rnd() - 0.5)
  let loss = 0, wsum = 0
  for (let b = 0; b < order.length; b += BS) {
    const gW1 = W.W1.map(r => r.map(() => 0)), gb1 = Array(H).fill(0), gW2 = Array(H).fill(0)
    for (const k of order.slice(b, b + BS)) { const e = tr[k], w = 1 / perF[e.fid]
      const hs = [], sc = []
      for (const x of e.X) { const hh = W.b1.map((bb, h) => { let z = bb; for (let i = 0; i < nf; i++) z += W.W1[h][i] * x[i]; return Math.tanh(z) })
        hs.push(hh); sc.push(hh.reduce((a, t, h) => a + t * W.W2[h], 0)) }
      const mx = Math.max(...sc), ez = sc.map(z => Math.exp(z - mx)), Z = ez.reduce((a, c) => a + c, 0)
      loss -= w * Math.log(ez[e.y] / Z + 1e-12); wsum += w
      for (let c = 0; c < e.X.length; c++) { const g = w * (ez[c] / Z - (c === e.y ? 1 : 0)); if (Math.abs(g) < 1e-6) continue
        const hh = hs[c], x = e.X[c]
        for (let h = 0; h < H; h++) { gW2[h] += g * hh[h]; const gz = g * W.W2[h] * (1 - hh[h] * hh[h]); gb1[h] += gz; const row = gW1[h]; for (let i = 0; i < nf; i++) row[i] += gz * x[i] } } }
    const G = [...gW1.flat(), ...gb1, ...gW2]; step++
    for (let j = 0; j < P.length; j++) { const [arr, i] = P[j]; const g = G[j] / BS + L2 * arr[i]
      m[j] = 0.9 * m[j] + 0.1 * g; v[j] = 0.999 * v[j] + 0.001 * g * g
      arr[i] -= lr * (m[j] / (1 - 0.9 ** step)) / (Math.sqrt(v[j] / (1 - 0.999 ** step)) + 1e-8) } }
  if (ep % 10 === 0 || ep === EPOCHS - 1) console.error('epoch', ep, 'loss', (loss / wsum).toFixed(4))
}
const r4 = x => Math.round(x * 1e4) / 1e4
fs.writeFileSync(OUT, JSON.stringify({ W1: W.W1.map(r => r.map(r4)), b1: W.b1.map(r4), W2: W.W2.map(r4), b2: 0 }))
console.error('train examples', tr.length, 'flights', Object.keys(perF).length, 'features', nf, 'hidden', H)
