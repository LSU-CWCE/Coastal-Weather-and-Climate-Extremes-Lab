/* ==========================================================================
   Research-page figures, drawn as pixel instruments.
   Each figure is a small bitmap scaled up without smoothing, so one pixel is
   one cell, with its lettering in HTML on top and a control below it. They
   are conceptual illustrations, not data. Fig. 2 is a map and is drawn by
   pixelsky.js.
   <div data-fig="tail|section|ensemble"></div>
   ========================================================================== */
(function () {
  'use strict';

  var C = {
    card: [255, 255, 255], page: [246, 247, 245], ink: [19, 21, 29], ink3: [111, 116, 128], rule: [214, 218, 225],
    s1: [222, 233, 242], s2: [170, 202, 228], s3: [94, 154, 208], s4: [47, 99, 165],
    purple: [70, 29, 124], lilac: [124, 92, 176], gold: [241, 195, 58], gold2: [250, 223, 146],
    strat: [238, 235, 244], faint: [150, 156, 168]
  };

  var reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  function storedPause() {
    try { return localStorage.getItem('lab-flow-paused') === '1'; } catch (e) { return false; }
  }
  var still = reduceMotion || storedPause();

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function ease(v) { v = clamp(v, 0, 1); return 1 - Math.pow(1 - v, 3); }
  function smoothstep(a, b, v) { var t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function mulberry32(seed) {
    return function () {
      seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
      var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function gauss(rnd) {
    var u = 1 - rnd(), v = rnd();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  /* ---------- A pixel canvas with HTML lettering ---------- */

  function Pix(frame) {
    this.frame = frame;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'fig-canvas';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.ctx = this.canvas.getContext('2d');
    this.layer = document.createElement('div');
    this.layer.className = 'fig-labels';
    this.layer.setAttribute('aria-hidden', 'true');
    frame.appendChild(this.canvas);
    frame.appendChild(this.layer);
    this.lab = {};
    this.size = '';
  }
  // Four screen pixels to a cell on a wide figure, three on a phone.
  Pix.prototype.fit = function () {
    var w = this.frame.clientWidth;
    if (!w) return false;
    var P = w >= 440 ? 4 : 3, cols = Math.floor(w / P), rows = Math.round(cols * 0.75), key = cols + 'x' + rows + 'x' + P;
    if (key === this.size) return false;
    this.size = key;
    this.P = P; this.cols = cols; this.rows = rows;
    this.canvas.width = cols;
    this.canvas.height = rows;
    this.canvas.style.width = cols * P + 'px';
    this.canvas.style.height = rows * P + 'px';
    this.img = this.ctx.createImageData(cols, rows);
    this.data = this.img.data;
    return true;
  };
  Pix.prototype.fill = function (c) {
    var d = this.data;
    for (var o = 0; o < d.length; o += 4) { d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255; }
  };
  Pix.prototype.set = function (x, y, c) {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.cols || y >= this.rows) return;
    var o = (y * this.cols + x) * 4, d = this.data;
    d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255;
  };
  Pix.prototype.get = function (x, y) {
    var o = (Math.round(y) * this.cols + Math.round(x)) * 4, d = this.data;
    return [d[o], d[o + 1], d[o + 2]];
  };
  Pix.prototype.rect = function (x, y, w, h, c) {
    for (var j = 0; j < h; j++) for (var i = 0; i < w; i++) this.set(x + i, y + j, c);
  };
  // A straight pixel line; with gap, only every gap-th pixel (a dotted line).
  Pix.prototype.line = function (x0, y0, x1, y1, c, gap) {
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
    var dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1, err = dx + dy, k = 0;
    for (;;) {
      if (!gap || k % gap === 0) this.set(x0, y0, c);
      k++;
      if (x0 === x1 && y0 === y1) break;
      var e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  };
  Pix.prototype.flush = function () { this.ctx.putImageData(this.img, 0, 0); };
  // A label, made once; put() pins it to a cell.
  Pix.prototype.label = function (key, cls, html) {
    var el = this.lab[key];
    if (!el) {
      el = document.createElement('span');
      el.className = 'fl ' + cls;
      el.innerHTML = html;
      this.layer.appendChild(el);
      this.lab[key] = el;
    }
    return el;
  };
  Pix.prototype.put = function (key, x, y, show) {
    var el = this.lab[key];
    if (!el) return;
    el.style.transform = 'translate(' + Math.round(x * this.P) + 'px,' + Math.round(y * this.P) + 'px)';
    el.classList.toggle('is-off', show === false);
  };
  Pix.prototype.text = function (key, html) {
    var el = this.lab[key];
    if (el && el.innerHTML !== html) el.innerHTML = html;
  };

  // The arrowheads at the ends of the axes.
  function arrowUp(p, x, y, c) { p.set(x, y, c); p.set(x - 1, y + 1, c); p.set(x + 1, y + 1, c); }
  function arrowRight(p, x, y, c) { p.set(x, y, c); p.set(x - 1, y - 1, c); p.set(x - 1, y + 1, c); }

  /* ---------- Fig. 1: the tail of the rainfall distribution ---------- */

  // Daily rainfall as a gamma distribution of shape 2. Warming stretches every intensity by about 7%
  // per °C (Clausius–Clapeyron); the tail beyond today's 99th percentile is drawn ten times taller.
  var THETA = 0.1, U99 = 6.6384, X99 = THETA * U99, CC = 0.07;
  function cdf(x, th) { var u = x / th; return 1 - (1 + u) * Math.exp(-u); }
  function exceed(x, th) { var u = x / th; return (1 + u) * Math.exp(-u); }

  function Tail(pix, fig) {
    var self = this;
    this.pix = pix;
    this.dT = 2.5;
    this.target = 2.5;
    this.drops = [];
    this.t0 = null;
    this.rnd = mulberry32(11);
    this.out = fig.querySelector('[data-fig-readout]');
    var slider = fig.querySelector('[data-warming]');
    if (slider) {
      this.dT = this.target = parseFloat(slider.value);
      slider.addEventListener('input', function () { self.target = parseFloat(slider.value); wake(self); });
    }
    pix.label('legend', 'legend lt', '<span><i class="k-dots"></i>Present climate</span><span><i class="k-bar"></i>Warmer climate</span>');
    pix.label('days', 'mute c', 'Days');
    pix.label('tag', 'tag lt', 'Tail ×10');
    pix.label('beyond', 'mute lt small', 'Beyond today’s<br>99th percentile');
    pix.label('c0', 'mute t', 'Light');
    pix.label('c1', 'mute t', 'Moderate');
    pix.label('c2', 'mute t', 'Heavy');
    pix.label('c3', 'purple t', 'Extreme');
    pix.label('x', 'mute rt', 'Daily rainfall →');
    this.readout();
  }
  Tail.prototype.layout = function () {
    var p = this.pix, cols = p.cols, rows = p.rows;
    this.bw = cols >= 120 ? 4 : 3;
    this.x0 = Math.round(cols * 0.075);
    this.x1 = cols - Math.round(cols * 0.03);
    this.yB = rows - Math.round(rows * 0.17);
    this.yT = Math.round(rows * 0.27);
    this.nb = Math.floor((this.x1 - this.x0) / this.bw);
    this.k = Math.round(X99 * this.nb);                 // today's 99th percentile falls on a bin edge
    this.binW = X99 / this.k;
    this.pP = [];
    var pmax = 0;
    for (var b = 0; b < this.nb; b++) {
      this.pP[b] = cdf((b + 1) * this.binW, THETA) - cdf(b * this.binW, THETA);
      pmax = Math.max(pmax, this.pP[b]);
    }
    this.unit = (this.yB - this.yT) * 0.94 / pmax;
    this.flash = new Float32Array(this.nb);
    this.drops = [];
  };
  Tail.prototype.height = function (b, th) {
    var pr = cdf((b + 1) * this.binW, th) - cdf(b * this.binW, th);
    return pr * this.unit * (b >= this.k ? 10 : 1);
  };
  Tail.prototype.category = function (b) {
    var xc = (b + 0.5) * this.binW;
    return b >= this.k ? 3 : xc < 0.13 ? 0 : xc < 0.31 ? 1 : 2;
  };
  Tail.prototype.readout = function () {
    if (!this.out) return;
    var th = THETA * (1 + CC * this.target), ratio = exceed(X99, th) / 0.01;
    var html = '<b>+' + this.target.toFixed(1) + ' °C</b><span>Rain rates +' + Math.round(CC * this.target * 100) +
      '% · days beyond today’s 99th percentile <em>×' + ratio.toFixed(1) + '</em></span>';
    if (this.target === 0) html = '<b>Today</b><span>Drag to warm the climate</span>';
    if (this.out.innerHTML !== html) this.out.innerHTML = html;
  };
  Tail.prototype.spawn = function (th) {
    // A day, drawn from the warmer distribution: the sum of two exponentials.
    var rnd = this.rnd, x = -th * (Math.log(1 - rnd()) + Math.log(1 - rnd()));
    var b = Math.floor(x / this.binW);
    if (b >= this.nb) return;
    // Most ordinary days are skipped, so the rare ones in the tail stand out.
    if (b < this.k && rnd() > 0.32) return;
    var cat = this.category(b);
    this.drops.push({ b: b, y: this.yT - 10 - rnd() * 6, v: 42 + rnd() * 26, c: cat === 3 ? C.gold : cat === 0 ? C.s3 : C.s4 });
  };
  Tail.prototype.tick = function (t, dt) {
    var p = this.pix;
    if (p.fit()) this.layout();
    if (this.t0 == null) this.t0 = t;
    if (still) this.dT = this.target;
    else this.dT += (this.target - this.dT) * Math.min(1, dt * 7);
    this.readout();
    var grow = still ? 1 : ease((t - this.t0) / 0.9), th = THETA * (1 + CC * this.dT);
    var x0 = this.x0, x1 = this.x1, yB = this.yB, yT = this.yT, bw = this.bw, k = this.k, nb = this.nb;
    var xd = x0 + k * bw - 1, b;

    p.fill(C.card);
    // The magnified tail: a faint field of dots behind it.
    for (var y = yT - 7; y < yB; y++) for (var x = xd + 1; x <= x1; x++) if ((x + y) % 4 === 0 && y % 2 === 0) p.set(x, y, C.strat);
    for (var g = 1; g <= 3; g++) {
      var gy = yB - Math.round(g * (yB - yT) / 3.2);
      for (x = x0; x < x1; x += 3) p.set(x, gy, C.rule);
    }

    // Bars at the warmer climate; today's tail in purple and the new extreme days in gold on top.
    var top = [], fill = [[C.s2, C.s1], [C.s3, C.s2], [C.s4, C.s3], [C.purple, C.lilac]];
    for (b = 0; b < nb; b++) {
      var hw = Math.round(this.height(b, th) * grow), hp = Math.round(this.height(b, THETA) * grow), cat = this.category(b);
      var bx = x0 + b * bw, w = bw - 1;
      top[b] = hp;
      if (cat === 3) {
        var base = Math.min(hw, hp);
        p.rect(bx, yB - base, w, base, C.purple);
        if (hw > hp) p.rect(bx, yB - hw, w, hw - hp, C.gold);
        if (hw > 0) p.rect(bx, yB - hw, w, 1, hw > hp ? C.gold2 : C.lilac);
      } else if (hw > 0) {
        p.rect(bx, yB - hw, w, hw, fill[cat][0]);
        p.rect(bx, yB - hw, w, 1, fill[cat][1]);
      }
      if (this.flash[b] > 0 && hw > 0) p.rect(bx, yB - hw, w, 1, C.card);
      this.flash[b] = Math.max(0, this.flash[b] - dt);
      this.hw = this.hw || [];
      this.hw[b] = hw;
    }
    // Today's climate, as a dotted step outline: ink over the page, white over a bar.
    for (b = 0; b < nb; b++) {
      var ty = yB - top[b] - 1, sx = x0 + b * bw - (b ? 1 : 0);
      for (x = sx; x < x0 + (b + 1) * bw - 1; x++) {
        if ((x + ty) % 2) continue;
        var inside = ty >= yB - this.hw[Math.min(nb - 1, Math.floor((x - x0) / bw))];
        p.set(x, ty, inside ? C.card : C.ink);
      }
      if (b && b !== k) {
        var py = yB - top[b - 1] - 1, cx = x0 + b * bw - 1;
        for (y = Math.min(py, ty); y <= Math.max(py, ty); y++) if ((cx + y) % 2 === 0) p.set(cx, y, C.ink);
      }
    }
    // The 99th-percentile line, and the axes.
    for (y = yT - 7; y < yB; y++) if (y % 4 < 2) p.set(xd, y, C.ink);
    p.rect(x0 - 2, yB, x1 - x0 + 3, 1, C.ink);
    p.rect(x0 - 2, yT - 9, 1, yB - yT + 9, C.ink);
    arrowUp(p, x0 - 2, yT - 10, C.ink);
    arrowRight(p, x1 + 1, yB, C.ink);

    // Days falling into their bins.
    if (!still && grow >= 1) {
      var rate = 34 * dt;
      while (rate > 0) { if (this.rnd() < rate) this.spawn(th); rate -= 1; }
    }
    for (var d = this.drops.length - 1; d >= 0; d--) {
      var dr = this.drops[d], land = yB - this.hw[dr.b] - 1, dx = x0 + dr.b * bw + Math.floor((bw - 1) / 2);
      dr.y += dr.v * dt;
      dr.v += 60 * dt;
      if (dr.y >= land) { this.flash[dr.b] = 0.16; this.drops.splice(d, 1); continue; }
      p.set(dx, dr.y, dr.c);
      p.set(dx, dr.y - 1, dr.c === C.gold ? C.gold2 : C.s2);
    }
    p.flush();

    // Lettering.
    var cx0 = function (v) { return x0 + v / this.binW * bw; }.bind(this);
    // On a phone the key steps clear of the axis label, and "Light" gives way to "Moderate".
    p.put('legend', x0 + (p.P > 3 ? 2 : 5), Math.round(p.rows * 0.05));
    p.put('days', x0 - 2, yT - 14);
    p.put('tag', xd + 2, yT - 7);
    p.put('beyond', xd + 2, yT - 1);
    p.put('c0', cx0(0.065), yB + 3, p.P > 3);
    p.put('c1', cx0(0.22), yB + 3);
    p.put('c2', cx0(0.47), yB + 3);
    p.put('c3', (xd + x1) / 2, yB + 3);
    p.put('x', x1 + 1, yB + 3 + Math.max(4, Math.round(p.rows * 0.075)));
  };

  /* ---------- Fig. 3: the circulation in a slice from the equator to the pole ---------- */

  // Height against latitude. Westerly wind in blue bands with the jet's core in purple, the Hadley and
  // Ferrel cells as moving air, deep convection at the equator, the storm track's cloud and rain, moisture
  // drawn from the ocean, and CO₂ in the stratosphere. More CO₂ nudges the jet and storm track poleward,
  // lifts the tropopause, widens the Hadley cell and warms the ocean. Illustrative, not a model result.
  var ZMAX = 18;
  function Section(pix, fig) {
    var self = this;
    this.pix = pix;
    this.f = 0;
    this.target = 0;
    this.bg = null;
    this.out = fig.querySelector('[data-fig-readout]');
    this.btns = Array.prototype.slice.call(fig.querySelectorAll('[data-co2]'));
    this.btns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        self.btns.forEach(function (b) { b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'); });
        self.mult = parseFloat(btn.getAttribute('data-co2'));
        self.target = Math.log(self.mult) / Math.log(4);
        self.readout();
        wake(self);
      });
    });
    var on = this.btns.filter(function (b) { return b.getAttribute('aria-pressed') === 'true'; })[0];
    this.mult = on ? parseFloat(on.getAttribute('data-co2')) : 1;
    this.f = this.target = Math.log(this.mult) / Math.log(4);
    pix.label('jet', 'tag c', 'Jet stream');
    pix.label('hadley', 'ink c', 'Hadley cell');
    pix.label('storm', 'box lt', 'Storm track');
    pix.label('trop', 'mute lb', 'Tropopause');
    pix.label('moist', 'blue c', 'Moisture');
    pix.label('co2', 'purple rt', '');
    pix.label('eq', 'mute lt', 'Equator');
    pix.label('l30', 'mute t', '30°N');
    pix.label('l60', 'mute t', '60°N');
    pix.label('pole', 'mute rt', 'Pole');
    this.readout();
  }
  Section.prototype.readout = function () {
    var p = this.pix;
    p.text('co2', 'CO₂ ×' + this.mult);
    if (!this.out) return;
    var html = this.mult === 1
      ? '<b>×1 CO₂</b><span>Before industrial times. Add CO₂ to see the circulation respond.</span>'
      : '<b>×' + this.mult + ' CO₂</b><span>The jet and storm track shift poleward, the tropopause rises, the Hadley cell widens, and warmer air carries more moisture.</span>';
    if (this.out.innerHTML !== html) this.out.innerHTML = html;
  };
  Section.prototype.layout = function () {
    var p = this.pix;
    this.x0 = Math.round(p.cols * 0.025);
    this.x1 = p.cols - Math.round(p.cols * 0.025);
    this.oH = Math.max(3, Math.round(p.rows * 0.055));
    this.yS = p.rows - this.oH - Math.max(5, Math.round(p.rows * 0.1));
    this.bg = null;
  };
  Section.prototype.X = function (lat) { return this.x0 + lat / 90 * (this.x1 - this.x0); };
  Section.prototype.Y = function (z) { return this.yS - z / ZMAX * this.yS; };
  Section.prototype.state = function (f) {
    return {
      jLat: 33 + 4 * f, jZ: 11.2 + 0.7 * f, jU: 50 + 3 * f,
      edge: 30 + 2.5 * f, storm: 46 + 3.5 * f, ferrel: 60 + 2.5 * f, dSST: 3.6 * f,
      trop: function (lat) { return 16.2 + 0.8 * f - (7.4 - 0.2 * f) * smoothstep(16 + 2 * f, 62 + 2 * f, lat); }
    };
  };
  // Everything that only moves when the CO₂ changes: the wind, the stratosphere, the clouds, the ocean.
  Section.prototype.background = function (S) {
    var p = this.pix, cols = p.cols, rows = p.rows, bg = new Uint8ClampedArray(cols * rows * 4);
    var levels = [12, 22, 32, 42, 48.5], tones = [C.card, C.s1, C.s2, C.s3, C.s4, C.purple];
    function put(x, y, c) { var o = (y * cols + x) * 4; bg[o] = c[0]; bg[o + 1] = c[1]; bg[o + 2] = c[2]; bg[o + 3] = 255; }
    var dz = ZMAX / this.yS;
    for (var y = 0; y < rows; y++) {
      for (var x = 0; x < cols; x++) {
        var lat = clamp((x - this.x0) / (this.x1 - this.x0) * 90, 0, 90), z = (this.yS - y) * dz, c = C.card;
        if (y > this.yS) {
          // The ocean, coloured by its surface temperature.
          if (y <= this.yS + this.oH) {
            var sst = 29.2 - 27 * Math.pow(lat / 90, 1.5) + S.dSST * (1 - 0.3 * lat / 90);
            var th = [28.4, 26.4, 21.5, 14.5, 7], oc = [C.gold, C.purple, C.s4, C.s3, C.s2, C.s1], lv = 0;
            while (lv < 5 && sst < th[lv]) lv++;
            if (lv > 0 && Math.abs(sst - th[lv - 1]) < 0.7 && (x + y) & 1) lv--;
            c = oc[lv];
          }
        } else if (y === this.yS) {
          c = C.ink;
        } else {
          var tz = S.trop(lat);
          if (z > tz) c = C.strat;
          else {
            var u = S.jU * Math.exp(-Math.pow((lat - S.jLat) / 12, 2) - Math.pow((z - S.jZ) / 3.4, 2)), l = 0;
            while (l < 5 && u > levels[l]) l++;
            if (l < 5 && u > levels[l] - 1.6 && (x + y) & 1) l++;
            c = tones[l];
          }
          if (Math.abs(z - tz) < dz / 2 && x % 2 === 0) c = C.ink3;
        }
        put(x, y, c);
      }
    }
    // Clouds as pixel art: overlapping round bumps, lit from the upper left, shaded at the lower right, outlined.
    var self = this, tz0 = S.trop(4), mask = new Uint8Array(cols * rows);
    function blob(cx, cy, r, floorY, ceilY) {
      for (var yy = Math.floor(cy - r); yy <= Math.ceil(cy + r); yy++) {
        if (yy < 0 || yy >= self.yS || yy > floorY || yy < ceilY) continue;
        for (var xx = Math.floor(cx - r); xx <= Math.ceil(cx + r); xx++) {
          if (xx < 0 || xx >= cols) continue;
          if ((xx - cx) * (xx - cx) + (yy - cy) * (yy - cy) <= r * r) mask[yy * cols + xx] = 1;
        }
      }
    }
    var X = this.X.bind(this), Y = this.Y.bind(this), sc = cols / 130, k;
    // Deep convection over the warmest water: a cauliflower tower, and a flat anvil under the tropopause.
    var base = Y(1.4), top = Y(tz0 - 0.35);
    for (k = 0; k < 9; k++) {
      var zz = 2.2 + k * (tz0 - 4.2) / 8;
      blob(X(5) + 1.6 * Math.sin(k * 1.9) * sc, Y(zz), (3.4 + 1.6 * Math.abs(Math.sin(k * 1.1 + 0.4))) * sc, base, top);
    }
    var anvilEnd = 19 + 2.5 * S.dSST / 3.6;
    for (k = 0; k <= 10; k++) {
      var la = 1 + k * (anvilEnd - 1) / 10;
      blob(X(la), Y(tz0 - 1.3 + 0.2 * Math.sin(k * 2.3)), (3.8 - 2 * k / 10) * sc, base, top);
    }
    // The storm track: a frontal cloud leaning poleward with height, topped with turrets.
    var sb = Y(1.3);
    for (k = 0; k < 8; k++) {
      var u = k / 7;
      blob(X(S.storm - 4.5 + 9 * u), Y(2.4 + 6.2 * u), (3.6 + 2.4 * Math.sin(u * 2.8) + 0.8 * Math.sin(k * 2.1)) * sc, sb, 0);
    }
    blob(X(S.storm + 1.5), Y(9.2), 2.6 * sc, sb, 0);
    blob(X(S.storm - 2.5), Y(7.6), 2.4 * sc, sb, 0);
    function at(xx, yy) { return xx >= 0 && yy >= 0 && xx < cols && yy < rows && mask[yy * cols + xx] === 1; }
    for (var yy = 0; yy < this.yS; yy++) {
      for (var xx = 0; xx < cols; xx++) {
        var c2 = null;
        if (at(xx, yy)) {
          var edgeTL = !at(xx - 1, yy) || !at(xx, yy - 1), edgeBR = !at(xx + 1, yy) || !at(xx, yy + 1);
          var deepBR = !at(xx + 2, yy) || !at(xx, yy + 2);
          c2 = edgeTL && !edgeBR ? C.card : edgeBR ? C.s2 : deepBR ? ((xx + yy) & 1 ? C.s1 : C.s2) : C.s1;
        } else if (at(xx + 1, yy) || at(xx, yy + 1)) c2 = C.s2;
        else if (at(xx - 1, yy) || at(xx, yy - 1)) c2 = C.s3;
        if (c2) { var o = (yy * cols + xx) * 4; bg[o] = c2[0]; bg[o + 1] = c2[1]; bg[o + 2] = c2[2]; }
      }
    }
    return bg;
  };
  // A loop of moving air, as a rounded rectangle traced over time.
  function loopPoint(la0, la1, z0, z1, phase) {
    var a = phase * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    var lx = Math.sign(c) * Math.pow(Math.abs(c), 0.35), lz = Math.sign(s) * Math.pow(Math.abs(s), 0.35);
    return [(la0 + la1) / 2 + (la1 - la0) / 2 * lx, (z0 + z1) / 2 + (z1 - z0) / 2 * lz, c, s];
  }
  Section.prototype.tick = function (t, dt) {
    var p = this.pix;
    if (p.fit()) this.layout();
    if (still) this.f = this.target;
    else this.f += (this.target - this.f) * Math.min(1, dt * 3);
    var fq = Math.round(this.f * 200) / 200, S = this.state(fq);
    if (!this.bg || this.bgF !== fq) { this.bg = this.background(S); this.bgF = fq; }
    p.data.set(this.bg);
    var X = this.X.bind(this), Y = this.Y.bind(this), i, q;

    // Rain under the tower and under the storm track, more of it in a warmer climate.
    var drops = function (la0, la1, zBase, every, c) {
      for (var x = Math.round(X(la0)); x <= X(la1); x += every) {
        var len = Y(0) - Y(zBase), off = ((x * 37) % 11) / 11, k = still ? off : (t * 1.6 + off) % 1;
        var y = Y(zBase) + 1 + k * len;
        p.set(x, y, c); p.set(x, y + 1, c);
      }
    };
    drops(3, 7.5, 1.4, 2, C.s3);
    drops(S.storm - 7.5, S.storm - 1.5, 1.3, this.f > 0.6 ? 2 : 3, C.s4);

    // The Hadley cell: rising over the equator, poleward aloft, sinking near 30°, the trade winds home.
    var n = 30;
    for (i = 0; i < n; i++) {
      var ph = (i / n - (still ? 0 : t * 0.075)) % 1, a = loopPoint(5, S.edge, 0.8, 12.8, ph + 1), b2 = loopPoint(5, S.edge, 0.8, 12.8, ph + 1.006);
      var col = a[2] < -0.5 ? C.s4 : a[3] < -0.5 ? C.s3 : C.ink, b3 = loopPoint(5, S.edge, 0.8, 12.8, ph + 1.012);
      p.set(X(b3[0]), Y(b3[1]), C.rule);
      p.set(X(b2[0]), Y(b2[1]), C.faint);
      p.set(X(a[0]), Y(a[1]), col);
    }
    // The Ferrel cell, turning the other way.
    n = 12;
    for (i = 0; i < n; i++) {
      var phf = (i / n + (still ? 0 : t * 0.05)) % 1, fa = loopPoint(S.edge + 1, S.ferrel, 1.2, 8.6, phf);
      p.set(X(fa[0]), Y(fa[1]), C.faint);
    }
    // Moisture from the subtropical ocean, drawn up into the storm track.
    n = Math.round(9 + 7 * this.f);
    for (i = 0; i < n; i++) {
      var u = (i / n + (still ? 0.37 * i % 1 : t * 0.32)) % 1, la0 = 14 + (i * 7.3) % 24;
      var mx = la0 + (S.storm - 3 - la0) * u, mz = 0.3 + 4.2 * u * u;
      p.set(X(mx), Y(mz), C.s4);
      p.set(X(mx - 0.8), Y(mz - 0.25 * u), C.s2);
    }
    // CO₂ in the stratosphere: O, C, O.
    var count = Math.round(5 * this.mult), rnd = mulberry32(3);
    for (q = 0; q < count; q++) {
      var r1 = rnd(), r2 = rnd(), r3 = rnd();
      var mxp = ((r1 * p.cols + (still ? 0 : t * (1.5 + 2 * r3))) % (p.cols + 4)) - 2, myp = 2 + Math.floor(r2 * Math.max(2, Y(S.trop(0)) - 5));
      p.set(mxp - 1, myp, C.ink3); p.set(mxp, myp, C.purple); p.set(mxp + 1, myp, C.ink3);
    }
    // A wave crest or two moving over the ocean.
    for (var x = this.x0; x < this.x1; x++) if ((x + Math.floor(still ? 0 : t * 5)) % 11 === 0) p.set(x, this.yS + 1, C.card);
    p.flush();

    p.put('jet', X(S.jLat + 9.5), Y(S.jZ + 3.6));
    p.put('hadley', X(S.edge / 2 + 6.5), Y(6.6));
    p.put('storm', X(S.storm + 5), Y(4.6));
    p.put('trop', X(66), Y(S.trop(66)) - 1);
    p.put('moist', X(23), Y(2.4));
    p.put('co2', this.x1, 1);
    p.put('eq', this.x0, this.yS + this.oH + 2);
    p.put('l30', X(30), this.yS + this.oH + 2);
    p.put('l60', X(60), this.yS + this.oH + 2);
    p.put('pole', this.x1, this.yS + this.oH + 2);
  };

  /* ---------- Fig. 4: one forced signal, many possible Earths ---------- */

  // Change in precipitation from 1950 to 2100: a forced rise, fourteen simulations that differ only by
  // internal variability, and one observed record up to now. Roll another Earth to see how much the
  // observed trend could have differed by chance.
  var STEPS = 150, MEMBERS = 14, NOW = 0.5, VMIN = -6, VMAX = 18;
  function forced(t) { return 13 * Math.pow(t, 1.7); }
  function series(seed, upto) {
    var rnd = mulberry32(seed), e = gauss(rnd) * 2, out = [];
    for (var i = 0; i <= STEPS * upto; i++) { e = 0.86 * e + gauss(rnd) * 1.1; out.push(forced(i / STEPS) + e); }
    return out;
  }
  function trend(vals) {
    // Least-squares slope, in % per decade (one step is one year).
    var n = vals.length, sx = 0, sy = 0, sxy = 0, sxx = 0;
    for (var i = 0; i < n; i++) { sx += i; sy += vals[i]; sxy += i * vals[i]; sxx += i * i; }
    return (n * sxy - sx * sy) / (n * sxx - sx * sx) * 10;
  }
  function Ensemble(pix, fig) {
    var self = this;
    this.pix = pix;
    this.members = [];
    for (var m = 0; m < MEMBERS; m++) this.members.push(series(100 + m, 1));
    this.lo = []; this.hi = [];
    for (var i = 0; i <= STEPS; i++) {
      var lo = Infinity, hi = -Infinity;
      for (m = 0; m < MEMBERS; m++) { lo = Math.min(lo, this.members[m][i]); hi = Math.max(hi, this.members[m][i]); }
      this.lo.push(lo); this.hi.push(hi);
    }
    var f = [];
    for (i = 0; i <= STEPS * NOW; i++) f.push(forced(i / STEPS));
    this.forcedTrend = trend(f);
    this.seed = 7;
    this.earth = 1;
    this.obs = series(this.seed, NOW);
    this.t0 = null;
    this.obsT0 = null;
    this.probe = null;
    this.out = fig.querySelector('[data-fig-readout]');
    var btn = fig.querySelector('[data-new-earth]');
    if (btn) btn.addEventListener('click', function () {
      self.seed += 1;
      self.earth += 1;
      self.obs = series(self.seed, NOW);
      self.obsT0 = null;
      self.redraw = true;
      self.readout();
      wake(self);
    });
    var frame = pix.frame;
    function probe(e) {
      var r = pix.canvas.getBoundingClientRect(), x = (e.clientX - r.left) / pix.P;
      var t = (x - self.x0) / (self.x1 - self.x0);
      self.probe = t >= 0 && t <= 1 ? t : null;
      wake(self);
    }
    frame.addEventListener('pointermove', probe);
    frame.addEventListener('pointerdown', probe);
    // A tap on a phone leaves its reading up; a mouse that leaves takes it away.
    frame.addEventListener('pointerleave', function (e) { if (e.pointerType !== 'touch') { self.probe = null; wake(self); } });
    pix.label('legend', 'legend lt', '<span><i class="k-forced"></i>Forced signal</span><span><i class="k-obs"></i>One observed record</span><span><i class="k-spread"></i><s>14 simulations<s class="wide">: the spread is internal variability</s></s></span>');
    pix.label('y0', 'mute lt', '1950');
    pix.label('now', 'ink t', '2025 · now');
    pix.label('y1', 'mute rt', '2100');
    pix.label('zero', 'mute rb', 'No change');
    pix.label('future', 'mute rt', 'Projections');
    pix.label('ylab', 'mute lt', 'Precipitation change');
    pix.label('probe', 'box lt', '');
    this.readout();
  }
  Ensemble.prototype.readout = function () {
    if (!this.out) return;
    var tr = trend(this.obs), sign = tr >= 0 ? '+' : '−';
    var html = '<b>Earth no. ' + this.earth + '</b><span>Observed trend since 1950 <em>' + sign + Math.abs(tr).toFixed(2) +
      '%</em> per decade · forced trend +' + this.forcedTrend.toFixed(2) + '%</span>';
    this.out.innerHTML = html;
  };
  Ensemble.prototype.layout = function () {
    var p = this.pix;
    this.x0 = Math.round(p.cols * 0.06);
    this.x1 = p.cols - Math.round(p.cols * 0.03);
    this.yT = Math.round(p.rows * (p.P > 3 ? 0.3 : 0.37));
    this.yB = p.rows - Math.round(p.rows * 0.14);
  };
  Ensemble.prototype.tick = function (t) {
    var p = this.pix;
    if (p.fit()) this.layout();
    if (this.t0 == null) this.t0 = t;
    if (this.obsT0 == null) this.obsT0 = Math.max(t, this.t0 + 1.3);
    var reveal = still ? 1 : ease((t - this.t0) / 1.4), obsReveal = still ? 1 : clamp((t - this.obsT0) / 0.9, 0, 1);
    var x0 = this.x0, x1 = this.x1, yT = this.yT, yB = this.yB, W = x1 - x0;
    var Y = function (v) { return Math.round(yB - (v - VMIN) / (VMAX - VMIN) * (yB - yT)); };
    var at = function (arr, col) { return arr[Math.min(arr.length - 1, Math.round(col / W * STEPS))]; };
    var xNow = x0 + Math.round(NOW * W), xEnd = x0 + Math.round(reveal * W), x, y, m;

    p.fill(C.card);
    // The future: a sparse dot screen, and today's line.
    for (y = yT - 6; y < yB; y++) for (x = xNow + 1; x <= x1; x++) if (x % 4 === 0 && y % 4 === 0) p.set(x, y, C.rule);
    for (x = x0; x <= x1; x += 2) p.set(x, Y(0), C.ink3);
    // The spread of the simulations.
    for (x = x0; x <= xEnd; x++) {
      var lo = Y(at(this.lo, x - x0)), hi = Y(at(this.hi, x - x0));
      for (y = hi; y <= lo; y++) p.set(x, y, (x + y) & 1 ? C.s1 : C.card);
      p.set(x, hi, C.s2); p.set(x, lo, C.s2);
    }
    // Each simulation, joined column to column.
    for (m = 0; m < MEMBERS; m++) {
      var mem = this.members[m], prev = null, mc = m % 3 === 0 ? C.s3 : C.s2;
      for (x = x0; x <= xEnd; x++) {
        y = Y(at(mem, x - x0));
        if (prev != null) for (var yy = Math.min(prev, y); yy <= Math.max(prev, y); yy++) p.set(x, yy, mc);
        else p.set(x, y, mc);
        prev = y;
      }
    }
    // The forced signal, two cells thick.
    for (x = x0; x <= xEnd; x++) {
      y = Y(forced((x - x0) / W));
      p.set(x, y, C.purple); p.set(x, y - 1, C.purple);
      var y2 = Y(forced((x + 1 - x0) / W));
      for (var yf = Math.min(y, y2); yf < Math.max(y, y2); yf++) { p.set(x, yf, C.purple); p.set(x, yf - 1, C.purple); }
    }
    for (y = yT - 6; y < yB; y++) if (y % 3 < 2) p.set(xNow, y, C.ink);
    // The observed record, drawn in, with a blinking gold head at today.
    var oEnd = x0 + Math.round(obsReveal * NOW * W), oprev = null, ox = x0, oy = 0;
    if (reveal >= 1 || still) {
      for (x = x0; x <= oEnd; x++) {
        oy = Y(at(this.obs, x - x0));
        if (oprev != null) for (var yo = Math.min(oprev, oy); yo <= Math.max(oprev, oy); yo++) p.set(x, yo, C.ink);
        else p.set(x, oy, C.ink);
        oprev = oy; ox = x;
      }
      if (obsReveal >= 1 && (still || Math.sin(t * 5) > -0.4)) { p.rect(ox - 1, oy - 1, 3, 3, C.ink); p.set(ox, oy, C.gold); }
    }
    // Axes.
    p.rect(x0 - 2, yB, W + 3, 1, C.ink);
    p.rect(x0 - 2, yT - 9, 1, yB - yT + 9, C.ink);
    arrowUp(p, x0 - 2, yT - 10, C.ink);
    arrowRight(p, x1 + 1, yB, C.ink);
    // The probe: a gold column and a tag with the year and the numbers.
    var showProbe = this.probe != null && reveal >= 1;
    if (showProbe) {
      var px = x0 + Math.round(this.probe * W), step = Math.round(this.probe * STEPS), year = 1950 + step;
      for (y = yT - 6; y < yB; y++) if (y % 2 === 0) p.set(px, y, C.gold);
      var txt = '<b>' + year + '</b><br>Forced +' + forced(this.probe).toFixed(1) + '%<br>Range ' + fmt(this.lo[step]) + ' to ' + fmt(this.hi[step]) + '%';
      if (step <= this.obs.length - 1) txt += '<br>Observed ' + fmt(this.obs[step]) + '%';
      p.text('probe', txt);
      var left = this.probe < 0.55;
      p.lab.probe.classList.toggle('lt', left);
      p.lab.probe.classList.toggle('rt', !left);
      p.put('probe', px + (left ? 2 : -1), yT - 6);
    } else p.put('probe', 0, 0, false);
    p.flush();

    p.put('legend', x0 + 1, Math.round(p.rows * 0.045));
    p.put('y0', x0 - 2, yB + 3);
    p.put('now', xNow, yB + 3);
    p.put('y1', x1 + 1, yB + 3);
    p.put('zero', x1, Y(0) - 1, !showProbe || this.probe < 0.85);
    p.put('ylab', x0 + 2, yT - 5, !showProbe);
    p.put('future', x1, yT - 5, !showProbe);
  };
  function fmt(v) { return (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(1); }

  /* ---------- Running them ---------- */

  var KINDS = { tail: Tail, section: Section, ensemble: Ensemble };
  var figs = [];
  Array.prototype.forEach.call(document.querySelectorAll('[data-fig]'), function (frame) {
    var Make = KINDS[frame.getAttribute('data-fig')];
    if (!Make) return;
    var fig = new Make(new Pix(frame), frame.closest('figure') || frame.parentNode);
    fig.visible = false;
    figs.push(fig);
  });
  if (!figs.length) return;
  // Size every figure now, so the page does not jump when one scrolls into view.
  figs.forEach(function (f) { if (f.pix.fit()) f.layout(); });
  // A figure taller than the window can't stay pinned beside its text.
  function pin() {
    Array.prototype.forEach.call(document.querySelectorAll('.r-figure'), function (el) {
      el.classList.toggle('is-tall', el.offsetHeight + 150 > window.innerHeight);
    });
  }
  pin();

  var running = false, last = 0;
  function frame(now) {
    var t = now / 1000, dt = last ? Math.min(0.05, t - last) : 0, any = false;
    last = t;
    figs.forEach(function (f) { if (f.visible) { f.tick(t, dt); any = true; } });
    if (any && !still) requestAnimationFrame(frame);
    else { running = false; last = 0; }
  }
  function run() {
    if (running) return;
    running = true;
    requestAnimationFrame(frame);
  }
  // A change on a figure: redraw it now if nothing is moving, else the loop picks it up.
  function wake(f) {
    if (still) f.tick(performance.now() / 1000, 0);
    else run();
  }
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        figs.forEach(function (f) { if (f.pix.frame === e.target) f.visible = e.isIntersecting; });
      });
      if (still) figs.forEach(function (f) { if (f.visible) f.tick(performance.now() / 1000, 0); });
      else run();
    }, { rootMargin: '80px' });
    figs.forEach(function (f) { io.observe(f.pix.frame); });
  } else {
    figs.forEach(function (f) { f.visible = true; });
    run();
  }
  var timer = 0;
  window.addEventListener('resize', function () {
    clearTimeout(timer);
    timer = setTimeout(function () {
      figs.forEach(function (f) { if (f.pix.fit()) f.layout(); if (f.visible) wake(f); });
      pin();
    }, 120);
  });
})();
