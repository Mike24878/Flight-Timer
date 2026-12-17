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

def init(key, F_num, n_air, n_type, C, H=64, G=64, G2=32, EA=16, ET=8):
    ks = jax.random.split(key, 12)
    gl = lambda k, i, o: jax.random.normal(k, (i, o)) * np.sqrt(2.0 / i)
    return {
        'ea': jax.random.normal(ks[0], (n_air, EA)) * 0.1, 'et': jax.random.normal(ks[1], (n_type, ET)) * 0.1,
        'w1': gl(ks[2], F_num + EA + ET, 128), 'b1': jnp.zeros(128),
        'w2': gl(ks[3], 128, H), 'b2': jnp.zeros(H),
        'wp': gl(ks[4], K, G), 'wh': gl(ks[5], H, G), 'bg': jnp.zeros(G),
        'wg2': gl(ks[6], G, G2), 'bg2': jnp.zeros(G2), 'wg3': gl(ks[7], G2, 1) * 0.1,
        'bias': jnp.zeros(C), 'U': jax.random.normal(ks[8], (EA, EA)) * 0.1, 'A': jax.random.normal(ks[9], (C, EA)) * 0.01,
    }

def forward(p, Z, ap, cols, num_idx, alt_mean, alt_std):
    ia = Z[:, cols['airline_idx']].astype(jnp.int32); it = Z[:, cols['aircraft_type_idx']].astype(jnp.int32)
    xa, xt = p['ea'][ia], p['et'][it]
    hin = jnp.concatenate([Z[:, num_idx], xa, xt], 1)
    h = jax.nn.relu(hin @ p['w1'] + p['b1'])
    h = jax.nn.relu(h @ p['w2'] + p['b2'])
    pf = pair_features(jnp, Z, ap, cols, alt_mean, alt_std)           # [B,C,K]
    a = jax.nn.relu(pf @ p['wp'] + (h @ p['wh'])[:, None, :] + p['bg'])  # [B,C,G]
    a = jax.nn.relu(a @ p['wg2'] + p['bg2'])
    s = (a @ p['wg3'])[..., 0]                                         # [B,C]
    aff = (xa @ p['U']) @ p['A'].T                                     # [B,C]
    return s + p['bias'][None, :] + aff
