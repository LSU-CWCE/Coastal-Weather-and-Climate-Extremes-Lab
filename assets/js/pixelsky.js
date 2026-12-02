/* ==========================================================================
   Pixel world: the lab's weather drawn on a grid, one pixel to a model grid
   cell, and kept alive.

   <canvas data-sky="flood">   the home page's map of the August 2016
                               Louisiana flood. Scrolling the section moves
                               time; [data-grid-km] buttons change the grid
                               spacing and [data-climate] buttons the climate.
   data-sky="rain|ida|jet|ensemble"   research scenes; [data-stage-tab]
                               buttons switch between them with a dissolve,
                               and each has its own control (see the stage)
   data-sky="sst"              Gulf sea-surface temperature and the Loop Current
   data-sky="locator"          a still map of south Louisiana
   data-sky="gulf"             a cloud bank over the Gulf, for the footer

   On the flood map, hovering (or tapping) probes one grid cell, a click
   starts a storm, the hourly rain bars scrub time, and a split view compares
   two climates side by side. On the footer the pointer stirs the clouds.
   Elements marked data-sky-clear inside the same parent are kept clear.
   Deeper blue means thicker cloud; LSU purple marks heavy rain, and gold the
   heaviest. The fields come from wxmap.js (window.LAB_FIELDS) and are
   illustrative.
   ========================================================================== */
