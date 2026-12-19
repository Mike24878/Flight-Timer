"""Airport-aware destination network (JAX). Shared by train.py and export_onnx.py.

logit_c = g(pair_c, h) + bias_c + <U e_airline, A_c>
  h      = MLP(plane inputs + airline embedding + aircraft-type embedding)   (one per row)
  pair_c = geometry of the plane relative to airport c (distance, angle off track now and 5-min average,
           height above the airport, glide ratio, big-airport flag), computed inside the network from
           lat/lon/track/altitude and airport constants, so it runs unchanged in the browser.
  g      = small MLP shared by every airport: what it learns at CDG also works at a small field.
"""
import numpy as np, jax, jax.numpy as jnp

NM_PER_RAD = 3437.75
K = 10  # pair features

def pair_features(xp, Z, ap, cols, alt_mean, alt_std):
    """Z: [B,F] scaled inputs. ap: [C,4] (lat, lon, elev_ft, big). Returns [B,C,K]. xp = numpy or jax.numpy."""
    rad = np.pi / 180
    lat, lon = Z[:, cols['lat']] * rad, Z[:, cols['lon']] * rad
    alt = Z[:, cols['alt_ft']] * alt_std + alt_mean
    sn, cn = Z[:, cols['sin_track_now']], Z[:, cols['cos_track_now']]
    miss = Z[:, cols['track_avg5_missing']]
    sa = xp.where(miss > 0.5, sn, Z[:, cols['sin_track_avg5']])
    ca = xp.where(miss > 0.5, cn, Z[:, cols['cos_track_avg5']])
    la, lo = ap[:, 0] * rad, ap[:, 1] * rad
    el, big = ap[:, 2], ap[:, 3]
    cl, sl = xp.cos(lat)[:, None], xp.sin(lat)[:, None]
    cla, sla = xp.cos(la)[None, :], xp.sin(la)[None, :]
    dlo = lo[None, :] - lon[:, None]
    # chord distance on the unit sphere -> nm
    px, py, pz = cl * xp.cos(lon)[:, None], cl * xp.sin(lon)[:, None], sl
    ax, ay, az = cla * xp.cos(lo)[None, :], cla * xp.sin(lo)[None, :], sla
    d = xp.sqrt((px - ax) ** 2 + (py - ay) ** 2 + (pz - az) ** 2) * NM_PER_RAD
    e = cla * xp.sin(dlo)
    n = cl * sla - sl * cla * xp.cos(dlo)
    r = xp.sqrt(e * e + n * n + 1e-6)
    cos_now = (e * sn[:, None] + n * cn[:, None]) / r
    sin_now = (e * cn[:, None] - n * sn[:, None]) / r
    cos_avg = (e * sa[:, None] + n * ca[:, None]) / r
    sin_avg = (e * ca[:, None] - n * sa[:, None]) / r
    h = alt[:, None] - el[None, :]
    glide = xp.log1p(xp.clip(h / (318.0 * (d + 2.0)), 0.0, 50.0))  # 1 = on a 3-degree path
    bigb = xp.broadcast_to(big[None, :], d.shape)
    return xp.stack([d / 500.0, xp.log1p(d / 10.0), cos_now, sin_now, cos_avg, sin_avg, h / 10000.0, glide, bigb, xp.log1p(xp.maximum(h, 0.0) / 1000.0)], -1)

TRAJ_F = 7      # per-step features of the trajectory encoder: de, dn, alt, gs, sin_trk, cos_trk, mask
TRAJ_N = 16     # steps, 2 min apart, step 0 = now

