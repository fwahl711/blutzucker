/* render.js: a canvas 2D painter's-algorithm renderer.
 *
 * There is no z-buffer and no 3D library. Everything with a footprint on the
 * ground goes into one list, that list is sorted by x + y (distance from the
 * camera in this projection), and it is painted back to front.
 *
 * Layers, in order: sky, ground, the glucose chart painted on the ground,
 * district washes, roads, THE SORTED PASS, overlays, then screen-space labels.
 */
(function (global) {
  'use strict';

  var Iso = global.Iso, World = global.World, Sim = global.Sim, Body = global.Body;
  var P = Iso.project;

  var cam = null, ctx = null, t = 0;
  var labels = [];
  var showLabels = true;
  var C = World.palette;

  var FACE_ANG = Math.atan2(Iso.TH, Iso.TW);
  var FACE_U = Math.hypot(Iso.TW, Iso.TH);

  function body() { return Sim.state.body; }

  /* ------------------------------------------------------------------ sky */

  function drawSky(w, h) {
    var g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#f3efee');
    g.addColorStop(0.55, '#efebe8');
    g.addColorStop(1, '#e6e3dd');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  /* --------------------------------------------------------------- ground */

  function plate(inset, z) {
    return [
      P(inset, inset, z), P(World.GW - inset, inset, z),
      P(World.GW - inset, World.GH - inset, z), P(inset, World.GH - inset, z)
    ];
  }

  var GRASS = ['#8aa96a', '#93b073', '#83a463', '#9ab77c'];

  function drawGround() {
    ctx.fillStyle = 'rgba(120,124,110,0.30)';
    Iso.poly(ctx, plate(-0.9, -0.35));
    ctx.fillStyle = '#93b073';
    Iso.poly(ctx, plate(0, 0));
    for (var gx = 1; gx < World.GW; gx += 2) {
      for (var gy = 1; gy < World.GH; gy += 2) {
        var n = Iso.hash2(gx, gy, 17);
        if (n < 0.45) continue;
        ctx.fillStyle = GRASS[(n * 4) | 0];
        Iso.disc(ctx, gx + n, gy + (1 - n), 0, 0.7 + n * 0.5);
      }
    }
    ctx.strokeStyle = 'rgba(74,69,64,0.28)';
    ctx.lineWidth = 1.4;
    Iso.polyLine(ctx, plate(0, 0), true);
  }

  /* ------------------------------------------------------- the glucose fence
     The run's curve as a row of columns, one per lap the heart has closed. The
     wall behind them is drawn first in the sorted pass (its key is its far
     end), and each column sorts on its own position. */

  function wallPt(tMin, G) { return P(World.chartX(tMin), World.chart.wallY, World.chartZ(G)); }

  function drawChartFloor() {
    var ch = World.chart, x1 = World.chartX(ch.tMax);
    ctx.fillStyle = '#e9e3d6';
    Iso.poly(ctx, [P(ch.x0 - 1, ch.wallY - 0.4, 0.01), P(x1 + 1, ch.wallY - 0.4, 0.01),
                   P(x1 + 1, ch.y + 1.0, 0.01), P(ch.x0 - 1, ch.y + 1.0, 0.01)]);
  }

  function bandQuad(g0, g1, tMax) {
    return [wallPt(0, g0), wallPt(tMax, g0), wallPt(tMax, g1), wallPt(0, g1)];
  }

  function drawChartWall() {
    var ch = World.chart, s = Sim.state;
    /* the wall itself, facing the camera (+y side) */
    ctx.fillStyle = 'rgba(250,247,240,0.92)';
    Iso.poly(ctx, bandQuad(0, ch.gMax, ch.tMax));
    ctx.fillStyle = 'rgba(95,138,82,0.24)';
    Iso.poly(ctx, bandQuad(70, 140, ch.tMax));
    ctx.fillStyle = 'rgba(139,95,150,0.12)';
    Iso.poly(ctx, bandQuad(0, 70, ch.tMax));
    ctx.strokeStyle = 'rgba(74,69,64,0.4)';
    ctx.lineWidth = 1;
    Iso.polyLine(ctx, bandQuad(0, ch.gMax, ch.tMax), true);
    for (var hr = 1; hr < 4; hr++) Iso.polyLine(ctx, [wallPt(hr * 60, 0), wallPt(hr * 60, ch.gMax)]);
    ctx.setLineDash([6, 5]);
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = Iso.rgba(C.teal, 0.9);
    Iso.polyLine(ctx, [wallPt(0, 180), wallPt(ch.tMax, 180)]);
    ctx.setLineDash([]);

    /* the healthy reference, drawn on the wall behind the columns */
    if (s.reference && s.preset !== 'healthy') {
      ctx.strokeStyle = 'rgba(74,69,64,0.6)';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 5]);
      Iso.polyLine(ctx, s.reference.map(function (h) { return wallPt(h.t, h.G); }));
      ctx.setLineDash([]);
    }

    ctx.font = '600 12px ui-monospace, Menlo, Consolas, monospace';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'right';
    [70, 140, 180, 250].forEach(function (g) {
      var q = wallPt(0, g);
      ctx.fillStyle = g === 180 ? Iso.rgba(C.teal, 1) : 'rgba(60,54,46,0.75)';
      ctx.fillText(String(g), q.x - 6, q.y);
    });
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(60,54,46,0.75)';
    for (hr = 0; hr <= 4; hr++) {
      var q2 = P(World.chartX(hr * 60), ch.y + 1.3, 0);
      ctx.fillText(hr + ' h', q2.x, q2.y);
    }
    ctx.font = 'italic 14px "Iowan Old Style", Palatino, Georgia, serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    var cap = wallPt(0, ch.gMax);
    ctx.fillText('Glukose in mg/dL, eine Säule pro Runde', cap.x + 4, cap.y - 4);
  }

  function drawColumn(h) {
    var ch = World.chart, b = body();
    var x = World.chartX(h.t), zt = World.chartZ(h.G);
    var isNow = b && h === b.history[b.history.length - 1];
    Iso.box(ctx, { x: x - 0.32, y: ch.y - 0.32, z: 0, w: 0.64, d: 0.64, h: Math.max(0.05, zt),
      color: gColor(h.G), edge: isNow ? 'rgba(60,40,36,0.8)' : undefined, edgeWidth: isNow ? 2 : 1 });
  }

  function drawZones(activeId) {
    for (var i = 0; i < World.districts.length; i++) {
      var d = World.districts[i];
      var on = d.id === activeId;
      ctx.fillStyle = Iso.rgba(d.color, on ? 0.16 : 0.055);
      Iso.disc(ctx, d.x, d.y, 0.01, d.r);
      if (on) {
        ctx.strokeStyle = Iso.rgba(d.color, 0.5);
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        var p = P(d.x, d.y, 0.01);
        ctx.ellipse(p.x, p.y, d.r * Iso.TW * 1.41421, d.r * Iso.TH * 1.41421, 0, 0, 6.2832);
        ctx.stroke();
      }
    }
  }

  /* ---------------------------------------------------------------- roads */

  function roadQuad(a, b, width, dz) {
    var dx = b.x - a.x, dy = b.y - a.y;
    var len = Math.hypot(dx, dy) || 1;
    var nx = -dy / len * width / 2, ny = dx / len * width / 2;
    var za = (a.z || 0) + (dz || 0), zb = (b.z || 0) + (dz || 0);
    Iso.poly(ctx, [
      P(a.x + nx, a.y + ny, za), P(b.x + nx, b.y + ny, zb),
      P(b.x - nx, b.y - ny, zb), P(a.x - nx, a.y - ny, za)
    ]);
  }

  function drawRoute(route, opts) {
    var width = opts.width, i, s;
    ctx.fillStyle = opts.shoulder || C.road;
    for (i = 0; i < route.segs.length; i++) {
      s = route.segs[i];
      roadQuad(s.a, s.b, width + 0.5, 0);
      Iso.disc(ctx, s.a.x, s.a.y, 0, (width + 0.5) / 2);
    }
    var last = route.pts[route.pts.length - 1];
    Iso.disc(ctx, last.x, last.y, 0, (width + 0.5) / 2);

    ctx.fillStyle = opts.surface || C.roadTop;
    for (i = 0; i < route.segs.length; i++) {
      s = route.segs[i];
      roadQuad(s.a, s.b, width, 0.005);
      Iso.disc(ctx, s.a.x, s.a.y, 0.005, width / 2);
    }
    Iso.disc(ctx, last.x, last.y, 0.005, width / 2);

    ctx.strokeStyle = opts.dash || 'rgba(140,70,62,0.35)';
    ctx.lineWidth = 1.3;
    ctx.setLineDash([6, 7]);
    ctx.beginPath();
    for (i = 0; i < route.pts.length; i++) {
      var p = P(route.pts[i].x, route.pts[i].y, 0.01);
      if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }

  function drawRoads() {
    var b = body();
    /* The weir road is drawn faded unless glucose is over the threshold, so
       the reader can see from the map alone which way the fork will go. */
    var open = b && b.G > Body.RENAL_T;
    drawRoute(World.routes.kidney, open
      ? { width: 2.0, surface: '#cfe0dc', dash: 'rgba(63,138,134,0.6)' }
      : { width: 2.0, surface: '#e3dcd2', shoulder: '#d4ccc0', dash: 'rgba(120,110,100,0.18)' });
    drawRoute(World.routes.bypass, { width: 2.4 });
    drawRoute(World.routes.main, { width: 2.6 });
    drawRoute(World.routes.ret, { width: 2.6 });
    /* a barrier across whichever branch is closed right now */
    var bar = open ? P(46, 25.2, 0.05) : P(47.6, 23, 0.05);
    ctx.strokeStyle = 'rgba(176,71,63,0.85)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    if (open) { ctx.moveTo(bar.x - 28, bar.y - 14); ctx.lineTo(bar.x + 28, bar.y + 14); }
    else { ctx.moveTo(bar.x - 28, bar.y + 14); ctx.lineTo(bar.x + 28, bar.y - 14); }
    ctx.stroke();
  }

  /* ----------------------------------------------------------- landmarks  */

  /* A vertical window on the front of a cylinder, filled to `frac`. This is
     how every tank in the town shows a real quantity. */
  function gaugeWindow(x, y, z, h, frac, color) {
    var bot = P(x, y + 0.01, z), top = P(x, y + 0.01, z + h);
    var wpx = 7;
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.fillRect(bot.x - wpx / 2, top.y, wpx, bot.y - top.y);
    var f = Math.max(0, Math.min(1, frac));
    ctx.fillStyle = color;
    ctx.fillRect(bot.x - wpx / 2, bot.y - (bot.y - top.y) * f, wpx, (bot.y - top.y) * f);
    ctx.strokeStyle = 'rgba(74,69,64,0.45)';
    ctx.lineWidth = 1;
    ctx.strokeRect(bot.x - wpx / 2, top.y, wpx, bot.y - top.y);
  }

  function drawHeart(b) {
    var s = Sim.state;
    Iso.box(ctx, { x: b.x - 1.7, y: b.y - 1.7, z: 0, w: 3.4, d: 3.4, h: 2.2, color: '#dbb7b0',
      panels: { cols: 3, seed: 2, color: '#f0d9d4' } });
    /* Two chambers on the roof, beating. Faster while the lorry is here. */
    var rate = s.station === 'heart' ? 2.4 : 1.2;
    var beat = Math.pow(Math.max(0, Math.sin(t * rate * Math.PI)), 6);
    var r = 0.75 + beat * 0.12;
    Iso.cylinder(ctx, { x: b.x - 0.5, y: b.y - 0.1, z: 2.2, r: r, h: 1.0 + beat * 0.2, color: C.blood, ring: 0.5 });
    Iso.cylinder(ctx, { x: b.x + 0.6, y: b.y + 0.4, z: 2.2, r: r * 0.85, h: 0.8 + beat * 0.15, color: '#c2615a', ring: 0.5 });
  }

  function drawSilos(b) {
    var s = body();
    var stoG = s ? s.sto * Body.BW / 1000 : 0;
    var intG = s ? s.int * Body.BW / 1000 : 0;
    Iso.cylinder(ctx, { x: b.x, y: b.y, z: 0, r: 1.05, h: 3.4, color: '#e6d6b4', ring: 0.15 });
    gaugeWindow(b.x + 0.75, b.y + 0.75, 0.2, 3.0, stoG / 150, C.ochre);
    Iso.cylinder(ctx, { x: b.x + 2.8, y: b.y + 0.3, z: 0, r: 0.85, h: 2.6, color: '#e9dcc0', ring: 0.15 });
    gaugeWindow(b.x + 3.4, b.y + 0.9, 0.2, 2.2, intG / 50, '#d6a24e');
    /* a chute between them that runs while food is moving */
    Iso.orientedBox(ctx, { x: b.x + 1.4, y: b.y + 0.15, z: 2.0, hx: 1, hy: 0.1, len: 1.6, wid: 0.3, h: 0.25,
      color: stoG > 1 ? '#d8b26a' : '#c9bfae' });
  }

  function drawSack(i) {
    var p = World.sackPos(i);
    Iso.box(ctx, { x: p.x - 0.35, y: p.y - 0.3, z: 0, w: 0.7, d: 0.6, h: 0.5, color: i % 2 ? '#d9c39a' : '#e2cfaa' });
    Iso.box(ctx, { x: p.x - 0.18, y: p.y - 0.15, z: 0.5, w: 0.36, d: 0.3, h: 0.12, color: '#c4aa7c' });
  }

  function drawBrain(b) {
    var s = body();
    Iso.box(ctx, { x: b.x - 1.3, y: b.y - 1.3, z: 0, w: 2.6, d: 2.6, h: 4.4, color: '#c9c2df',
      windows: { cols: 3, seed: 21, color: C.violet } });
    Iso.cylinder(ctx, { x: b.x, y: b.y, z: 4.4, r: 1.15, h: 0.5, color: '#b3a9d4' });
    /* the dome glows with the fuel actually arriving: dim below ~55 mg/dL */
    var fuel = s ? Body.brainUse(s.G) : 1;
    var glow = Math.max(0, Math.min(1, (fuel - 0.6) / 0.5));
    Iso.cylinder(ctx, { x: b.x, y: b.y, z: 4.9, r: 0.95, h: 0.55, color: Iso.mix('#8a80b0', '#e9e1ff', glow), edge: false });
    var p = P(b.x, b.y, 5.5);
    ctx.fillStyle = Iso.rgba('#efe9ff', 0.35 + 0.35 * glow * (0.75 + 0.25 * Math.sin(t * 3)));
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, 30, 15, 0, 0, 6.2832);
    ctx.fill();
  }

  /* The muscle hall's doors are on its +x wall, which faces the east road.
     One door per mg/kg/min of insulin-driven uptake, out of six. */
  function drawGym(b) {
    var s = body();
    var x = b.x, y = b.y, w = 4.0, d = 4.6, h = 2.2;
    Iso.box(ctx, { x: x, y: y, z: 0, w: w, d: d, h: h, color: '#dcb6c0' });
    var open = s ? Math.round(Math.max(0, Math.min(6, s.uid))) : 1;
    var X1 = x + w;
    for (var i = 0; i < 6; i++) {
      var v0 = y + d * ((i + 0.18) / 6), v1 = y + d * ((i + 0.82) / 6);
      ctx.fillStyle = i < open ? 'rgba(82,40,52,0.78)' : 'rgba(255,245,246,0.85)';
      Iso.poly(ctx, [P(X1, v0, 1.5), P(X1, v1, 1.5), P(X1, v1, 0), P(X1, v0, 0)]);
    }
    /* saw-tooth roof, so it reads as a working hall */
    for (var k = 0; k < 3; k++) {
      Iso.gableRoof(ctx, { x: x, y: y + k * d / 3, z: h, w: w, d: d / 3, h: 0.6, color: '#b98896' });
    }
  }

  function drawWeir(b) {
    var s = Sim.state, bd = body();
    Iso.box(ctx, { x: b.x, y: b.y, z: 0, w: 1.8, d: 2.0, h: 1.4, color: '#bcd8d4',
      panels: { cols: 2, seed: 4, color: '#e2f0ee' } });
    Iso.gableRoof(ctx, { x: b.x - 0.1, y: b.y - 0.1, z: 1.4, w: 2.0, d: 2.2, h: 0.5, color: '#86b3ae' });
    /* the overflow channel to the urine tank, running only when it spills */
    var spilling = bd && bd.G > Body.RENAL_T;
    ctx.fillStyle = spilling ? 'rgba(214,190,90,0.75)' : 'rgba(150,160,150,0.35)';
    Iso.ribbon(ctx, 52.8, 28, 54.3, 28, 0.5, 0.03);
    if (spilling && s.running && !s.paused) {
      for (var i = 0; i < 3; i++) {
        var ph = (t * 0.8 + i / 3) % 1;
        ctx.fillStyle = 'rgba(214,180,60,0.9)';
        Iso.disc(ctx, 52.8 + ph * 1.5, 28, 0.05, 0.12);
      }
    }
  }

  function drawTank(b) {
    var s = body();
    Iso.cylinder(ctx, { x: b.x, y: b.y, z: 0, r: 0.8, h: 1.8, color: '#d9e4e2', ring: 0.2 });
    gaugeWindow(b.x + 0.56, b.y + 0.56, 0.15, 1.5, s ? s.urineG / 3 : 0, '#d6b84a');
  }

  function drawPen(b) {
    var s = body();
    Iso.box(ctx, { x: b.x - 2.2, y: b.y - 1.4, z: 0, w: 3.0, d: 2.2, h: 1.7, color: '#c6d3e4',
      windows: { cols: 3, seed: 8, color: C.blue } });
    /* the pen itself, lying on the roof: barrel, window, cap */
    Iso.orientedBox(ctx, { x: b.x - 0.7, y: b.y - 0.3, z: 1.7, hx: 1, hy: 0, len: 2.6, wid: 0.5, h: 0.5, color: '#4f78ad' });
    Iso.orientedBox(ctx, { x: b.x + 0.85, y: b.y - 0.3, z: 1.7, hx: 1, hy: 0, len: 0.6, wid: 0.52, h: 0.52, color: '#d6d2c8' });
    /* the two subcutaneous compartments, filled with the units still there */
    var sc1 = s ? s.sc1 : 0, sc2 = s ? s.sc2 : 0;
    Iso.cylinder(ctx, { x: b.x + 1.9, y: b.y - 0.9, z: 0, r: 0.55, h: 1.6, color: '#dde5ef' });
    gaugeWindow(b.x + 2.29, b.y - 0.51, 0.15, 1.3, sc1 / 10, C.blue);
    Iso.cylinder(ctx, { x: b.x + 1.9, y: b.y + 0.7, z: 0, r: 0.55, h: 1.6, color: '#dde5ef' });
    gaugeWindow(b.x + 2.29, b.y + 1.09, 0.15, 1.3, sc2 / 10, '#6f97c8');
  }

  function drawIslets(b) {
    var s = body(), st = Sim.state;
    Iso.box(ctx, { x: b.x - 2.6, y: b.y - 1.8, z: 0, w: 5.0, d: 2.8, h: 1.3, color: '#c3d6bb',
      panels: { cols: 5, seed: 6, color: '#e1ecdc' } });
    /* four islets on the roof; they glow with this lap's secretion */
    var sec = s ? s.secreted / 10 : 0;                 // µU/mL per minute
    var glow = Math.max(0, Math.min(1, sec / 8));
    var busy = st.station === 'pancreas';
    for (var i = 0; i < 4; i++) {
      var ix = b.x - 1.8 + i * 1.25, iy = b.y - 0.4;
      Iso.cylinder(ctx, { x: ix, y: iy, z: 1.3, r: 0.5, h: 0.35, color: '#a9c49d' });
      var pul = busy ? 0.15 * Math.sin(t * 5 + i) : 0;
      ctx.fillStyle = Iso.mix('#b9cdb0', '#6fa8d8', Math.max(0, glow + pul));
      Iso.disc(ctx, ix, iy, 1.66, 0.42);
    }
  }

  function drawRooftop(o) {
    var m = 0.5;
    Iso.box(ctx, {
      x: o.x + m, y: o.y + m, z: o.z + o.h, w: Math.max(0.8, o.w - m * 2),
      d: Math.max(0.8, o.d - m * 2), h: 0.4, color: Iso.mix(o.rooftop, '#ffffff', 0.35)
    });
  }

  var KIND = {
    heart: drawHeart, silos: drawSilos, brain: drawBrain, gym: drawGym,
    weir: drawWeir, tank: drawTank, pen: drawPen, islets: drawIslets
  };

  /* Sort keys for landmarks drawn from an anchor rather than a box origin:
     the near corner of what they actually draw. */
  var KIND_DEPTH = { heart: 1.7, gym: 4.3, weir: 1.9, pen: 1.4, islets: 1.0, silos: 0.8, brain: 1.3 };

  /* -------------------------------------------------------- small props  */

  function drawTree(p) {
    var n = Iso.hash2(p.x * 10, p.y * 10, p.seed || 1);
    Iso.cylinder(ctx, { x: p.x, y: p.y, z: 0, r: 0.18, h: 0.9 + n * 0.4, color: '#8a7358' });
    var r = 0.85 + n * 0.5;
    ctx.fillStyle = n < 0.5 ? '#5f8a52' : '#6d9068';
    Iso.disc(ctx, p.x, p.y, 1.5 + n * 0.8, r);
    ctx.fillStyle = Iso.rgba('#ffffff', 0.16);
    Iso.disc(ctx, p.x - r * 0.25, p.y - r * 0.25, 1.62 + n * 0.8, r * 0.6);
  }

  /* ------------------------------------------------------------- the lorry
     It carries the state, not cargo. The white cubes in the bed are the
     glucose dissolved in the body, one per 2 g. The blue tokens on the cab
     roof are the insulin level, one per 8 µU/mL. The gauge on the flank is
     glucose on a 40 to 320 mg/dL scale. The vials appear only while injected
     insulin is on its way from the pen depot to the pancreas step. */

  function glucoseGrams(G) { return G * Body.VG * Body.BW / 1000; }

  function gColor(G) {
    return G < 70 ? '#8b5f96' : G <= 140 ? '#7fc06a' : G <= 180 ? '#e8b34a' : '#e4643f';
  }

  function drawLorry(v) {
    var s = body();
    var hx = v.dx, hy = v.dy;
    var px = -hy, py = hx;
    var z = 0;

    ctx.fillStyle = 'rgba(80,76,66,0.22)';
    Iso.disc(ctx, v.x, v.y, 0.01, 1.15);

    Iso.orientedBox(ctx, { x: v.x, y: v.y, z: z + 0.16, hx: hx, hy: hy, len: 2.8, wid: 1.3, h: 0.32, color: '#6a5a58' });
    /* flatbed with low sides */
    Iso.orientedBox(ctx, { x: v.x - hx * 0.4, y: v.y - hy * 0.4, z: z + 0.48, hx: hx, hy: hy, len: 1.9, wid: 1.25, h: 0.16, color: '#c9a7a2' });
    /* cab */
    Iso.orientedBox(ctx, { x: v.x + hx * 0.95, y: v.y + hy * 0.95, z: z + 0.48, hx: hx, hy: hy, len: 0.85, wid: 1.15, h: 0.85, color: C.blood });

    if (!s) return;

    /* sugar cubes: three across, five along, stacked */
    var cubes = Math.max(1, Math.min(30, Math.round(glucoseGrams(s.G) / 2)));
    for (var i = 0; i < cubes; i++) {
      var layer = (i / 15) | 0, k = i % 15;
      var col = (k / 3) | 0, row = k % 3;
      Iso.orientedBox(ctx, {
        x: v.x - hx * (1.15 - col * 0.36) + px * (row - 1) * 0.36,
        y: v.y - hy * (1.15 - col * 0.36) + py * (row - 1) * 0.36,
        z: z + 0.64 + layer * 0.3, hx: hx, hy: hy, len: 0.3, wid: 0.3, h: 0.28,
        color: C.sugar
      });
    }

    /* insulin tokens on the cab roof */
    var keys = Math.max(0, Math.min(12, Math.round(s.I / 8)));
    for (var q = 0; q < keys; q++) {
      var kc = q % 3, kr = (q / 3) | 0;
      Iso.orientedBox(ctx, {
        x: v.x + hx * (0.72 + (kr % 2) * 0.22) + px * (kc - 1) * 0.3,
        y: v.y + hy * (0.72 + (kr % 2) * 0.22) + py * (kc - 1) * 0.3,
        z: z + 1.33 + ((kr / 2) | 0) * 0.18, hx: hx, hy: hy, len: 0.18, wid: 0.2, h: 0.16,
        color: C.insulin, edge: false
      });
    }

    /* injected insulin in transit */
    if (s.carryU > 0.02) {
      var vials = Math.max(1, Math.min(4, Math.round(s.carryU * 2)));
      for (var j = 0; j < vials; j++) {
        Iso.cylinder(ctx, {
          x: v.x + hx * 1.2 + px * (j - 1.5) * 0.25, y: v.y + hy * 1.2 + py * (j - 1.5) * 0.25,
          z: z + 1.33, r: 0.09, h: 0.32, color: '#8fb0d8', edge: false
        });
      }
    }

    /* glucose gauge on whichever flank faces the camera */
    var side = (px + py) > 0 ? 1 : -1;
    var gx = v.x - hx * 0.4 + px * side * 0.66;
    var gy = v.y - hy * 0.4 + py * side * 0.66;
    var GLEN = 1.7;
    var frac = Math.max(0.03, Math.min(1, (s.G - 40) / 280));
    Iso.orientedBox(ctx, { x: gx, y: gy, z: z + 0.2, hx: hx, hy: hy, len: GLEN, wid: 0.03, h: 0.26, color: '#6d675c', edge: false });
    Iso.orientedBox(ctx, {
      x: gx - hx * (GLEN * (1 - frac) / 2), y: gy - hy * (GLEN * (1 - frac) / 2),
      z: z + 0.22, hx: hx, hy: hy, len: Math.max(0.07, GLEN * frac - 0.06), wid: 0.05, h: 0.2,
      color: gColor(s.G), edge: false
    });

    ctx.fillStyle = '#3f3a34';
    [[0.9, 0.55], [0.9, -0.55], [-0.9, 0.55], [-0.9, -0.55]].forEach(function (o) {
      Iso.disc(ctx, v.x + hx * o[0] + px * o[1], v.y + hy * o[0] + py * o[1], z + 0.14, 0.22);
    });
  }

  /* -------------------------------------------------------------- labels  */

  function drawLabels() {
    ctx.setTransform(cam.dpr, 0, 0, cam.dpr, 0, 0);
    ctx.textBaseline = 'middle';
    labels.sort(function (a, b) { return (b.pri || 0) - (a.pri || 0); });

    var placed = [];
    var i;
    for (i = 0; i < labels.length; i++) {
      var L = labels[i];
      var p = P(L.x, L.y, L.z);
      L.ax = p.x * cam.scale + cam.ox;
      L.ay = p.y * cam.scale + cam.oy;
      L.px = (L.size || 12) * Math.min(1.15, Math.max(0.92, cam.scale));
      ctx.font = (L.bold ? '600 ' : '') + L.px + 'px ' + fontOf(L);
      var wpx = ctx.measureText(L.text).width;
      ctx.font = (L.px * 0.85) + 'px ui-monospace, Menlo, Consolas, monospace';
      var subw = L.sub ? ctx.measureText(L.sub).width : 0;
      L.boxW = Math.max(wpx, subw) + 16;
      L.boxH = L.sub ? L.px * 2.4 : L.px * 1.75;
      L.sy = L.lift ? L.ay - L.lift - L.boxH / 2 : L.ay;
      for (var tries = 0; tries < 10 && overlaps(L, placed); tries++) {
        L.sy -= L.boxH * 0.92;
      }
      placed.push(L);
    }
    for (i = 0; i < labels.length; i++) drawPlate(labels[i]);
  }

  function fontOf(L) {
    return L.mono
      ? 'ui-monospace, Menlo, Consolas, monospace'
      : '"Iowan Old Style", Palatino, "Palatino Linotype", Georgia, serif';
  }

  function overlaps(L, placed) {
    for (var i = 0; i < placed.length; i++) {
      var o = placed[i];
      if (Math.abs(L.ax - o.ax) < (L.boxW + o.boxW) / 2 + 2 &&
          Math.abs(L.sy - o.sy) < (L.boxH + o.boxH) / 2 + 2) return true;
    }
    return false;
  }

  function drawPlate(L) {
    var ax = L.ax, ay = L.ay, sy = L.sy, size = L.px;
    var boxW = L.boxW, boxH = L.boxH;
    ctx.textAlign = 'center';
    ctx.font = (L.bold ? '600 ' : '') + size + 'px ' + fontOf(L);

    if (L.lift) {
      ctx.strokeStyle = Iso.rgba(L.tint || '#6e6250', 0.6);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(ax, sy + boxH / 2);
      ctx.lineTo(ax, ay);
      ctx.stroke();
      ctx.fillStyle = Iso.rgba(L.tint || '#6e6250', 0.85);
      ctx.beginPath();
      ctx.arc(ax, ay, 2.4, 0, 6.2832);
      ctx.fill();
    }

    ctx.fillStyle = 'rgba(96,84,66,0.26)';
    roundRect(ax - boxW / 2 + 1, sy - boxH / 2 + 2.5, boxW, boxH, 5);
    ctx.fill();
    ctx.fillStyle = L.tint ? Iso.mix('#fffdf7', L.tint, 0.14) : '#fffdf7';
    roundRect(ax - boxW / 2, sy - boxH / 2, boxW, boxH, 5);
    ctx.fill();
    ctx.strokeStyle = Iso.rgba(L.tint || '#6e6250', 0.85);
    ctx.lineWidth = L.bold ? 1.7 : 1.2;
    roundRect(ax - boxW / 2, sy - boxH / 2, boxW, boxH, 5);
    ctx.stroke();

    ctx.fillStyle = L.color || '#3a352e';
    ctx.fillText(L.text, ax, sy + (L.sub ? -size * 0.42 : 0));
    if (L.sub) {
      ctx.font = (size * 0.85) + 'px ui-monospace, Menlo, Consolas, monospace';
      ctx.fillStyle = 'rgba(88,80,68,0.8)';
      ctx.fillText(L.sub, ax, sy + size * 0.62);
    }
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function signed(v) {
    var r = Math.round(v * 10) / 10;
    return (r > 0 ? '+' : r < 0 ? '−' : '±') + Body.num(Math.abs(r), 1) + ' mg/dL';
  }

  /* What each plate says once the lorry has been there: the live number. */
  function liveSub(id) {
    var s = Sim.state, b = body();
    if (!b) return null;
    var d = s.deltas || {};
    switch (id) {
      case 'heart': return Body.fmtT(b.t) + ' h nach dem Essen';
      case 'gut': return d.gut != null ? signed(d.gut) + ' · ' + Math.round((b.sto + b.int) * Body.BW / 1000) + ' g übrig' : null;
      case 'liver': return Math.round(b.glycogen) + ' g Glykogen · ' + (b.egp >= 0.8 ? 'gibt ab' : 'speichert');
      case 'brain': return d.brain != null ? signed(d.brain) : null;
      case 'muscle': return d.muscle != null ? signed(d.muscle) : null;
      case 'kidney': return b.G > Body.RENAL_T ? 'läuft über · ' + Body.num(b.urineG, 1) + ' g verloren' : 'umgangen · ' + Body.num(b.urineG, 1) + ' g verloren';
      case 'depot': return Body.num(b.sc1 + b.sc2, 1) + ' E unter der Haut';
      case 'pancreas': return 'Insulin ' + Math.round(b.I) + ' µU/mL';
    }
    return null;
  }

  /* ---------------------------------------------------------------- draw  */

  function key(o) { return o.x + o.y + ((o.w || 0) + (o.d || 0)) * 0.5; }

  function draw(canvas, camera, time, activeDistrict, hoverDistrict) {
    ctx = canvas.getContext('2d');
    cam = camera;
    t = time;
    labels.length = 0;

    var w = canvas.width / cam.dpr, h = canvas.height / cam.dpr;
    ctx.setTransform(cam.dpr, 0, 0, cam.dpr, 0, 0);
    drawSky(w, h);

    ctx.setTransform(cam.scale * cam.dpr, 0, 0, cam.scale * cam.dpr,
                     cam.ox * cam.dpr, cam.oy * cam.dpr);

    drawGround();
    drawChartFloor();
    drawZones(activeDistrict);
    drawRoads();

    var items = [];
    var i, s = Sim.state, b = body();

    for (i = 0; i < World.buildings.length; i++) {
      var o = World.buildings[i];
      if (o.kind && KIND[o.kind]) items.push({ k: o.x + o.y + (KIND_DEPTH[o.kind] || 0), f: KIND[o.kind], a: o });
      else items.push({ k: key(o), f: null, a: o });
    }
    for (i = 0; i < World.props.length; i++) {
      var pr = World.props[i];
      items.push({ k: pr.x + pr.y, f: drawTree, a: pr });
    }
    var sacks = b ? Math.min(World.SACK_MAX, Math.ceil(b.glycogen / 10)) : 0;
    for (i = 0; i < sacks; i++) {
      var sp = World.sackPos(i);
      items.push({ k: sp.x + sp.y, f: drawSack, a: i });
    }
    /* the fence: the wall sorts by its far end, the columns by their own spot */
    items.push({ k: World.chart.x0 + World.chart.wallY, f: drawChartWall, a: null });
    if (b) {
      for (i = 0; i < b.history.length; i++) {
        var hh = b.history[i];
        items.push({ k: World.chartX(hh.t) + World.chart.y, f: drawColumn, a: hh });
      }
    }
    var v = Sim.vanPosition();
    items.push({ k: v.x + v.y + 0.2, f: drawLorry, a: v });

    items.sort(function (p, q) { return p.k - q.k; });
    for (i = 0; i < items.length; i++) {
      if (items[i].f) { items[i].f(items[i].a); continue; }
      var ob = items[i].a;
      Iso.box(ctx, ob);
      if (ob.roof) {
        Iso.gableRoof(ctx, {
          x: ob.x - 0.08, y: ob.y - 0.08, z: ob.z + ob.h,
          w: ob.w + 0.16, d: ob.d + 0.16, h: ob.roofH || 0.45, color: ob.roof
        });
      } else if (ob.rooftop) {
        drawRooftop(ob);
      }
    }

    if (showLabels) {
      var declutter = cam.scale < 0.34;
      for (i = 0; i < World.districts.length; i++) {
        var d = World.districts[i];
        var isActive = d.id === activeDistrict || d.id === hoverDistrict;
        if (declutter && !isActive) continue;
        var live = Sim.tour.seen[d.id] || isActive ? liveSub(d.id) : null;
        labels.push({
          x: d.x, y: d.y, z: 0, lift: isActive ? 34 : 26,
          text: d.name, sub: live || (isActive ? d.tag : null),
          color: isActive ? d.color : '#3d3831',
          tint: d.color,
          size: isActive ? 16.5 : 14, bold: isActive,
          pri: isActive ? 2 : 1
        });
      }
    }

    if (s.running && b) {
      labels.push({
        x: v.x, y: v.y, z: 2.6, lift: 8,
        text: Math.round(b.G) + ' mg/dL',
        sub: 'Insulin ' + Math.round(b.I) + ' µU/mL',
        color: '#3d3831', tint: gColor(b.G), size: 14, bold: true, mono: true,
        pri: 3
      });
    }

    drawLabels();
  }

  global.Renderer = {
    draw: draw,
    setLabels: function (v) { showLabels = v; }
  };
})(window);