(function () {
  'use strict';

  var F = window.LAB_FIELDS;
  if (!F) return;

  // Clear sky (the page), four cloud steps, heavy rain, and the heaviest rain.
  var TONES = [
    [246, 247, 245], [222, 233, 242], [170, 202, 228], [94, 154, 208], [47, 99, 165],
    [70, 29, 124], [241, 195, 58]
  ];
  // The map under the weather: land, sea, coastline, state lines, isobars, and the low's track.
  var MAP = {
    land: [237, 232, 219], sea: [209, 226, 231], coast: [104, 118, 128], border: [190, 183, 166],
    iso: [76, 82, 98], track: [19, 21, 29], paper: [246, 247, 245]
  };
  var STEPS = [0.16, 0.34, 0.55, 0.76];
  var STORM = 0.5, GOLD = 0.8;
  var RAD = Math.PI / 180;

  var reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var PAUSE_KEY = 'lab-flow-paused';
  function storedPause() {
    try { return localStorage.getItem(PAUSE_KEY) === '1'; } catch (e) { return false; }
  }

  function clamp(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function smoothstep(a, b, v) { var t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); }

  // Smooth value noise in space and time, the same on every load.
  function lattice(i, j, k) {
    var h = Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(k, 1440662683) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function noise(x, y, z) {
    var i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), u = x - i, v = y - j, w = z - k;
    u = u * u * (3 - 2 * u);
    v = v * v * (3 - 2 * v);
    w = w * w * (3 - 2 * w);
    function plane(kk) {
      return (lattice(i, j, kk) * (1 - u) + lattice(i + 1, j, kk) * u) * (1 - v) +
        (lattice(i, j + 1, kk) * (1 - u) + lattice(i + 1, j + 1, kk) * u) * v;
    }
    return plane(k) * (1 - w) + plane(k + 1) * w;
  }

  // The strongest moisture transport in the region, to scale the plume to 0–1.
  var PLUME_MAX = (function () {
    var m = 0;
    for (var la = 25; la <= 31.5; la += 0.25) {
      for (var lo = -93; lo <= -86; lo += 0.25) { var f = F.moistureFlow(la, lo); m = Math.max(m, Math.hypot(f[0], f[1])); }
    }
    return m || 1;
  })();
  function plumeAt(lat, lon) { var f = F.moistureFlow(lat, lon); return Math.hypot(f[0], f[1]) / PLUME_MAX; }

  /* ---------- The flood, in time ---------- */

  // 72 hours from 00:00 CDT on 11 August 2016. The rain rate peaks on the 12th, the rain area creeps
  // west with the low, and the total at Watson reaches 31.39 in. Timing is approximate.
  var HOURS = 72, WATSON_TOTAL = 31.39, LOOP = 30;
  function rate(f) { return 0.28 + 0.72 * Math.exp(-Math.pow((f - 0.4) / 0.2, 2)); }
  var CUM = (function () {
    var n = 240, a = [0], s = 0;
    for (var i = 1; i <= n; i++) { s += rate((i - 0.5) / n); a.push(s); }
    return a.map(function (v) { return v / s; });
  })();
  function accumulated(f) {
    var x = clamp(f) * 240, i = Math.min(239, Math.floor(x));
    return CUM[i] + (CUM[i + 1] - CUM[i]) * (x - i);
  }
  // Roughly 7% more water vapour per degree of warming (Clausius–Clapeyron), relative to 2016.
  function climateFactor(dT) { return 1 + 0.07 * dT; }

  /* ---------- What each sky shows ---------- */

  // view(w, h, sky) places the map; prepare(sky) caches what does not change; frame(sky, t, dt) updates
  // the state; cell(sky, i, t) gives [cloud, storm] for one grid cell.
  var KINDS = {
    flood: {
      view: function (w) {
        return w < 640 ? { lat: 30.45, lon: -91.0, fx: 0.55, fy: 0.5, span: 4.8 } : { lat: 30.3, lon: -91.0, fx: 0.56, fy: 0.5, span: 9.5 };
      },
      map: true, gridKm: true, isobars: true, track: function () { return F.track; }, fps: 14, interactive: true, texture: 0.42,
      prepare: function (s) {
        s.plume = s.map(function (lat, lon) { return plumeAt(lat, lon); });
        s.pr = new Float32Array(s.lat.length);
        var a = s.V.xy(25.6, -88.0), b = s.V.xy(30.4, -90.8), L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        s.dir = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
      },
      frame: function (s, t, dt) {
        // Time follows the scroll; at the top of the page it plays on its own.
        if (s.autoplay) s.timeF = (s.timeF + dt / LOOP) % 1;
        else s.timeF += (s.timeTarget - s.timeF) * Math.min(1, dt * 7);
        s.climateNow += (s.climateTarget - s.climateNow) * Math.min(1, dt * 4);
        s.shift = 1.0 - 1.9 * s.timeF;
        s.rateNow = rate(s.timeF) * climateFactor(s.climateNow);
        // In the split view the left of the divider has the 1950s climate and the right +2 °C.
        s.rateLeft = rate(s.timeF) * climateFactor(-1);
        s.rateRight = rate(s.timeF) * climateFactor(2);
      },
      cell: function (s, i, t) {
        var lat = s.lat[i], lon = s.lon[i], shape = F.stormTotal(lat, lon + s.shift) / 30;
        var r = s.split ? (s.x[i] < s.splitX ? s.rateLeft : s.rateRight) : s.rateNow;
        s.pr[i] = F.pressure(lat, lon + s.shift);
        var echoes = 0.72 + 0.56 * noise(s.cx[i] * 0.3, s.cy[i] * 0.3, t * 0.45);
        var shield = smoothstep(0.05, 0.4, shape) * (0.5 + 0.5 * r);
        var bands = 0.5 + 0.5 * Math.sin((s.x[i] * s.dir[0] + s.y[i] * s.dir[1]) / 46 - t * 1.4);
        return [Math.max(shield, s.plume[i] * (0.5 + 0.4 * bands)), shape * r * echoes * 1.1];
      }
    },
    rain: {
      view: function () { return { lat: 30.52, lon: -91.1, span: 4.2 }; },
      map: true, fps: 10, texture: 0.3,
      labels: [['Baton Rouge', 30.45, -91.19, 'city home'], ['Watson', 30.58, -90.95, 'city x'], ['Lafayette', 30.22, -92.02, 'city']],
      prepare: function (s) { s.shape = s.map(function (lat, lon) { return F.stormTotal(lat, lon) / 30; }); s.accum = 0; },
      // The rain accumulates from nothing, as it did over three days, then holds.
      frame: function (s, t, dt) { s.accum = Math.min(1, s.accum + dt / 3); },
      enter: function (s) { s.accum = 0; },
      cell: function (s, i) {
        var a = s.accum, sh = s.shape[i];
        return [smoothstep(0.03, 0.42, sh) * (0.35 + 0.65 * a), sh * smoothstep(0, 1, a)];
      }
    },
    // Hurricane Ida, 2021, along the NHC best track: the storm's strength follows the track's winds,
    // and its bands turn anticlockwise. Its size and rain bands are illustrative.
    ida: {
      // In a wide page header the storm's landfall sits right of the title; on the stage, in the middle.
      // In a phone's header there is only a strip of sky, so it closes in on the Gulf crossing.
      view: function (w, h, s) {
        if (w < 640 && s.box.classList.contains('px-head')) return { lat: 29.1, lon: -89.4, span: 10, anchor: 56 };
        var aspect = w / Math.max(1, h);
        return { lat: 27.8, lon: aspect > 2 ? -88.6 : -87.4, fx: aspect > 2 ? 0.74 : 0.5, span: Math.max(13, Math.min(26, 10.5 * aspect * 0.88)) };
      },
      map: true, eye: true, fps: 12, texture: 0.2,
      track: function () { return F.ida.map(function (p) { return [p[0], p[1]]; }); },
      labels: [['New Orleans', 29.95, -90.07, 'city'], ['Baton Rouge', 30.45, -91.19, 'city home'], ['Cuba', 22.1, -79.6, 'state']],
      prepare: function (s) {
        s.angle = s.angle || 0;
        if (s.idaT == null) s.idaT = 12;
        s.idaLoop = s.w < 640 && s.box.classList.contains('px-head') ? [9, 15] : [0, F.ida.length - 1];
      },
      enter: function (s) { s.idaT = 4; },
      frame: function (s, t, dt) {
        s.angle += 0.6 * dt;
        // It plays along the track unless someone is holding the slider.
        if (!s.idaHold || performance.now() > s.idaHold) {
          s.idaHold = 0;
          s.idaT += dt / 0.9;
          if (s.idaT > s.idaLoop[1] || s.idaT < s.idaLoop[0]) s.idaT = s.idaLoop[0];
        }
        var i = Math.min(F.ida.length - 2, Math.floor(s.idaT)), u = s.idaT - i, a = F.ida[i], b = F.ida[i + 1];
        s.cLat = a[0] + (b[0] - a[0]) * u;
        s.cLon = a[1] + (b[1] - a[1]) * u;
        s.wind = a[2] + (b[2] - a[2]) * u;
        s.pres = a[3] + (b[3] - a[3]) * u;
        s.kWind = clamp((s.wind - 20) / 110);
      },
      cell: function (s, i) {
        var c = Math.cos(F.eye[0] * RAD), x = (s.lon[i] - s.cLon) * c, y = s.lat[i] - s.cLat;
        var ca = Math.cos(s.angle), sa = Math.sin(s.angle);
        var lat = F.eye[0] + (-x * sa + y * ca), lon = F.eye[1] + (x * ca + y * sa) / c;
        var r = F.stormRain(lat, lon) * (0.25 + 0.75 * s.kWind);
        return [smoothstep(0.08, 0.7, r), r / 1.35 * s.kWind];
      },
      after: function (s) {
        var k = Math.round(s.idaT), pt = F.ida[k], hr = Math.floor(pt[5]), mn = Math.round((pt[5] - hr) * 60);
        var w = s.wind, cat = w < 34 ? 'Tropical depression' : w < 64 ? 'Tropical storm' : w < 83 ? 'Category 1' : w < 96 ? 'Category 2' : w < 113 ? 'Category 3' : w < 137 ? 'Category 4' : 'Category 5';
        var out = s.root.querySelector('[data-ida-readout]');
        if (out) {
          out.innerHTML = '<b>' + pt[4] + ' Aug 2021, ' + (hr < 10 ? '0' : '') + hr + ':' + (mn < 10 ? '0' : '') + mn + ' UTC</b>' +
            '<span>' + cat + ' · ' + Math.round(w / 5) * 5 + ' kt · ' + Math.round(s.pres) + ' hPa' + (pt[6] ? ' · landfall, Port Fourchon' : '') + '</span>';
        }
        var slider = s.root.querySelector('[data-ida-time]');
        if (slider && !s.idaHold) slider.value = s.idaT.toFixed(2);
      }
    },
    jet: {
      view: function () { return { lat: 34, lon: -91, span: 26 }; },
      map: true, fps: 12, texture: 0.25,
      prepare: function (s) { s.phase = s.phase || 0; s.off = s.off || 0; },
      // The trough sways east and west, unless someone has moved it.
      frame: function (s, t, dt) {
        if (s.jetHold && performance.now() < s.jetHold) return;
        s.jetHold = 0;
        s.phase += 0.6 * dt;
        s.off = 3.2 * Math.sin(s.phase);
        var slider = s.root.querySelector('[data-jet-shift]');
        if (slider) slider.value = s.off.toFixed(2);
      },
      cell: function (s, i) {
        var v = F.jetSpeed(s.lat[i], s.lon[i] + s.off + 0.8 * Math.sin(s.lat[i] * 0.08)) / 110;
        return [smoothstep(0.3, 0.95, v), v > 0.9 ? 0.55 + (v - 0.9) * 2 : 0];
      }
    },
    ensemble: {
      view: function () { return { lat: 33.5, lon: -92, span: 30 }; },
      map: true, fps: 12, texture: 0.22,
      // A spaghetti plot: each simulation's 576- and 588-dam contours, about one grid cell wide. Where the
      // members agree their lines pile up (purple once most of them do); downstream they fan out. Lead time
      // sweeps west to east and the lines are drawn behind it.
      prepare: function (s) {
        var members = F.ensemble(s.memberCount || 20), tol = 2.6 * 30 / s.w * s.cell;
        s.memberN = members.length;
        s.spag = s.map(function (lat, lon) {
          var c = 0;
          members.forEach(function (m) { var z = m(lat, lon); if (Math.abs(z - 576) < tol || Math.abs(z - 588) < tol) c++; });
          return c;
        });
        s.lead = 0;
      },
      // Four seconds to draw, a moment to look, then the lines fade before the next forecast.
      frame: function (s, t, dt) { s.lead = s.lead >= 1.7 ? 0 : s.lead + dt / 4; },
      enter: function (s) { s.lead = 0; },
      cell: function (s, i) {
        var c = s.spag[i];
        if (!c) return [0, 0];
        var front = (0.08 + 0.92 * Math.min(1, s.lead)) * s.w, behind = clamp((front - s.x[i]) / (s.w * 0.12)) * clamp((1.7 - s.lead) / 0.35);
        var agree = c / s.memberN;
        return [Math.min(1, 0.34 + 0.16 * c) * behind, agree >= 0.6 ? (0.55 + 0.3 * (agree - 0.6)) * behind : 0];
      }
    },
    // Sea-surface temperature: warmer water in deeper blue, the Loop Current's warmest in purple and gold.
    sst: {
      view: function (w) { return { lat: 26.6, lon: -88.6, fx: 0.62, span: w < 640 ? 10 : 17 }; },
      map: true, fps: 8, texture: 0.14,
      labels: [['Loop Current', 25.6, -86.6, 'water'], ['Warm eddy', 26.3, -91.4, 'water'], ['Baton Rouge', 30.45, -91.19, 'city home']],
      prepare: function () {},
      cell: function (s, i) {
        var v = F.sst(s.lat[i], s.lon[i]);
        if (v !== v) return [0, 0];
        return [smoothstep(22.5, 27.8, v), v > 27.5 ? 0.53 + (v - 27.5) * 0.45 : 0];
      }
    },
    // A still map of south Louisiana for the contact page.
    // The low-level jet: a southerly stream of moist air off the Gulf, drawn as moving streaks, that
    // turns inland and feeds the heaviest rain just behind the coast. Its strength is set by a slider.
    // The rain area is the August 2016 storm total, used here only as a shape. Illustrative.
    llj: {
      view: function () { return { lat: 29.35, lon: -90.4, span: 9.2 }; },
      map: true, fps: 20, texture: 0.22,
      cellSize: function (w) { return w >= 440 ? 8 : 6; },
      labels: [['Baton Rouge', 30.45, -91.19, 'city home'], ['New Orleans', 29.95, -90.07, 'city'],
        ['Gulf of Mexico', 27.0, -92.6, 'water'], ['Low-level jet', 27.55, -87.75, 'water jet']],
      prepare: function (s) {
        if (s.llj == null) s.llj = 0.7;
        var n = s.lat.length;
        s.fu = new Float32Array(n); s.fv = new Float32Array(n); s.rainZ = new Float32Array(n); s.plume = new Float32Array(n);
        for (var q = 0; q < n; q++) {
          var f = F.moistureFlow(s.lat[q], s.lon[q]);
          s.fu[q] = f[0] / PLUME_MAX; s.fv[q] = f[1] / PLUME_MAX;
          s.plume[q] = Math.hypot(f[0], f[1]) / PLUME_MAX;
          s.rainZ[q] = Math.min(1, F.stormTotal(s.lat[q], s.lon[q]) / 30);
        }
        s.parts = [];
        for (var p = 0; p < 90; p++) s.parts.push(lljSpawn(s, true));
      },
      frame: function (s, t, dt) {
        var want = Math.round(22 + 68 * s.llj), speed = (30 + 95 * s.llj) * s.cell / 14;
        while (s.parts.length < want) s.parts.push(lljSpawn(s, false));
        if (s.parts.length > want) s.parts.length = want;
        for (var p = 0; p < s.parts.length; p++) {
          var a = s.parts[p], q = lljCell(s, a.x, a.y);
          a.age += dt;
          // Moisture rains out where the jet meets the coast; the rest runs on until it fades.
          if (q < 0 || a.age > a.life || (s.rainZ[q] * (0.3 + s.llj) > 0.6 && Math.random() < dt * 3)) { s.parts[p] = lljSpawn(s, false); continue; }
          a.u = s.fu[q]; a.v = s.fv[q];
          a.x += a.u * speed * dt;
          a.y -= a.v * speed * dt;
        }
      },
      cell: function (s, i) {
        var k = s.llj, r = s.rainZ[i] * (0.22 + 1.02 * k);
        var moist = 0.3 * s.plume[i] * (0.35 + k) * (s.land[i] ? 0.5 : 1);
        return [Math.max(smoothstep(0.1, 0.5, r), moist), r > 0.36 ? 0.42 + (r - 0.36) * 0.95 : 0];
      },
      // Each streak is a short line trailing back from its head along the flow, darkest at the head.
      overlay: function (s, data, cols, rows) {
        var shades = [TONES[4], TONES[4], TONES[3], TONES[3], TONES[2], TONES[2], TONES[1]];
        for (var p = 0; p < s.parts.length; p++) {
          var a = s.parts[p], m = Math.hypot(a.u, a.v);
          if (m < 0.05) continue;
          var len = Math.round((2 + 5 * Math.min(1, m) * (0.5 + s.llj)) * Math.min(1, a.age / 0.3, (a.life - a.age) / 0.4));
          var hx = a.x / s.fine, hy = a.y / s.fine, ux = -a.u / m, uy = a.v / m;
          for (var k = len; k >= 0; k--) {
            var px = Math.floor(hx + ux * k), py = Math.floor(hy + uy * k);
            if (px < 0 || py < 0 || px >= cols || py >= rows) continue;
            var c = shades[Math.min(shades.length - 1, k)], o = (py * cols + px) * 4;
            data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2];
          }
        }
      }
    },
    locator: {
      view: function (w) { return { lat: 30.55, lon: -91.2, span: w < 500 ? 5.6 : 7.2 }; },
      map: true, fps: 1, texture: 0, cellSize: function (w, kmPerPx) { return Math.max(6, 2 * Math.round(12 / kmPerPx / 2)); },
      labels: [
        ['LSU, Baton Rouge', 30.41, -91.18, 'city home'], ['New Orleans', 29.95, -90.07, 'city'], ['Lafayette', 30.22, -92.02, 'city'],
        ['Lake Charles', 30.23, -93.22, 'city'], ['Alexandria', 31.31, -92.45, 'city'], ['Hattiesburg', 31.33, -89.29, 'city'],
        ['Louisiana', 30.95, -92.6, 'state'], ['Mississippi', 31.9, -89.9, 'state'], ['Gulf of Mexico', 28.9, -91.0, 'water']
      ],
      prepare: function () {},
      cell: function () { return [0, 0]; }
    },
    gulf: {
      view: function (w) { return { lat: 27.5, lon: -89.5, fx: 0.5, fy: 0.3, span: w < 640 ? 9 : 18 }; },
      fps: 10, interactive: true, trail: true, banks: [0, 1.05], texture: 0.55,
      prepare: function (s) { s.plume = s.map(function (lat, lon) { return plumeAt(lat, lon); }); },
      cell: function (s, i, t) {
        var bands = 0.5 + 0.5 * Math.sin(s.x[i] / 60 - t * 0.9);
        return [0.6 * Math.pow(s.plume[i], 1.4) * (0.6 + 0.4 * bands), 0];
      }
    }
  };

  // A streak for the low-level jet: somewhere over the moist Gulf air, with a short tail behind it.
  function lljCell(s, x, y) {
    if (x < 0 || y < 0 || x >= s.w || y >= s.h) return -1;
    return Math.floor(y / s.cell) * s.nx + Math.floor(x / s.cell);
  }
  function lljSpawn(s, warm) {
    // Born over the sea, more often where the jet is strongest.
    var x = 0, y = 0, q = -1;
    for (var k = 0; k < 40; k++) {
      x = Math.random() * s.w; y = s.h * (0.3 + 0.7 * Math.random()); q = lljCell(s, x, y);
      if (q >= 0 && !s.land[q] && s.plume[q] > 0.22 && Math.random() < Math.pow(s.plume[q], 1.5)) break;
    }
    var life = 2 + Math.random() * 2.2;
    return { x: x, y: y, u: q >= 0 ? s.fu[q] : 0, v: q >= 0 ? s.fv[q] : 0, age: warm ? Math.random() * life : 0, life: life };
  }

  /* ---------- One sky ---------- */

  function Sky(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.box = canvas.parentNode;
    this.root = canvas.closest('[data-stage], .px-head, section') || document;
    this.name = canvas.getAttribute('data-sky');
    this.kind = KINDS[this.name];
    this.size = '';
    this.visible = true;
    this.last = 0;
    this.pointer = null;
    this.km = 12;
    this.timeF = 0;
    this.timeTarget = 0;
    this.autoplay = true;
    this.climateNow = 0;
    this.climateTarget = 0;
    this.shift = 1;
    this.split = false;
    this.splitFrac = 0.5;
    this.splitX = 0;
  }

  // The grid cell size in pixels: fixed for most skies; on the map, the chosen grid spacing in km.
  Sky.prototype.cellPx = function (w, view) {
    var kmPerPx = view.span * 111.32 * Math.cos(view.lat * RAD) / w;
    this.kmPerPx = kmPerPx;
    if (!this.kind.gridKm) return this.kind.cellSize ? this.kind.cellSize(w, kmPerPx) : w < 640 ? 12 : 14;
    return Math.max(4, 2 * Math.round(this.km / kmPerPx / 2));
  };

  Sky.prototype.setup = function (force) {
    var w = this.box.clientWidth, h = this.box.clientHeight, k = this.kind;
    if (!w || !h || (!force && this.size === w + 'x' + h)) return false;
    this.size = w + 'x' + h;
    this.w = w;
    this.h = h;
    var view = Object.assign({ meridian: -95, parallel: 30 }, k.view(w, h, this));
    // On a phone the page title and its text fill most of the header, so the scene is centred in the strip
    // of open sky left between the text and the caption (or, with an anchor, placed that far below the text).
    if (w < 640 && this.box.classList.contains('px-head')) {
      var text = this.box.querySelector('.px-head-text'), cap = this.box.querySelector('.px-head-cap');
      var top = text ? text.offsetTop + text.offsetHeight : 0, bottom = cap ? cap.offsetTop : h;
      if (bottom - top > 60) view.fy = (view.anchor != null ? top + view.anchor : (top + bottom) / 2) / h;
    }
    var cell = this.cellPx(w, view), fine = cell / 2;
    this.cell = cell;
    this.fine = fine;
    this.cols = Math.ceil(w / fine) + 1;
    this.rows = Math.ceil(h / fine) + 1;
    this.canvas.width = this.cols;
    this.canvas.height = this.rows;
    this.canvas.style.width = this.cols * fine + 'px';
    this.canvas.style.height = this.rows * fine + 'px';
    this.img = this.ctx.createImageData(this.cols, this.rows);

    var nx = this.nx = Math.ceil(this.cols / 2), ny = this.ny = Math.ceil(this.rows / 2), n = nx * ny;
    this.V = F.makeView(w, h, view);
    this.x = new Float32Array(n); this.y = new Float32Array(n);
    this.cx = new Float32Array(n); this.cy = new Float32Array(n);
    this.lat = new Float32Array(n); this.lon = new Float32Array(n);
    this.bank = new Float32Array(n); this.clear = new Float32Array(n);
    this.d = new Float32Array(n); this.s = new Float32Array(n); this.sv = new Float32Array(n);
    this.inf = new Float32Array(n);
    this.splitX = this.splitFrac * w;
    for (var j = 0; j < ny; j++) {
      for (var i = 0; i < nx; i++) {
        var q = j * nx + i, x = (i + 0.5) * cell, y = (j + 0.5) * cell, ll = this.V.ll(x, y);
        this.x[q] = x; this.y[q] = y; this.cx[q] = i; this.cy[q] = j; this.lat[q] = ll[0]; this.lon[q] = ll[1];
        if (k.banks) { var tt = y / h; this.bank[q] = Math.max(k.banks[0] * Math.pow(1 - tt, 5), k.banks[1] * Math.pow(tt, 4)); }
      }
    }
    if (k.map) this.drawMap();
    this.measureClear();
    this.buildLabels();
    k.prepare(this);
    return true;
  };

  // Labels for a scene's map, made from its kind and pinned to the map.
  var EYE_SVG = '<svg viewBox="0 0 9 9" aria-hidden="true"><path d="M2 0h3v1H2zM1 1h1v2H1zM3 2h3v1H3zM2 3h5v3H2zM7 6h1v2H7zM4 8h3v1H4zM3 6h3v1H3z" fill="currentColor"/></svg>';
  Sky.prototype.buildLabels = function () {
    var k = this.kind;
    if (this.labelBox) { this.labelBox.remove(); this.labelBox = null; }
    if (!k.labels && !k.eye) return;
    var box = document.createElement('div');
    box.className = 'map-labels';
    box.setAttribute('aria-hidden', 'true');
    (k.labels || []).forEach(function (l) {
      var el = document.createElement('span'), city = l[3].indexOf('city') >= 0;
      el.className = 'ml is-off ' + l[3];
      el.setAttribute('data-ll', l[1] + ',' + l[2]);
      el.innerHTML = (city ? '<i' + (l[3].indexOf(' x') >= 0 ? ' class="x"' : '') + '></i>' : '') + l[0];
      box.appendChild(el);
    });
    if (k.eye) {
      var e = document.createElement('span');
      e.className = 'ml eye is-off';
      e.setAttribute('data-eye', '');
      e.innerHTML = EYE_SVG;
      box.appendChild(e);
    }
    this.box.insertBefore(box, this.canvas.nextSibling);
    this.labelBox = box;
  };
  Sky.prototype.placeLabels = function () {
    if (!this.labelBox) return;
    var self = this;
    function put(el, lat, lon) {
      var p = self.V.xy(lat, lon), q = Math.floor(p[1] / self.cell) * self.nx + Math.floor(p[0] / self.cell);
      el.style.transform = 'translate(' + p[0].toFixed(0) + 'px,' + p[1].toFixed(0) + 'px)';
      el.classList.toggle('is-off', p[0] < 0 || p[1] < 0 || p[0] > self.w || p[1] > self.h || (self.clear[q] || 0) > 0.25);
    }
    Array.prototype.forEach.call(this.labelBox.querySelectorAll('[data-ll]'), function (el) {
      var ll = el.getAttribute('data-ll').split(',').map(Number);
      put(el, ll[0], ll[1]);
    });
    var eye = this.labelBox.querySelector('[data-eye]');
    if (eye && this.cLat != null) {
      put(eye, this.cLat, this.cLon);
      eye.classList.toggle('is-major', this.wind >= 96);
    }
  };

  // Land and sea, the coastline, state lines, and the low's track, rasterised onto the grid.
  Sky.prototype.drawMap = function () {
    var nx = this.nx, ny = this.ny, n = nx * ny, self = this;
    this.land = new Uint8Array(n);
    this.coast = new Uint8Array(n);
    this.line = new Uint8Array(n); // 1 state line, 2 track
    function inLake(lat, lon) {
      return F.lakes.some(function (poly) {
        var inside = false;
        for (var a = 0, b = poly.length - 1; a < poly.length; b = a++) {
          var ya = poly[a][0], xa = poly[a][1], yb = poly[b][0], xb = poly[b][1];
          if ((ya > lat) !== (yb > lat) && lon < (xb - xa) * (lat - ya) / (yb - ya) + xa) inside = !inside;
        }
        return inside;
      });
    }
    for (var q = 0; q < n; q++) this.land[q] = F.isLand(this.lat[q], this.lon[q]) && !inLake(this.lat[q], this.lon[q]) ? 1 : 0;
    for (var j = 0; j < ny; j++) {
      for (var i = 0; i < nx; i++) {
        q = j * nx + i;
        if (!this.land[q]) continue;
        if ((i > 0 && !this.land[q - 1]) || (i < nx - 1 && !this.land[q + 1]) || (j > 0 && !this.land[q - nx]) || (j < ny - 1 && !this.land[q + nx])) this.coast[q] = 1;
      }
    }
    function trace(pts, mark) {
      for (var p = 1; p < pts.length; p++) {
        var a = self.V.xy(pts[p - 1][0], pts[p - 1][1]), b = self.V.xy(pts[p][0], pts[p][1]);
        var steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (self.cell / 2)) + 1;
        for (var s = 0; s <= steps; s++) {
          var ci = Math.floor((a[0] + (b[0] - a[0]) * s / steps) / self.cell), cj = Math.floor((a[1] + (b[1] - a[1]) * s / steps) / self.cell);
          if (ci >= 0 && cj >= 0 && ci < nx && cj < ny && (mark === 2 || self.land[cj * nx + ci])) self.line[cj * nx + ci] = mark;
        }
      }
    }
    F.borders.forEach(function (b) { trace(b, 1); });
    if (this.kind.track) trace(this.kind.track(), 2);
  };

  // Text the sky keeps clear of, padded, in the canvas's coordinates.
  Sky.prototype.measureClear = function () {
    var origin = this.box.getBoundingClientRect(), fadePx = this.w < 640 ? 30 : 70;
    var rects = Array.prototype.map.call(this.box.querySelectorAll('[data-sky-clear]'), function (el) {
      var r = el.getBoundingClientRect(), pad = 12, cs = getComputedStyle(el);
      if (!r.width || cs.visibility === 'hidden' || +cs.opacity < 0.05) return null;
      return { left: r.left - origin.left - pad, right: r.right - origin.left + pad, top: r.top - origin.top - pad, bottom: r.bottom - origin.top + pad };
    }).filter(Boolean);
    for (var q = 0; q < this.clear.length; q++) {
      var x = this.x[q], y = this.y[q], c = 0;
      for (var r = 0; r < rects.length; r++) {
        var R = rects[r], dx = Math.max(R.left - x, 0, x - R.right), dy = Math.max(R.top - y, 0, y - R.bottom);
        c = Math.max(c, 1 - clamp(Math.hypot(dx, dy) / fadePx));
      }
      this.clear[q] = c;
    }
  };

  // A static field over every cell, for prepare().
  Sky.prototype.map = function (fn) {
    var out = new Float32Array(this.lat.length);
    for (var q = 0; q < out.length; q++) out[q] = fn(this.lat[q], this.lon[q]);
    return out;
  };

  // Moisture left by the pointer: a little everywhere it moves, more where it rests, a burst on a click.
  Sky.prototype.deposit = function (px, py, amount, radius) {
    var ci = px / this.cell, cj = py / this.cell, r = Math.ceil(radius * 2);
    for (var j = Math.max(0, Math.floor(cj - r)); j <= Math.min(this.ny - 1, Math.ceil(cj + r)); j++) {
      for (var i = Math.max(0, Math.floor(ci - r)); i <= Math.min(this.nx - 1, Math.ceil(ci + r)); i++) {
        var q = j * this.nx + i, g = Math.exp(-((i - ci) * (i - ci) + (j - cj) * (j - cj)) / (2 * radius * radius));
        this.inf[q] = Math.min(1.7, this.inf[q] + amount * g * (1 - this.clear[q]));
      }
    }
  };
  // A downpour everywhere at once.
  Sky.prototype.downpour = function () {
    for (var b = 0; b < 26; b++) this.deposit(Math.random() * this.w, Math.random() * this.h, 1.2 + Math.random() * 0.6, (2 + Math.random() * 3) * 14 / this.cell);
  };

  Sky.prototype.step = function (t, dt) {
    var k = this.kind, n = this.d.length;
    if (k.frame) k.frame(this, t, dt);
    if (k.interactive) {
      var decay = Math.pow(0.6, dt);
      for (var q = 0; q < n; q++) this.inf[q] *= decay;
      if (this.pointer && k.trail) this.deposit(this.pointer.x, this.pointer.y, 1.6 * dt, 3 * 14 / this.cell);
    }
    // Two layers of cloud texture: low, lumpy cloud drifting east and slowly changing shape, and
    // faster high streaks above it. Texture is measured in screen distance, so a coarse grid
    // shows the same clouds, only blockier.
    var tex = k.texture, sc = this.cell / 14;
    for (var p = 0; p < n; p++) {
      var v = k.cell(this, p, t), cx = this.cx[p] * sc, cy = this.cy[p] * sc;
      var low = noise(cx / 7 - t * 0.35, cy / 7 + t * 0.05, t * 0.1);
      var high = noise(cx / 16 - t * 0.9, cy / 3.5, t * 0.05);
      var c = Math.max(v[0], this.bank[p]) + tex * (low - 0.5) + 0.12 * (high - 0.5);
      var clear = this.clear[p], inf = this.inf[p];
      this.d[p] = c - 1.2 * clear + 0.85 * Math.min(inf, 1.1);
      this.s[p] = Math.max(v[1] * (1 - clear), (inf - 0.55) * 1.15);
      this.sv[p] = Math.max(v[1], (inf - 0.55) * 1.15);
    }
    this.paint();
    this.placeLabels();
    if (k.after) k.after(this);
  };

  Sky.prototype.paint = function () {
    // On a coarse grid each cell stands alone: no checkerboard, no dotted lines, as a model sees it.
    var cols = this.cols, rows = this.rows, nx = this.nx, ny = this.ny, data = this.img.data, map = this.kind.map, coarse = this.cell >= 30;
    for (var py = 0; py < rows; py++) {
      for (var px = 0; px < cols; px++) {
        var cx = px >> 1, cy = py >> 1, q = cy * nx + cx, d = this.d[q], odd = coarse ? 0 : (px + py) & 1;
        var level = 0;
        while (level < 4 && d > STEPS[level]) level++;
        // Only right at a step does a fine checkerboard mix the two tones.
        for (var s = 0; s < 4; s++) {
          if (!coarse && Math.abs(d - STEPS[s]) < 0.03) { level = odd ? s + 1 : s; break; }
        }
        var st = this.s[q];
        if (level >= 2 && st > STORM - 0.03) level = st > GOLD ? 6 : st > STORM + 0.03 ? 5 : (odd ? 5 : level);
        var c = TONES[level];
        if (map && level < 2) {
          // The map shows through clear and thin cloud; it fades into the page around the text.
          var clear = this.clear[q], corner = (px & 1) === 0 && (py & 1) === 0, diag = (px & 1) === (py & 1);
          if (clear > 0.55 || (clear > 0.3 && odd)) c = level ? c : MAP.paper;
          else {
            if (level === 0 && coarse) c = this.land[q] ? MAP.land : MAP.sea;
            else if (level === 0) {
              var line = this.line[q];
              if (line === 2 && diag) c = MAP.track;
              else if (this.coast[q]) c = MAP.coast;
              else if (line === 1 && corner && ((cx + cy) & 1)) c = MAP.border;
              else c = this.land[q] ? MAP.land : MAP.sea;
            }
            // Isobars every 2 hPa, as dotted pixel lines.
            if (this.kind.isobars && !coarse && corner && cx < nx - 1 && cy < ny - 1) {
              var b0 = Math.floor(this.pr[q] / 2);
              if (b0 !== Math.floor(this.pr[q + 1] / 2) || b0 !== Math.floor(this.pr[q + nx] / 2)) c = MAP.iso;
            }
          }
        }
        var o = (py * cols + px) * 4;
        data[o] = c[0];
        data[o + 1] = c[1];
        data[o + 2] = c[2];
        data[o + 3] = 255;
      }
    }
    if (this.kind.overlay) this.kind.overlay(this, data, cols, rows);
    this.ctx.putImageData(this.img, 0, 0);
  };

  // Switch what a sky shows, or its grid, dissolving the old picture away in blocks.
  Sky.prototype.dissolve = function (change) {
    var old = document.createElement('canvas'), w = this.w, h = this.h, block = Math.max(16, this.cell);
    old.className = 'sky-dissolve';
    old.setAttribute('aria-hidden', 'true');
    old.width = this.canvas.width;
    old.height = this.canvas.height;
    old.style.width = this.canvas.style.width;
    old.style.height = this.canvas.style.height;
    old.getContext('2d').drawImage(this.canvas, 0, 0);
    this.box.insertBefore(old, this.canvas.nextSibling);
    change();
    if (still) { old.remove(); return; }
    // The old picture is a small canvas scaled up, so clear it in its own pixels.
    var scale = old.width / parseFloat(old.style.width), octx = old.getContext('2d'), order = [];
    for (var y = 0; y < h; y += block) for (var x = 0; x < w; x += block) order.push([x, y]);
    for (var i = order.length - 1; i > 0; i--) { var r = Math.floor(Math.random() * (i + 1)), tmp = order[i]; order[i] = order[r]; order[r] = tmp; }
    var per = Math.ceil(order.length / 18), idx = 0;
    (function tick() {
      for (var k = 0; k < per && idx < order.length; k++, idx++) {
        octx.clearRect(Math.floor(order[idx][0] * scale), Math.floor(order[idx][1] * scale), Math.ceil(block * scale) + 1, Math.ceil(block * scale) + 1);
      }
      if (idx < order.length) requestAnimationFrame(tick); else old.remove();
    })();
  };

  /* ---------- All the skies on the page ---------- */

  var skies = Array.prototype.map.call(document.querySelectorAll('canvas[data-sky]'), function (c) { return new Sky(c); })
    .filter(function (s) { return s.kind; });
  if (!skies.length) return;

  var paused = storedPause(), still = reduceMotion || paused, running = false, start = performance.now();
  var flood = skies.filter(function (s) { return s.kind.map; })[0];
  var floodSection = flood && flood.canvas.closest('[data-flood]');

  // The readout beside the flood map: the time, the rain so far at Watson, and an hourly bar chart.
  var R = {
    clock: document.querySelector('[data-flood-clock]'),
    total: document.querySelector('[data-flood-total]'),
    fill: document.querySelector('[data-flood-fill]'),
    hyeto: document.querySelector('[data-flood-hyeto]'),
    scrub: document.querySelector('[data-flood-scrub]'),
    compare: document.querySelector('[data-flood-compare]'),
    left: document.querySelector('[data-flood-left]'),
    right: document.querySelector('[data-flood-right]'),
    scale: document.querySelector('[data-scale-bar]'),
    scaleLabel: document.querySelector('[data-scale-label]')
  };
  function timeLabel(f) {
    var hours = Math.min(HOURS - 1, Math.floor(f * HOURS)), day = 11 + Math.floor(hours / 24), hh = hours % 24;
    return day + ' Aug 2016 · ' + (hh < 10 ? '0' : '') + hh + ':00 CDT';
  }
  function readout() {
    if (!flood) return;
    var f = flood.timeF, factor = climateFactor(flood.climateNow), total = WATSON_TOTAL * factor * accumulated(f);
    if (R.clock) R.clock.textContent = timeLabel(f);
    if (R.total) R.total.textContent = total.toFixed(1);
    if (R.fill) R.fill.style.height = (100 * total / (WATSON_TOTAL * climateFactor(2))).toFixed(1) + '%';
    if (R.hyeto) drawHyeto(R.hyeto, f, factor);
    if (R.scrub) {
      R.scrub.setAttribute('aria-valuenow', Math.round(f * HOURS));
      R.scrub.setAttribute('aria-valuetext', timeLabel(f) + ', ' + total.toFixed(1) + ' in at Watson');
    }
    if (R.compare) {
      R.compare.hidden = !flood.split;
      if (R.left) R.left.textContent = (WATSON_TOTAL * climateFactor(-1) * accumulated(f)).toFixed(1);
      if (R.right) R.right.textContent = (WATSON_TOTAL * climateFactor(2) * accumulated(f)).toFixed(1);
    }
    if (probe.at) updateProbe();
  }
  // 72 one-hour bars, coloured like the map: blue, purple for heavy hours, gold for the heaviest,
  // with a playhead at the current hour.
  function drawHyeto(cv, f, factor) {
    var bw = 3, gap = 1, hgt = 40;
    if (cv.width !== HOURS * (bw + gap)) { cv.width = HOURS * (bw + gap); cv.height = hgt; }
    var ctx = cv.getContext('2d'), peak = WATSON_TOTAL * (accumulated(0.42) - accumulated(0.42 - 1 / HOURS)) * climateFactor(2);
    ctx.clearRect(0, 0, cv.width, hgt);
    for (var i = 0; i < HOURS; i++) {
      var amt = WATSON_TOTAL * factor * (accumulated((i + 1) / HOURS) - accumulated(i / HOURS)), rel = amt / peak;
      var hBar = Math.max(1, Math.round(hgt * rel)), past = i / HOURS < f;
      ctx.fillStyle = !past ? '#dcdfe2' : rel > 0.82 ? '#f1c33a' : rel > 0.6 ? '#461d7c' : '#5e9ad0';
      ctx.fillRect(i * (bw + gap), hgt - hBar, bw, hBar);
    }
    ctx.fillStyle = '#13151d';
    ctx.fillRect(Math.min(cv.width - 2, Math.round(f * cv.width)), 0, 2, hgt);
  }
  // The scale bar follows the grid: always 100 km long.
  function drawScale() {
    if (!flood || !R.scale || !flood.kmPerPx) return;
    R.scale.style.width = Math.round(100 / flood.kmPerPx) + 'px';
    if (R.scaleLabel) R.scaleLabel.textContent = '100 km · grid ' + flood.km + ' km';
  }

  /* ---------- The probe: one grid cell and what it holds ---------- */

  var probe = { at: null, box: null, tag: null };
  var PEAK_HOURLY = WATSON_TOTAL * (accumulated(0.42) - accumulated(0.42 - 1 / HOURS));
  var CLOUD_NAMES = ['clear', 'thin cloud', 'cloud', 'thick cloud', 'deep cloud'];
  function showProbe(x, y) {
    if (!flood) return;
    if (!probe.box) {
      probe.box = document.createElement('div');
      probe.box.className = 'probe';
      probe.box.setAttribute('aria-hidden', 'true');
      probe.tag = document.createElement('div');
      probe.tag.className = 'probe-tag';
      probe.tag.setAttribute('aria-hidden', 'true');
      flood.box.appendChild(probe.box);
      flood.box.appendChild(probe.tag);
    }
    probe.at = { x: x, y: y };
    updateProbe();
  }
  function hideProbe() {
    probe.at = null;
    if (probe.box) { probe.box.hidden = true; probe.tag.hidden = true; }
  }
  function updateProbe() {
    var s = flood, ci = Math.floor(probe.at.x / s.cell), cj = Math.floor(probe.at.y / s.cell);
    if (ci < 0 || cj < 0 || ci >= s.nx || cj >= s.ny) { hideProbe(); return; }
    var q = cj * s.nx + ci, lat = s.lat[q], lon = s.lon[q], level = 0, d = s.d[q];
    if (s.clear[q] > 0.3) { probe.box.hidden = true; probe.tag.hidden = true; return; }
    while (level < 4 && d > STEPS[level]) level++;
    var inH = Math.max(0, s.sv[q]) * PEAK_HOURLY / 1.1;
    var sky = s.sv[q] > GOLD ? 'heaviest rain' : s.sv[q] > STORM ? 'heavy rain' : CLOUD_NAMES[level];
    probe.box.hidden = false;
    probe.tag.hidden = false;
    probe.box.style.cssText = 'left:' + ci * s.cell + 'px;top:' + cj * s.cell + 'px;width:' + s.cell + 'px;height:' + s.cell + 'px';
    probe.tag.innerHTML = '<b>' + Math.abs(lat).toFixed(2) + '°N ' + Math.abs(lon).toFixed(2) + '°W</b>' +
      '<span>' + s.km + ' km cell · ' + (s.land[q] ? 'land' : 'sea') + (s.split ? (ci * s.cell < s.splitX ? ' · 1950s' : ' · +2 °C') : '') + '</span>' +
      '<span>rain ≈ ' + inH.toFixed(2) + ' in/h · ' + sky + '</span>' +
      '<span>' + Math.round(s.pr[q]) + ' hPa</span>';
    var tx = (ci + 1) * s.cell + 10, ty = cj * s.cell;
    if (tx + 230 > s.w) tx = ci * s.cell - 240;
    // On a phone the readout panel fills the bottom, so the tag goes above the cell.
    if (s.w < 640) { tx = Math.min(s.w - 234, Math.max(4, ci * s.cell - 100)); ty = cj * s.cell - 104; }
    probe.tag.style.left = Math.max(4, tx) + 'px';
    probe.tag.style.top = Math.min(s.h - 110, Math.max(70, ty)) + 'px';
  }

  // Labels pinned to the map follow it when the grid or the window changes, and step aside for text.
  function placeLabels() {
    if (!flood) return;
    function hide(el, x, y) {
      var q = Math.floor(y / flood.cell) * flood.nx + Math.floor(x / flood.cell);
      el.classList.toggle('is-off', x < 0 || y < 0 || x > flood.w || y > flood.h || (flood.clear[q] || 0) > 0.25);
    }
    Array.prototype.forEach.call(flood.box.querySelectorAll('[data-at]'), function (el) {
      var ll = el.getAttribute('data-at').split(',').map(Number), p = flood.V.xy(ll[0], ll[1]);
      el.style.transform = 'translate(' + p[0].toFixed(0) + 'px,' + p[1].toFixed(0) + 'px)';
      hide(el, p[0], p[1]);
    });
    var low = flood.box.querySelector('[data-low]');
    if (low) {
      var lp = flood.V.xy(F.low[0], F.low[1] - flood.shift);
      low.style.transform = 'translate(' + lp[0].toFixed(0) + 'px,' + lp[1].toFixed(0) + 'px)';
      hide(low, lp[0], lp[1]);
    }
  }

  function frame(now) {
    if (!running) return;
    var t = (now - start) / 1000;
    skies.forEach(function (s) {
      if (!s.visible) return;
      var interval = 1 / s.kind.fps;
      if (t - s.last < interval) return;
      var dt = Math.min(0.25, s.last ? t - s.last : interval);
      s.last = t;
      s.step(t, dt);
      if (s === flood) { readout(); placeLabels(); }
    });
    requestAnimationFrame(frame);
  }

  function run() {
    var go = !still && !document.hidden && skies.some(function (s) { return s.visible; });
    if (go && !running) { running = true; requestAnimationFrame(frame); }
    else if (!go) running = false;
  }

  // A still frame: the flood at the height of the rain, the research scenes fully formed.
  function drawStill() {
    skies.forEach(function (s) {
      if (s === flood && s.autoplay) s.timeF = 0.45;
      if (s === flood) { s.climateNow = s.climateTarget; }
      if (s.name === 'rain') s.accum = 1;
      if (s.name === 'ensemble') s.lead = 1;
      if (s.name === 'ida' && s.kind.frame && s.cLat == null) s.kind.frame(s, 0, 0);
      s.step(LOOP * 0.45, 0);
    });
    readout();
    placeLabels();
  }

  function redraw() {
    drawScale();
    if (still) { drawStill(); return; }
    var t = (performance.now() - start) / 1000;
    skies.forEach(function (s) { s.step(t, 0); });
    readout();
    placeLabels();
  }

  function setupAll(force) {
    var changed = false;
    skies.forEach(function (s) { if (s.setup(force)) changed = true; });
    if (changed) redraw();
  }
  setupAll(true);
  run();

  var pending = false;
  function schedule() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(function () { pending = false; setupAll(false); });
  }
  if ('ResizeObserver' in window) {
    var ro = new ResizeObserver(schedule);
    skies.forEach(function (s) { ro.observe(s.box); });
  } else {
    window.addEventListener('resize', schedule);
  }
  // Text positions settle once the web fonts arrive.
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { setupAll(true); });

  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        skies.forEach(function (s) { if (s.box === entry.target) s.visible = entry.isIntersecting; });
      });
      run();
    });
    skies.forEach(function (s) { io.observe(s.box); });
  }
  document.addEventListener('visibilitychange', run);

  /* ---------- Pointer: moisture on the map and the footer ---------- */

  var UI = 'a, button, .hud, .map-key, .story, .title-block, .split';
  skies.forEach(function (s) {
    if (!s.kind.interactive) return;
    function local(e) { var r = s.box.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
    s.box.addEventListener('pointermove', function (e) {
      var overUI = !!e.target.closest(UI);
      if (s === flood) {
        // A mouse over the map probes the cell under it.
        if (e.pointerType === 'mouse') { if (overUI) hideProbe(); else { var pp = local(e); showProbe(pp.x, pp.y); } }
        return;
      }
      if (still || overUI) { s.pointer = null; return; }
      var p = local(e), prev = s.pointer;
      if (prev) s.deposit(p.x, p.y, Math.min(0.5, Math.hypot(p.x - prev.x, p.y - prev.y) / 220), 2.2 * 14 / s.cell);
      s.pointer = p;
    });
    s.box.addEventListener('pointerleave', function () { s.pointer = null; if (s === flood) hideProbe(); });
    s.box.addEventListener('pointerdown', function (e) {
      if (e.target.closest(UI + ', [data-downpour]')) return;
      var p = local(e);
      // On a touch screen a tap probes; with a mouse a click starts a storm.
      if (s === flood && e.pointerType !== 'mouse') { showProbe(p.x, p.y); return; }
      if (still) return;
      s.deposit(p.x, p.y, 1.9, 4 * 14 / s.cell);
    });
  });

  /* ---------- The flood section: scroll moves time, buttons change the grid and the climate ---------- */

  if (flood && floodSection) {
    var steps = Array.prototype.slice.call(floodSection.querySelectorAll('[data-step]'));
    var lastEnter = -1, measureQueued = false;
    // Scroll position of the section for a given replay time, and back: scroll stays the one source of time.
    var ENTER = 0.1, RUN = 0.85;
    function scrollForTime(f) {
      var top = floodSection.getBoundingClientRect().top + window.scrollY, span = floodSection.offsetHeight - window.innerHeight;
      return top + span * (ENTER + RUN * clamp(f));
    }
    var onScroll = function () {
      var r = floodSection.getBoundingClientRect(), span = r.height - window.innerHeight;
      var p = span > 0 ? clamp(-r.top / span) : 0;
      // The first stretch of scrolling folds the title away; the rest moves time through the flood.
      var enter = clamp(p / ENTER), timeP = clamp((p - ENTER) / RUN);
      floodSection.style.setProperty('--enter', enter.toFixed(3));
      flood.autoplay = p < 0.02;
      if (!flood.autoplay) flood.timeTarget = timeP;
      // Each story card covers its own hours of the replay, so the words match the clock.
      var hour = timeP * HOURS;
      steps.forEach(function (el) {
        var from = +el.getAttribute('data-from'), to = +el.getAttribute('data-to');
        el.classList.toggle('is-active', p >= ENTER && hour >= from && (hour < to || (to >= HOURS && hour <= HOURS)));
      });
      floodSection.classList.toggle('is-entered', p >= 0.1);
      // Re-measure the clear area while the title folds, at most once a frame.
      if (Math.abs(enter - lastEnter) > 0.001 && !measureQueued) {
        measureQueued = true;
        requestAnimationFrame(function () {
          measureQueued = false;
          lastEnter = enter;
          flood.measureClear();
          if (still) drawStill();
        });
      }
      if (still && !flood.autoplay) { flood.timeF = timeP; flood.step(LOOP * 0.45, 0); readout(); placeLabels(); }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    var segs = function (attr, apply) {
      var btns = Array.prototype.slice.call(floodSection.querySelectorAll('[' + attr + ']'));
      btns.forEach(function (btn) {
        btn.addEventListener('click', function () {
          btns.forEach(function (b) { b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'); });
          apply(parseFloat(btn.getAttribute(attr)));
        });
      });
    };
    segs('data-grid-km', function (km) {
      flood.dissolve(function () {
        flood.km = km;
        flood.setup(true);
        drawScale();
        placeSplit();
        if (still) drawStill(); else { flood.step((performance.now() - start) / 1000, 0); readout(); placeLabels(); }
      });
    });
    // Climate: one of three, or split the map between the 1950s and +2 °C.
    var splitEl = floodSection.querySelector('[data-split]'), handle = splitEl && splitEl.querySelector('[data-split-handle]');
    function placeSplit() {
      if (!splitEl) return;
      splitEl.hidden = !flood.split;
      splitEl.style.left = Math.round(flood.splitX) + 'px';
      if (handle) handle.setAttribute('aria-valuenow', Math.round(flood.splitFrac * 100));
    }
    segs('data-climate', function (dT) {
      if (isNaN(dT)) {
        flood.split = true;
        flood.climateTarget = 0;
        // Start the divider through the storm.
        var c = flood.V.xy(F.home[0], F.home[1] - flood.shift);
        flood.splitFrac = Math.min(0.7, Math.max(0.3, c[0] / flood.w));
        flood.splitX = flood.splitFrac * flood.w;
      } else {
        flood.split = false;
        flood.climateTarget = dT;
      }
      placeSplit();
      if (still) drawStill();
    });
    if (handle) {
      var moveSplit = function (x) {
        flood.splitFrac = Math.min(0.92, Math.max(0.08, x / flood.w));
        flood.splitX = flood.splitFrac * flood.w;
        placeSplit();
        if (still) drawStill();
      };
      handle.addEventListener('pointerdown', function (e) {
        handle.setPointerCapture(e.pointerId);
        e.preventDefault();
      });
      handle.addEventListener('pointermove', function (e) {
        if (!handle.hasPointerCapture(e.pointerId)) return;
        moveSplit(e.clientX - flood.box.getBoundingClientRect().left);
      });
      handle.addEventListener('keydown', function (e) {
        var d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (!d) return;
        e.preventDefault();
        moveSplit(flood.splitX + d * (e.shiftKey ? 80 : 20));
      });
      window.addEventListener('resize', function () { flood.splitX = flood.splitFrac * flood.w; placeSplit(); });
    }

    // The hourly rain bars scrub time: drag across them, or use the arrow keys.
    if (R.scrub) {
      var scrubTo = function (f) { window.scrollTo(0, scrollForTime(f)); };
      var fromPointer = function (e) {
        var r = R.scrub.getBoundingClientRect();
        scrubTo((e.clientX - r.left) / r.width);
      };
      R.scrub.addEventListener('pointerdown', function (e) { R.scrub.setPointerCapture(e.pointerId); fromPointer(e); e.preventDefault(); });
      R.scrub.addEventListener('pointermove', function (e) { if (R.scrub.hasPointerCapture(e.pointerId)) fromPointer(e); });
      R.scrub.addEventListener('keydown', function (e) {
        var hours = Math.round(flood.timeTarget * HOURS), step = e.shiftKey ? 6 : 1, to = null;
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') to = hours + step;
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') to = hours - step;
        else if (e.key === 'Home') to = 0;
        else if (e.key === 'End') to = HOURS;
        if (to === null) return;
        e.preventDefault();
        scrubTo(Math.max(0, Math.min(HOURS, to)) / HOURS);
      });
    }
    Array.prototype.forEach.call(floodSection.querySelectorAll('[data-downpour]'), function (el) {
      el.addEventListener('click', function () { if (!still) flood.downpour(); });
    });
  }

  /* ---------- The research stage: tabs switch the scene ---------- */

  Array.prototype.forEach.call(document.querySelectorAll('[data-stage]'), function (stage) {
    var sky = skies.filter(function (s) { return stage.contains(s.canvas); })[0];
    if (!sky) return;
    var tabs = Array.prototype.slice.call(stage.querySelectorAll('[data-stage-tab]'));
    var panels = Array.prototype.slice.call(stage.querySelectorAll('[data-stage-panel]'));
    function show(name, focus) {
      tabs.forEach(function (t) {
        var on = t.getAttribute('data-stage-tab') === name;
        t.setAttribute('aria-selected', on ? 'true' : 'false');
        t.tabIndex = on ? 0 : -1;
        if (on && focus) t.focus();
      });
      panels.forEach(function (p) { p.hidden = p.getAttribute('data-stage-panel') !== name; });
      if (sky.name === name) return;
      sky.dissolve(function () {
        sky.name = name;
        sky.kind = KINDS[name];
        sky.setup(true);
        if (sky.kind.enter) sky.kind.enter(sky);
        if (still) drawStill(); else sky.step((performance.now() - start) / 1000, 0);
      });
    }
    // Each scene's own control.
    var idaTime = stage.querySelector('[data-ida-time]');
    if (idaTime) idaTime.addEventListener('input', function () {
      sky.idaT = parseFloat(idaTime.value);
      sky.idaHold = performance.now() + 6000;
      if (still) drawStill();
    });
    var jetShift = stage.querySelector('[data-jet-shift]');
    if (jetShift) jetShift.addEventListener('input', function () {
      sky.off = parseFloat(jetShift.value);
      sky.jetHold = performance.now() + 6000;
      if (still) drawStill();
    });
    var memberBtns = Array.prototype.slice.call(stage.querySelectorAll('[data-member-count]'));
    memberBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        memberBtns.forEach(function (b) { b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'); });
        sky.dissolve(function () {
          sky.memberCount = parseInt(btn.getAttribute('data-member-count'), 10);
          sky.kind.prepare(sky);
          if (still) drawStill(); else sky.step((performance.now() - start) / 1000, 0);
        });
      });
    });
    Array.prototype.forEach.call(stage.querySelectorAll('[data-rain-replay]'), function (btn) {
      btn.addEventListener('click', function () { sky.accum = 0; if (still) { sky.accum = 1; drawStill(); } });
    });

    tabs.forEach(function (t, i) {
      t.addEventListener('click', function () { show(t.getAttribute('data-stage-tab')); });
      t.addEventListener('keydown', function (e) {
        var d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (!d) return;
        e.preventDefault();
        show(tabs[(i + d + tabs.length) % tabs.length].getAttribute('data-stage-tab'), true);
      });
    });
  });

  /* ---------- Fig. 2 on the research page: the low-level jet's strength ---------- */

  skies.forEach(function (s) {
    if (s.name !== 'llj') return;
    var input = s.root.querySelector('[data-llj]'), out = s.root.querySelector('[data-llj-readout]');
    if (!input) return;
    function apply(e) {
      s.llj = parseFloat(input.value);
      var ms = Math.round(8 + 17 * s.llj), core = 0.22 + 1.02 * s.llj;
      var rain = core < 0.5 ? 'moderate' : core < 0.82 ? 'heavy' : 'extreme';
      if (out) out.innerHTML = '<b>' + ms + ' m/s</b><span>Southerly jet near 850 hPa · rain behind the coast: ' + rain + '</span>';
      if (e && still) drawStill();
    }
    input.addEventListener('input', apply);
    apply();
  });

  /* ---------- One button pauses everything; the choice is remembered ---------- */

  var toggles = Array.prototype.slice.call(document.querySelectorAll('[data-sky-toggle]'));
  function showPaused(p) {
    toggles.forEach(function (btn) {
      btn.setAttribute('aria-pressed', p ? 'true' : 'false');
      var label = btn.querySelector('.label');
      if (label) label.textContent = p ? 'Resume motion' : 'Pause motion';
    });
  }
  if (reduceMotion) {
    toggles.forEach(function (btn) { btn.hidden = true; });
    drawStill();
  } else {
    showPaused(paused);
    if (paused) drawStill();
    toggles.forEach(function (btn) {
      btn.addEventListener('click', function () {
        paused = btn.getAttribute('aria-pressed') !== 'true';
        still = paused;
        try { localStorage.setItem(PAUSE_KEY, paused ? '1' : '0'); } catch (e) { /* private mode */ }
        showPaused(paused);
        if (paused) drawStill();
        run();
      });
    });
  }
})();