def init(key, F_num, n_air, n_type, C, H=64, G=64, G2=32, EA=16, ET=8, n_orig=0, EO=8,
         width=128, blocks=0, traj=False, Ct=32, Ht=32, prior=False, tn=TRAJ_N):
    """Default arguments give exactly the shipped architecture. Optional parts add extra keys to the param dict:
    eo/Uo/Ao (origin), rb* + wider w1 (width, blocks), tc1.. (trajectory encoder), wprior (callsign prior weight)."""
    ks = jax.random.split(key, 12)
    gl = lambda k, i, o: jax.random.normal(k, (i, o)) * np.sqrt(2.0 / i)
    fk = lambda i: jax.random.fold_in(key, 100 + i)
    extra_in = (EO if n_orig else 0) + (Ht if traj else 0)
    p = {
        'ea': jax.random.normal(ks[0], (n_air, EA)) * 0.1, 'et': jax.random.normal(ks[1], (n_type, ET)) * 0.1,
        'w1': gl(ks[2], F_num + EA + ET + extra_in, width), 'b1': jnp.zeros(width),
        'w2': gl(ks[3], width, H), 'b2': jnp.zeros(H),
        'wp': gl(ks[4], K, G), 'wh': gl(ks[5], H, G), 'bg': jnp.zeros(G),
        'wg2': gl(ks[6], G, G2), 'bg2': jnp.zeros(G2), 'wg3': gl(ks[7], G2, 1) * 0.1,
        'bias': jnp.zeros(C), 'U': jax.random.normal(ks[8], (EA, EA)) * 0.1, 'A': jax.random.normal(ks[9], (C, EA)) * 0.01,
    }
    if n_orig:  # origin embedding + origin-destination affinity
        p['eo'] = jax.random.normal(fk(0), (n_orig, EO)) * 0.1
        p['Uo'] = jax.random.normal(fk(1), (EO, EO)) * 0.1; p['Ao'] = jax.random.normal(fk(2), (C, EO)) * 0.01
    for b in range(blocks):  # residual blocks at the given width: x + relu(x A + a) B + b  (B starts small)
        p[f'rb{b}a'] = gl(fk(10 + 2 * b), width, width); p[f'rb{b}ab'] = jnp.zeros(width)
        p[f'rb{b}b'] = gl(fk(11 + 2 * b), width, width) * 0.1; p[f'rb{b}bb'] = jnp.zeros(width)
    if traj:  # two k=3 convolutions (same padding) over tn steps, then a dense layer over the flattened steps
        p['tc1'] = gl(fk(50), 3 * TRAJ_F, Ct); p['tb1'] = jnp.zeros(Ct)
        p['tc2'] = gl(fk(51), 3 * Ct, Ct); p['tb2'] = jnp.zeros(Ct)
        p['tw'] = gl(fk(52), tn * Ct, Ht); p['tbw'] = jnp.zeros(Ht)
    if prior: p['wprior'] = jnp.ones(())
    return p

def conv3(x, W, b):
    """k=3 same-padded conv over axis 1 as shifted matmul: x [B,N,F], W [3F,O]. (ONNX: Pad + Slice + Concat + MatMul)"""
    N = x.shape[1]
    xp = jnp.pad(x, ((0, 0), (1, 1), (0, 0)))
    return jnp.concatenate([xp[:, 0:N], xp[:, 1:N + 1], xp[:, 2:N + 2]], -1) @ W + b

def traj_encode(p, Z, start):
    Ct = p['tc1'].shape[1]; N = p['tw'].shape[0] // Ct
    x = Z[:, start:start + N * TRAJ_F].reshape(Z.shape[0], N, TRAJ_F)
    x = jax.nn.relu(conv3(x, p['tc1'], p['tb1']))
    x = jax.nn.relu(conv3(x, p['tc2'], p['tb2']))
    return jax.nn.relu(x.reshape(Z.shape[0], N * Ct) @ p['tw'] + p['tbw'])

def forward(p, Z, ap, cols, num_idx, alt_mean, alt_std):
    ia = Z[:, cols['airline_idx']].astype(jnp.int32); it = Z[:, cols['aircraft_type_idx']].astype(jnp.int32)
    xa, xt = p['ea'][ia], p['et'][it]
    parts = [Z[:, num_idx], xa, xt]
    if 'eo' in p:
        xo = p['eo'][Z[:, cols['origin_idx']].astype(jnp.int32)]; parts.append(xo)
    if 'tc1' in p: parts.append(traj_encode(p, Z, cols['tr0_de']))
    hin = jnp.concatenate(parts, 1)
    h = jax.nn.relu(hin @ p['w1'] + p['b1'])
    b = 0
    while f'rb{b}a' in p:
        h = h + jax.nn.relu(h @ p[f'rb{b}a'] + p[f'rb{b}ab']) @ p[f'rb{b}b'] + p[f'rb{b}bb']; b += 1
    h = jax.nn.relu(h @ p['w2'] + p['b2'])
    pf = pair_features(jnp, Z, ap, cols, alt_mean, alt_std)           # [B,C,K]
    a = jax.nn.relu(pf @ p['wp'] + (h @ p['wh'])[:, None, :] + p['bg'])  # [B,C,G]
    a = jax.nn.relu(a @ p['wg2'] + p['bg2'])
    s = (a @ p['wg3'])[..., 0]                                         # [B,C]
    aff = (xa @ p['U']) @ p['A'].T                                     # [B,C]
    out = s + p['bias'][None, :] + aff
    if 'eo' in p: out = out + (xo @ p['Uo']) @ p['Ao'].T
    return out   # callsign prior ('wprior', big model only) is added by the caller: out + wprior * log_prior
