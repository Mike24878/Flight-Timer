/* Flight Timer — "Focus Pass" boarding-pass share image.
 * window.PASS = { render(d) -> Promise<canvas>, download(d) -> Promise<'downloaded'>,
 *                 share(d) -> Promise<'shared'|'downloaded'|'cancelled'> }
 * d: {from, fromCity, to, toCity, flight, airline, start, end, minutes, distanceNm, status, plan?}; plan = the
 * boarding plan's if-then line, printed in place of the passenger name.
 * No dependencies. Canvas 1080x1350 (4:5 portrait).
 */
(function () {
  'use strict';

  var W = 1080, H = 1350;
  var C = {
    // matches the app: system blue header, white card, iOS greys
    bg: '#0B0B0F', yellow: '#0A84FF', blueDeep: '#0B3BB0', ink: '#1C1C1E', paper: '#FFFFFF',
    label: '#8E8E93', rule: '#E5E5EA', muted: '#8E8E93', white: '#F2F2F7',
    // stamp inks: deepened versions of the palette green/amber so they read on paper
    green: '#1E9E5E', amber: '#D98A00', slate: '#636366'
  };
  var COND = '-apple-system, "SF Pro Display", BlinkMacSystemFont, Inter, system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
  var SANS = '-apple-system, "SF Pro Text", BlinkMacSystemFont, Inter, system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
  var PLANE = 'M0,-14C1.6,-14 2.2,-12 2.2,-9L2.2,-3L13,3L13,6L2.2,3.2L1.8,9L5.5,12L5.5,14L0,12.6L-5.5,14L-5.5,12L-1.8,9L-2.2,3.2L-13,6L-13,3L-2.2,-3L-2.2,-9C-2.2,-12 -1.6,-14 0,-14Z';

  // ---------- helpers ----------
  function font(weight, size, fam) { return weight + ' ' + size + 'px ' + fam; }

  function loadFonts() {
    if (!document.fonts || !document.fonts.load) return Promise.resolve();
    var specs = ['700 64px "Barlow Condensed"', '600 64px "Barlow Condensed"',
      '500 32px Barlow', '600 32px Barlow', '700 32px Barlow'];
    var all = Promise.all(specs.map(function (s) {
      return document.fonts.load(s).catch(function () {});
    }));
    // never block the render for long on a slow/absent font
    return Promise.race([all, new Promise(function (r) { setTimeout(r, 2500); })])
      .catch(function () {});
  }

  // width of text with manual letter spacing (portable; ctx.letterSpacing isn't everywhere)
  function spacedWidth(ctx, text, sp) {
    var w = 0;
    for (var i = 0; i < text.length; i++) w += ctx.measureText(text[i]).width;
    return w + sp * Math.max(0, text.length - 1);
  }
  function spacedText(ctx, text, x, y, sp, align) {
    var w = spacedWidth(ctx, text, sp);
    var cx = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
    var prev = ctx.textAlign;
    ctx.textAlign = 'left';
    for (var i = 0; i < text.length; i++) {
      ctx.fillText(text[i], cx, y);
      cx += ctx.measureText(text[i]).width + sp;
    }
    ctx.textAlign = prev;
    return w;
  }
  // largest size <= size so that text fits maxW
  function fitSize(ctx, text, weight, size, fam, maxW, minSize, sp) {
    var s = size;
    for (; s > (minSize || 10); s -= 2) {
      ctx.font = font(weight, s, fam);
      if ((sp ? spacedWidth(ctx, text, sp * s / size) : ctx.measureText(text).width) <= maxW) return s;
    }
    ctx.font = font(weight, s, fam);
    return s;
  }
  function ellipsize(ctx, text, maxW) {
    if (ctx.measureText(text).width <= maxW) return text;
    while (text.length > 1 && ctx.measureText(text + '…').width > maxW) text = text.slice(0, -1);
    return text.replace(/\s+$/, '') + '…';
  }
  function rrect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  // rounded ticket with semicircle notches on both edges at height ny
  function ticketPath(ctx, x, y, w, h, r, ny, nr) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.lineTo(x + w, ny - nr);
    ctx.arc(x + w, ny, nr, -Math.PI / 2, Math.PI / 2, true);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.lineTo(x, ny + nr);
    ctx.arc(x, ny, nr, Math.PI / 2, -Math.PI / 2, true);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function plane(ctx, x, y, scale, rot, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot || 0);
    ctx.scale(scale, scale);
    ctx.fillStyle = color;
    if (typeof Path2D !== 'undefined') ctx.fill(new Path2D(PLANE));
    ctx.restore();
  }
  function hash(str) { // FNV-1a
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function rng(seed) { // mulberry32
    return function () {
      seed = (seed + 0x6D2B79F5) | 0;
      var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function fmtTime(ms) {
    try { return new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); }
    catch (e) { return '—'; }
  }
  function fmtDate(ms) {
    try { return new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }); }
    catch (e) { return '—'; }
  }
  // the grid cell is narrow: drop the year when it is this year
  function fmtDateShort(ms) {
    try {
      var o = { month: 'short', day: 'numeric' };
      if (new Date(ms).getFullYear() !== new Date().getFullYear()) o.year = '2-digit';
      return new Date(ms).toLocaleDateString([], o);
    } catch (e) { return '—'; }
  }
  function fmtFocus(min) {
    min = Math.max(0, Math.round(Number(min) || 0));
    if (min < 60) return min + ' min';
    var h = Math.floor(min / 60), m = min % 60;
    return m ? h + ' h ' + m + ' min' : h + ' h';
  }
  function fmtMiles(nm) {
    var mi = Math.round((Number(nm) || 0) * 1.15078);
    try { return mi.toLocaleString('en-US') + ' mi'; } catch (e) { return mi + ' mi'; }
  }
  function norm(d) {
    d = d || {};
    var now = Date.now();
    var minutes = d.minutes != null ? d.minutes
      : (d.start && d.end ? Math.round((d.end - d.start) / 60000) : 0);
    return {
      from: String(d.from || '---').toUpperCase().slice(0, 4),
      to: String(d.to || '---').toUpperCase().slice(0, 4),
      fromCity: String(d.fromCity || ''),
      toCity: String(d.toCity || ''),
      flight: String(d.flight || '—').toUpperCase(),
      airline: String(d.airline || ''),
      start: d.start || now, end: d.end || now,
      minutes: minutes,
      distanceNm: d.distanceNm || 0,
      diverted: /divert/i.test(String(d.status || '')),
      early: /ended early/i.test(String(d.status || '')),
      name: d.name ? String(d.name) : '',
      plan: d.plan ? String(d.plan).replace(/\s+/g, ' ').trim().slice(0, 80) : ''
    };
  }

  // ---------- layout constants (8px grid) ----------
  var TX = 88, TY = 96, TW = 904, TH = 1104;        // ticket
  var PAD = 56;                                     // inner padding
  var L = TX + PAD, R = TX + TW - PAD;              // 144 .. 936
  var HEAD_H = 120;                                 // yellow band
  var PERF_Y = 936;                                 // perforation line
  var NOTCH = 32;

  function draw(ctx, d) {
    // background
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, W, H);
    var g = ctx.createRadialGradient(W / 2, 560, 80, W / 2, 560, 900);
    g.addColorStop(0, 'rgba(10,132,255,0.16)');
    g.addColorStop(1, 'rgba(10,132,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // ticket body with shadow
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = 48;
    ctx.shadowOffsetY = 16;
    ticketPath(ctx, TX, TY, TW, TH, 28, PERF_Y, NOTCH);
    ctx.fillStyle = C.paper;
    ctx.fill();
    ctx.restore();

    ctx.save();
    ticketPath(ctx, TX, TY, TW, TH, 28, PERF_Y, NOTCH);
    ctx.clip();

    // ---- header band ----
    var hg = ctx.createLinearGradient(TX, TY, TX + TW, TY + HEAD_H);
    hg.addColorStop(0, C.blueDeep);
    hg.addColorStop(1, C.yellow);
    ctx.fillStyle = hg;
    ctx.fillRect(TX, TY, TW, HEAD_H);
    ctx.textBaseline = 'alphabetic';
    var hMid = TY + HEAD_H / 2;
    // app mark: white rounded square with the blue plane
    ctx.fillStyle = '#FFFFFF';
    rrect(ctx, L, hMid - 28, 56, 56, 14);
    ctx.fill();
    plane(ctx, L + 28, hMid, 1.45, Math.PI / 4, C.yellow);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = font(700, 44, COND);
    spacedText(ctx, 'Flight Timer', L + 80, hMid + 15, 0, 'left');
    ctx.globalAlpha = 0.8;
    ctx.font = font(600, 17, COND);
    spacedText(ctx, 'BOARDING PASS', R, hMid - 10, 2.5, 'right');
    ctx.globalAlpha = 1;
    ctx.font = font(700, 32, COND);
    spacedText(ctx, 'Focus Pass', R, hMid + 24, 0, 'right');

    // ---- route ----
    var yLbl = TY + HEAD_H + 72;       // 288
    var yCode = yLbl + 168;            // 456 baseline
    var yCity = yCode + 56;            // 512
    ctx.fillStyle = C.label;
    ctx.font = font(600, 20, COND);
    spacedText(ctx, 'FROM', L, yLbl, 4, 'left');
    spacedText(ctx, 'TO', R, yLbl, 4, 'right');

    ctx.fillStyle = C.ink;
    var codeMax = 330;
    var fs = Math.min(
      fitSize(ctx, d.from, 700, 176, COND, codeMax, 96),
      fitSize(ctx, d.to, 700, 176, COND, codeMax, 96));
    ctx.font = font(700, fs, COND);
    ctx.textAlign = 'left';
    var wFrom = ctx.measureText(d.from).width;
    ctx.fillText(d.from, L - 4, yCode);
    ctx.textAlign = 'right';
    var wTo = ctx.measureText(d.to).width;
    ctx.fillText(d.to, R + 2, yCode);
    ctx.textAlign = 'left';

    // flight path between codes: dotted line + plane
    var midY = yCode - fs * 0.36;
    var a = L + wFrom + 32, b = R - wTo - 32, cx = (a + b) / 2;
    if (b - a > 80) {
      ctx.fillStyle = C.ink;
      for (var x = a; x <= b + 0.5; x += 14) {
        if (Math.abs(x - cx) < 36) continue;
        ctx.beginPath(); ctx.arc(x, midY, 2.5, 0, Math.PI * 2); ctx.fill();
      }
    }
    plane(ctx, cx, midY, 2.0, Math.PI / 2, C.ink);

    // city names (shrink to fit half width)
    var cityMax = (R - L) / 2 - 24;
    ctx.fillStyle = C.ink;
    var cs = Math.min(
      d.fromCity ? fitSize(ctx, d.fromCity, 500, 34, SANS, cityMax, 22) : 34,
      d.toCity ? fitSize(ctx, d.toCity, 500, 34, SANS, cityMax, 22) : 34);
    ctx.font = font(500, cs, SANS);
    ctx.textAlign = 'left';
    ctx.fillText(ellipsize(ctx, d.fromCity, cityMax), L, yCity);
    ctx.textAlign = 'right';
    ctx.fillText(ellipsize(ctx, d.toCity, cityMax), R, yCity);
    ctx.textAlign = 'left';

    // rule
    var yRule = yCity + 40;            // 552
    ctx.fillStyle = C.rule;
    ctx.fillRect(L, yRule, R - L, 2);

    // ---- field grid: 4 cols x 2 rows, + passenger row ----
    var colW = (R - L) / 4;            // 198
    var fields = [
      ['FLIGHT', d.flight], ['DATE', fmtDateShort(d.start)],
      ['BOARDED', fmtTime(d.start)], [d.early ? 'ENDED' : 'ARRIVED', fmtTime(d.end)],
      ['FOCUS', fmtFocus(d.minutes)], ['DISTANCE', fmtMiles(d.distanceNm)],
      ['CLASS', 'Deep Work'], ['SEAT', '1A']
    ];
    var row0 = yRule + 56;             // label baseline 608
    var rowH = 112;
    // one shared value size for the whole grid so rows line up typographically
    var vs = 44;
    fields.forEach(function (f) { vs = Math.min(vs, fitSize(ctx, f[1], 700, 44, COND, colW - 24, 28)); });
    fields.forEach(function (f, i) {
      var col = i % 4, row = Math.floor(i / 4);
      var x = L + col * colW, y = row0 + row * rowH;
      field(ctx, f[0], f[1], x, y, colW - 24, vs);
    });

    // passenger / airline row
    var y3 = row0 + 2 * rowH;          // 832
    var pName = d.name || 'Focus Flyer', pAir = d.airline || '—';
    var ps = Math.min(vs + 8,
      fitSize(ctx, pName, 700, 44, COND, colW * 2 - 24, 30),
      fitSize(ctx, pAir, 700, 44, COND, colW * 2 - 24, 30));
    if (d.plan) {
      // boarding plan (if-then line) in place of the passenger name; the airline keeps the last column
      var pw = colW * 3 - 24, as = Math.min(vs + 8, fitSize(ctx, pAir, 700, 44, COND, colW - 24, 24));
      ctx.textAlign = 'left'; ctx.fillStyle = C.label; ctx.font = font(600, 18, COND);
      spacedText(ctx, 'FLIGHT PLAN · IF I REACH FOR MY PHONE', L, y3, 3, 'left');
      ctx.fillStyle = C.ink; ctx.font = font(600, fitSize(ctx, d.plan, 600, 34, SANS, pw, 24), SANS);
      ctx.fillText(ellipsize(ctx, d.plan, pw), L, y3 + 46);
      field(ctx, 'OPERATED BY', pAir, L + colW * 3, y3, colW - 24, as);
    } else {
      field(ctx, 'PASSENGER', pName, L, y3, colW * 2 - 24, ps);
      field(ctx, 'OPERATED BY', pAir, L + colW * 2, y3, colW * 2 - 24, ps);
    }

    // ---- perforation ----
    ctx.fillStyle = C.rule;
    for (var px = TX + NOTCH + 16; px < TX + TW - NOTCH - 16; px += 20) {
      ctx.fillRect(px, PERF_Y - 1.5, 10, 3);
    }

    // ---- stub ----
    var sTop = PERF_Y + 48;            // 984
    var bcW = 432, bcH = 120;
    barcode(ctx, L, sTop + 24, bcW, bcH, d.flight + '|' + d.start);
    ctx.fillStyle = C.label;
    ctx.font = font(600, 18, COND);
    ctx.textBaseline = 'alphabetic';
    var code = ('FT ' + d.flight + ' ' + d.from + d.to + ' ' +
      (hash(d.flight + '|' + d.start) % 1000000 + '').padStart(6, '0'));
    spacedText(ctx, code, L, sTop + 6, 3, 'left');
    ctx.font = font(600, 18, COND);
    spacedText(ctx, 'GATE · ANY DESK', L, sTop + bcH + 64, 3, 'left');
    spacedText(ctx, 'ZONE · FOCUS', L + bcW, sTop + bcH + 64, 3, 'right');

    stamp(ctx, R - 150, sTop + 88, d);

    ctx.restore();

    // ---- footer ----
    ctx.fillStyle = C.muted;
    ctx.textBaseline = 'alphabetic';
    var foot = 'Studied for ' + Math.round(d.minutes) + ' min while ' + d.flight +
      ' flew ' + d.from + '→' + d.to;
    fitSize(ctx, foot, 500, 32, SANS, TW, 20);
    ctx.textAlign = 'center';
    ctx.fillText(foot, W / 2, TY + TH + 80);
    ctx.textAlign = 'left';
  }

  function field(ctx, label, value, x, y, maxW, size) {
    ctx.textAlign = 'left';
    ctx.fillStyle = C.label;
    ctx.font = font(600, 18, COND);
    spacedText(ctx, label, x, y, 3, 'left');
    ctx.fillStyle = C.ink;
    ctx.font = font(700, size, COND);
    ctx.fillText(ellipsize(ctx, value, maxW), x, y + 48);
  }

  function barcode(ctx, x, y, w, h, seed) {
    var rand = rng(hash(seed));
    ctx.fillStyle = C.ink;
    // guard bars
    var cx = x;
    function bar(bw) { ctx.fillRect(Math.round(cx), y, bw, h); cx += bw; }
    bar(4); cx += 4; bar(4); cx += 6;
    var end = x + w - 18;
    while (cx < end) {
      var bw = 2 + Math.floor(rand() * 4) * 2;   // 2..8
      var gap = 2 + Math.floor(rand() * 3) * 2;  // 2..6
      if (cx + bw > end) break;
      bar(bw); cx += gap;
    }
    cx = x + w - 12; bar(4); cx += 4; bar(4);
  }

  function stamp(ctx, cx, cy, d) {
    var col = d.early ? C.slate : d.diverted ? C.amber : C.green;
    var word = d.early ? 'ENDED EARLY' : d.diverted ? 'DIVERTED' : 'LANDED';
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.17);
    ctx.globalAlpha = 0.92;
    ctx.strokeStyle = col;
    ctx.fillStyle = col;
    var w = 272, h = 160;
    ctx.lineWidth = 6;
    rrect(ctx, -w / 2, -h / 2, w, h, 16); ctx.stroke();
    ctx.lineWidth = 2;
    rrect(ctx, -w / 2 + 10, -h / 2 + 10, w - 20, h - 20, 10); ctx.stroke();
    ctx.textBaseline = 'alphabetic';
    ctx.font = font(600, 18, COND);
    spacedText(ctx, 'FOCUS SESSION', 0, -38, 4, 'center');
    var s = fitSize(ctx, word, 700, 64, COND, w - 56, 32, 4);
    spacedText(ctx, word, 0, 24, 4 * s / 64, 'center');
    ctx.font = font(600, 18, COND);
    spacedText(ctx, (fmtDate(d.end) + ' · ' + fmtTime(d.end)).toUpperCase(), 0, 54, 2, 'center');
    // ink speckle so it reads as a rubber stamp
    var rand = rng(hash(word + d.start));
    ctx.globalCompositeOperation = 'destination-out';
    ctx.globalAlpha = 1;
    for (var i = 0; i < 220; i++) {
      var px = (rand() - 0.5) * w, py = (rand() - 0.5) * h, r = rand() * 1.8 + 0.4;
      ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  // ---------- public API ----------
  function render(d) {
    var data = norm(d);
    return loadFonts().then(function () {
      var cv = document.createElement('canvas');
      cv.width = W; cv.height = H;
      var ctx = cv.getContext('2d');
      draw(ctx, data);
      // destination-out speckles punched through the paper too; repaint paper underneath
      var under = document.createElement('canvas');
      under.width = W; under.height = H;
      var u = under.getContext('2d');
      ticketPath(u, TX, TY, TW, TH, 28, PERF_Y, NOTCH);
      u.fillStyle = C.paper; u.fill();
      u.drawImage(cv, 0, 0);
      return under;
    });
  }

  function toBlob(cv) {
    return new Promise(function (res, rej) {
      if (cv.toBlob) cv.toBlob(function (b) { b ? res(b) : rej(new Error('toBlob failed')); }, 'image/png');
      else {
        try {
          var bin = atob(cv.toDataURL('image/png').split(',')[1]);
          var arr = new Uint8Array(bin.length);
          for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
          res(new Blob([arr], { type: 'image/png' }));
        } catch (e) { rej(e); }
      }
    });
  }
  function fileName(d) {
    var n = norm(d);
    return 'focus-pass-' + n.from + '-' + n.to + '.png';
  }
  function saveBlob(blob, name) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = name; a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 4000);
  }
  function shareText(d) {
    var n = norm(d);
    return 'Studied for ' + Math.round(n.minutes) + ' min while ' + n.flight +
      ' flew ' + n.from + '→' + n.to + ' ✈ #FlightTimer';
  }

  function download(d) {
    return render(d).then(toBlob).then(function (blob) {
      saveBlob(blob, fileName(d));
      return 'downloaded';
    });
  }

  function share(d) {
    var name = fileName(d);
    return render(d).then(toBlob).then(function (blob) {
      var file = null;
      try { file = new File([blob], name, { type: 'image/png' }); } catch (e) {}
      if (file && navigator.canShare && navigator.share && navigator.canShare({ files: [file] })) {
        return navigator.share({ files: [file], title: 'Focus Pass', text: shareText(d) })
          .then(function () { return 'shared'; }, function (err) {
            if (err && err.name === 'AbortError') return 'cancelled';
            saveBlob(blob, name);
            return 'downloaded';
          });
      }
      saveBlob(blob, name);
      return 'downloaded';
    });
  }

  window.PASS = { render: render, download: download, share: share };
})();
