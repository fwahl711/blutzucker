/* ui.js: DOM panels, controls, narration.
 *
 * The canvas shows the mechanism; this file shows the numbers. Every widget
 * here reads Sim.state or calls Body directly — nothing is stored twice, so the
 * panel can never disagree with the map.
 */
(function (global) {
  'use strict';

  var Sim = global.Sim, World = global.World, Body = global.Body, Iso = global.Iso;

  var $ = function (id) { return document.getElementById(id); };

  var el = {};
  var activeDistrict = null;
  var pinnedDistrict = null;
  var lastPaint = 0;
  var flyTo = null;
  var sheetOpen = false;

  var STATION_LABEL = {
    gut: 'Darm', liver: 'Leber', brain: 'Gehirn', muscle: 'Muskel', kidney: 'Niere',
    depot: 'Pen', pancreas: 'Pankreas', heart: 'Herz', done: 'fertig'
  };

  /* The glucose terms, in the order the lorry meets them. */
  var LAP_ROWS = [
    { id: 'gut', label: 'Darm (Mahlzeit)' },
    { id: 'liver', label: 'Leber' },
    { id: 'brain', label: 'Gehirn, Blutzellen' },
    { id: 'muscle', label: 'Muskel und Fett' },
    { id: 'kidney', label: 'Niere' }
  ];

  var PRESET_NOTE = {
    healthy: 'Normale Insulinempfindlichkeit und eine funktionierende Bauchspeicheldrüse.',
    type2: 'Insulinresistenz (Empfindlichkeit 30 %) und erschöpfte Betazellen (40 %): das typische Muster bei Typ 2.',
    type1: 'Keine Betazellen. Basalinsulin aus dem Pen mit 0,9 E/h und ein schneller Bolus von 7 E zur Mahlzeit.',
    missed: 'Keine Betazellen, nur Basalinsulin: Der Bolus zur Mahlzeit wurde vergessen.'
  };

  /* ------------------------------------------------------------------ init */

  function init() {
    [
      'stage-chip', 'stage-tag', 'stage-name', 'stage-short', 'stage-body',
      'dwell', 'dwell-bar', 'dwell-hint',
      'presets', 'preset-note',
      'sum-g', 'sum-mmol', 'sum-i', 'sum-t', 'sum-lap', 'sum-glyc',
      'curve', 'curve-hint', 'lap-list', 'lap-hint',
      'sum-abs', 'sum-mus', 'sum-brain', 'sum-urine', 'sum-note', 'district-chips',
      'hud-phase', 'hud-time', 'hud-g', 'hud-i', 'hud-note',
      'inspector', 'btn-run', 'btn-play', 'play-glyph', 'btn-step', 'btn-reset',
      'speed', 'carbs', 'mealspeed', 'sens', 'beta', 'bolus',
      'v-speed', 'v-carbs', 'v-mealspeed', 'v-sens', 'v-beta', 'v-bolus',
      'follow', 'labels',
      'btn-about', 'about', 'about-close', 'btn-panel', 'tooltip',
      'sheet-handle', 'btn-tune', 'dock', 'dock-tune'
    ].forEach(function (id) { el[id] = $(id); });

    buildChips();
    buildPresets();
    wire();
    applyResponsiveLabels();

    /* ?preset=type2 picks the person before the first run */
    var m = /[?&]preset=(\w+)/.exec(global.location.search);
    if (m && Body.PRESETS[m[1]]) applyPreset(m[1], false);
    else applyPreset('healthy', false);

    Sim.on(function (name, payload) {
      if (name === 'station') onStation(payload);
      if (name === 'reset') { pinnedDistrict = null; paint(true); }
    });
  }

  function buildChips() {
    World.districts.forEach(function (d) {
      var b = document.createElement('button');
      b.textContent = d.name;
      b.dataset.id = d.id;
      b.title = d.short;
      b.addEventListener('click', function () {
        showDistrict(d, true);
        flyTo = { x: d.x, y: d.y };
      });
      el['district-chips'].appendChild(b);
    });
  }

  function buildPresets() {
    Object.keys(Body.PRESETS).forEach(function (k) {
      var b = document.createElement('button');
      b.textContent = Body.PRESETS[k].label;
      b.dataset.id = k;
      b.addEventListener('click', function () { applyPreset(k, true); });
      el.presets.appendChild(b);
    });
  }

  /* A preset is just slider positions plus the pen's basal rate. */
  function applyPreset(k, restart) {
    var pr = Body.PRESETS[k], p = Sim.state.p;
    Sim.state.preset = k;
    p.sensitivity = pr.sensitivity;
    p.beta = pr.beta;
    p.bolusU = pr.bolusU;
    p.basalUph = pr.basalUph;
    el.sens.value = pr.sensitivity;
    el.beta.value = pr.beta;
    el.bolus.value = pr.bolusU;
    ['sens', 'beta', 'bolus'].forEach(function (id) { el[id].dispatchEvent(new Event('input')); });
    var kids = el.presets.children;
    for (var i = 0; i < kids.length; i++) kids[i].classList.toggle('on', kids[i].dataset.id === k);
    el['preset-note'].textContent = PRESET_NOTE[k] || '';
    if (restart) { Sim.run(); paint(true); }
  }

  /* Dragging a person-slider makes it a custom person. */
  function markCustom() {
    Sim.state.preset = 'custom';
    var kids = el.presets.children;
    for (var i = 0; i < kids.length; i++) kids[i].classList.remove('on');
    var p = Sim.state.p;
    el['preset-note'].textContent = 'Eigene Einstellung: Empfindlichkeit ' + Math.round(p.sensitivity * 100) +
      ' %, Betazellen ' + Math.round(p.beta * 100) + ' %, Bolus ' + Body.num(p.bolusU, 1) + ' E, Basal ' +
      Body.num(p.basalUph, 1) + ' E/h. Der Nüchternwert wird beim nächsten Start neu berechnet.';
  }

  function wire() {
    el['btn-run'].addEventListener('click', function () { Sim.run(); paint(true); });
    el['btn-play'].addEventListener('click', function () { Sim.toggle(); paint(true); });
    el['btn-step'].addEventListener('click', function () { Sim.step(); });
    el['btn-reset'].addEventListener('click', function () { Sim.replayTour(); Sim.run(); paint(true); });

    var p = Sim.state.p;
    bindRange('speed', 'v-speed', function (v) { Sim.state.speed = v; return Body.num(v, 2) + '×'; });
    bindRange('carbs', 'v-carbs', function (v) { p.carbs = v; return v + ' g'; });
    bindRange('mealspeed', 'v-mealspeed', function (v) {
      p.mealSpeed = v;
      return v < 0.25 ? 'langsam' : v < 0.7 ? 'gemischt' : 'schnell';
    });
    bindRange('sens', 'v-sens', function (v) { p.sensitivity = v; return Math.round(v * 100) + ' %'; });
    bindRange('beta', 'v-beta', function (v) { p.beta = v; return Math.round(v * 100) + ' %'; });
    bindRange('bolus', 'v-bolus', function (v) { p.bolusU = v; return Body.num(v, 1).replace(',0', '') + ' E'; });

    /* The meal and the bolus happen at t = 0, so changing them means eating
       again. Done on release, not on every pixel of the drag. */
    ['carbs', 'bolus'].forEach(function (id) {
      el[id].addEventListener('change', function () {
        if (id === 'bolus') markCustom();
        Sim.run(); paint(true);
      });
    });
    ['sens', 'beta'].forEach(function (id) {
      el[id].addEventListener('change', function () { markCustom(); paint(true); });
    });

    el.labels.addEventListener('change', function () { global.Renderer.setLabels(el.labels.checked); });

    el['btn-about'].addEventListener('click', function () { el.about.hidden = false; });
    el['about-close'].addEventListener('click', function () { el.about.hidden = true; });
    el.about.addEventListener('click', function (e) { if (e.target === el.about) el.about.hidden = true; });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') el.about.hidden = true;
    });

    el['btn-panel'].addEventListener('click', function () {
      var hidden = el.inspector.classList.toggle('hidden');
      el['btn-panel'].setAttribute('aria-expanded', String(!hidden));
      applyResponsiveLabels();
    });
    window.addEventListener('resize', applyResponsiveLabels);

    el['sheet-handle'].addEventListener('click', function () { setSheet(!sheetOpen); });

    el['btn-tune'].addEventListener('click', function () {
      var open = el.dock.classList.toggle('tune-open');
      el['btn-tune'].setAttribute('aria-expanded', String(open));
      el['btn-tune'].title = open ? 'Einstellungen ausblenden' : 'Einstellungen zeigen';
    });
  }

  function isMobile() { return window.matchMedia('(max-width: 900px)').matches; }

  function applyResponsiveLabels() {
    var hidden = el.inspector.classList.contains('hidden');
    var narrow = isMobile();
    el['btn-panel'].textContent = narrow ? (hidden ? 'Panel' : 'Ausblenden')
                                         : (hidden ? 'Panel zeigen' : 'Panel ausblenden');
    el['btn-about'].textContent = narrow ? 'Info' : 'Info & Genauigkeit';
    el['dwell-hint'].innerHTML = narrow
      ? 'Lesepause: unten <b>❚❚</b> tippen, um hier zu bleiben'
      : 'Lesepause: <kbd>Leertaste</kbd> drücken, um hier zu bleiben';
  }

  function setSheet(open) {
    sheetOpen = open;
    el.inspector.classList.toggle('open', open);
    el['sheet-handle'].setAttribute('aria-expanded', String(open));
    if (open) el.inspector.scrollTop = 0;
  }

  function bindRange(id, out, fn) {
    var input = el[id];
    var apply = function () { el[out].textContent = fn(parseFloat(input.value)); };
    input.addEventListener('input', apply);
    apply();
  }

  /* -------------------------------------------------------------- narration */

  function onStation(station) {
    var id = station === 'done' ? null : (World.stationToDistrict[station] || station);
    activeDistrict = id;
    if (!pinnedDistrict && id) {
      var d = World.districtById[id];
      if (d) writeCard(d, station);
    }
    if (station === 'done') writeDone();
    paint(true);
  }

  function writeCard(d, station) {
    el['stage-chip'].textContent = STATION_LABEL[station] || d.id;
    el['stage-chip'].style.color = d.color;
    el['stage-chip'].style.background = Iso.rgba(d.color, 0.14);
    el['stage-chip'].style.borderColor = Iso.rgba(d.color, 0.3);
    el['stage-tag'].textContent = d.tag;
    el['stage-name'].textContent = d.name;
    el['stage-short'].textContent = d.short;
    el['stage-body'].textContent = d.body;
  }

  /* The done card lands the lesson by comparing this body with a healthy one
     eating the same meal. Both numbers come from the same model. */
  function writeDone() {
    var s = Sim.state, b = s.body;
    var me = Body.summary(b.history), ref = Body.summary(s.reference);
    el['stage-chip'].textContent = 'fertig';
    el['stage-chip'].style.color = '';
    el['stage-chip'].style.background = '';
    el['stage-chip'].style.borderColor = '';
    el['stage-tag'].textContent = '4 Stunden nach ' + s.p.carbs + ' g Kohlenhydraten';
    el['stage-name'].textContent = 'Die Mahlzeit ist verarbeitet';
    var short = 'Spitze ' + Body.fmtG(me.peak) + ' nach ' + me.peakT + ' Minuten; ' +
      (me.above140 ? me.above140 + ' Minuten über 140.' : 'nie über 140.');
    var body;
    if (s.preset === 'healthy') {
      body = 'Der größte Teil der Glukose ging in die Muskeln (' + Math.round(b.muscleG) + ' g in vier Stunden, Grundverbrauch eingerechnet), ' +
        'und die Leber hat am Ende ' + Math.round(b.glycogen) + ' g Glykogen. Die Kurve blieb so flach, weil das Insulin ' +
        'binnen Minuten stieg und zwei Dinge zugleich tat: Es öffnete die Muskeltore und sagte der Leber, sie solle aufhören abzugeben. ' +
        'Wähle oben jetzt Typ 2 und sieh dir dieselbe Mahlzeit an.';
    } else {
      body = 'Ein gesunder Körper erreicht mit derselben Mahlzeit eine Spitze von ' + Body.fmtG(ref.peak) + ' und liegt ' + ref.above140 +
        ' Minuten über 140. ' + (me.above180 ? 'Dieser hier lag ' + me.above180 + ' Minuten über der Nierenschwelle und verlor ' +
        Body.num(b.urineG, 1) + ' g Glukose mit dem Urin. ' : '') + (me.below70 ? 'Außerdem lag er ' + me.below70 +
        ' Minuten unter 70, auf der Seite der Kurve, die binnen einer Stunde gefährlich werden kann. ' : '') +
        'Jeder Unterschied zwischen den beiden Kurven kommt von den zwei Reglern für die Person oder vom Pen.';
    }
    el['stage-short'].textContent = short;
    el['stage-body'].textContent = body;
  }

  function showDistrict(d, pin) {
    pinnedDistrict = pin ? d.id : null;
    writeCard(d, Sim.state.station);
    if (pin) {
      el['stage-chip'].textContent = 'angeheftet';
      el['stage-tag'].textContent = d.tag + ' · auf freie Fläche tippen, um weiterzumachen';
      if (isMobile()) setSheet(true);
    }
    updateChips();
  }

  function updateChips() {
    var kids = el['district-chips'].children;
    for (var i = 0; i < kids.length; i++) {
      kids[i].classList.toggle('on', kids[i].dataset.id === (pinnedDistrict || activeDistrict));
    }
  }

  /* ------------------------------------------------------------------ paint */

  function paint(force) {
    var now = performance.now();
    if (!force && now - lastPaint < 90) return;
    lastPaint = now;

    var s = Sim.state, b = s.body;
    el['play-glyph'].textContent = s.paused || s.finished ? '▶' : '❚❚';

    el['hud-phase'].textContent = s.station ? (STATION_LABEL[s.station] || s.station) : 'bereit';
    el['hud-note'].textContent = hudNote(s);
    var showing = s.reading && s.dwellTotal > 0 && s.dwellLeft > 0;
    el.dwell.hidden = !showing;
    if (showing) el['dwell-bar'].style.width = (s.dwellLeft / s.dwellTotal * 100).toFixed(1) + '%';

    if (!b) return;
    el['hud-time'].textContent = Body.fmtT(b.t);
    el['hud-g'].textContent = Math.round(b.G) + ' mg/dL';
    el['hud-i'].textContent = Math.round(b.I) + ' µU/mL';

    el['sum-g'].textContent = Math.round(b.G) + ' mg/dL';
    el['sum-mmol'].textContent = Body.num(Body.mmol(b.G), 1) + ' mmol/L';
    el['sum-i'].textContent = Body.num(b.I, 1);
    el['sum-t'].textContent = Body.fmtT(b.t) + ' h';
    el['sum-lap'].textContent = 'Runde ' + Math.min(s.laps + (s.finished ? 0 : 1), s.maxLaps) + ' / ' + s.maxLaps;
    el['sum-glyc'].textContent = Math.round(b.glycogen) + ' g';

    el['sum-abs'].textContent = Body.num(b.absorbedG, 1) + ' g';
    el['sum-mus'].textContent = Body.num(b.muscleG, 1) + ' g';
    el['sum-brain'].textContent = Body.num(b.brainG, 1) + ' g';
    el['sum-urine'].textContent = Body.num(b.urineG, 2) + ' g';
    el['sum-note'].textContent = interpret(s, b);

    paintLap(s);
    paintCurve(s, b);
    updateChips();
  }

  function hudNote(s) {
    if (s.finished) return '';
    if (s.reading) return '⏸ Pause hier, damit du das Panel lesen kannst';
    if (!s.running) return 'Start drücken, um die Mahlzeit zu essen.';
    var b = s.body;
    if (s.station === 'muscle' || (Sim.van.routeName === 'bypass') || (Sim.van.routeName === 'kidney')) {
      if (Sim.van.routeName === 'kidney' || (s.station === 'muscle' && b.G > Body.RENAL_T)) {
        return '↘ Glukose über 180: Die Straße führt durch das Nierenwehr';
      }
      if (Sim.van.routeName === 'bypass') return '↓ Glukose unter 180: Die Niere behält alles, der Laster nimmt die Umgehung';
    }
    if (s.tourDone && s.fastForward) return '⏩ Alle Stationen erklärt: Die nächsten Runden laufen schneller (Tempo herunterziehen zum Verlangsamen)';
    return '';
  }

  /* One sentence that says what the numbers mean right now. */
  function interpret(s, b) {
    var p = s.p;
    var gutLeft = (b.sto + b.int) * Body.BW / 1000;
    var hepatic = b.egp;
    if (b.G < 70) {
      return 'Unterzucker: Das Gehirn bekommt nur ' + Math.round(Body.brainUse(b.G) * 100) +
        ' % seines üblichen Brennstoffs, und die Leber gibt unter Glukagon ' + Body.num(hepatic, 1) +
        ' mg/kg/min ab. ' + (b.sc1 + b.sc2 > 0.5 ? 'Unter der Haut liegen noch ' + Body.num(b.sc1 + b.sc2, 1) +
        ' E Insulin, deshalb erholt sich der Wert nicht von selbst.' : '');
    }
    if (b.G > Body.RENAL_T) {
      return 'Überlauf: Die Glukose liegt über der Nierenschwelle, und ' + (b.uid < 2.5 ? 'die Muskeln nehmen nur ' +
        Body.num(b.uid, 1) + ' mg/kg/min auf, ' + (p.beta < 0.1 && b.sc1 + b.sc2 < 0.5 ? 'weil kaum Insulin da ist, das sie öffnet.' :
        'weil das Insulin nicht durchdringt.') : 'die Muskeln nehmen viel auf, aber ' + gutLeft.toFixed(0) +
        ' g der Mahlzeit kommen noch an.');
    }
    if (gutLeft > 5) {
      return 'Aufnahme: ' + gutLeft.toFixed(0) + ' g der Mahlzeit sind noch in Magen und Darm. ' +
        (hepatic < 0.8 ? 'Die Leber hat auf Speichern umgeschaltet, die Muskeln nehmen ' + Body.num(b.uid, 1) +
        ' mg/kg/min auf.' :
        'Die Leber gibt zusätzlich zur Mahlzeit noch ' + Body.num(hepatic, 1) + ' mg/kg/min ab: zu wenig Insulinwirkung, um sie zu bremsen.');
    }
    return 'Abklingen: Die Mahlzeit ist fast vollständig aufgenommen. Die Muskeln nehmen ' + Body.num(b.uid, 1) +
      ' mg/kg/min auf, und die Leber ' + (hepatic >= 0.8 ? 'gibt wieder ab, ' + Body.num(hepatic, 1) + ' mg/kg/min.' :
      'speichert noch.');
  }

  function paintLap(s) {
    var d = s.deltas || {};
    var max = 1;
    LAP_ROWS.forEach(function (r) {
      var v = d[r.id] != null ? d[r.id] : (s.lastDeltas && s.lastDeltas[r.id]) || 0;
      if (Math.abs(v) > max) max = Math.abs(v);
    });
    el['lap-hint'].textContent = s.body ? Body.fmtT(s.body.t) + '–' + Body.fmtT(s.body.t + Body.DT) : '10 min';
    el['lap-list'].innerHTML = LAP_ROWS.map(function (r) {
      var done = d[r.id] != null;
      var live = s.station === r.id;
      var v = done ? d[r.id] : (s.lastDeltas && s.lastDeltas[r.id]) || 0;
      var wpc = Math.abs(v) / max * 50;
      var left = v >= 0 ? 50 : 50 - wpc;
      var bypass = r.id === 'kidney' && done && Sim.state.tookWeir === false;
      return '<div class="bar signed' + (done ? ' paid' : '') + (live ? ' live' : '') + (v < 0 ? ' neg' : '') + '">' +
        '<span class="lbl">' + r.label + '</span>' +
        '<span class="track"><span class="fill" style="left:' + left.toFixed(1) + '%;width:' + wpc.toFixed(1) + '%"></span></span>' +
        '<span class="val">' + (bypass ? 'umgangen' : (v > 0.05 ? '+' : v < -0.05 ? '−' : '') + Body.num(Math.abs(v), 1)) + '</span></div>';
    }).join('');
  }

  /* The small chart in the panel. Same history the plaza shows. */
  function paintCurve(s, b) {
    var cv = el.curve;
    var dpr = global.devicePixelRatio || 1;
    var cssW = cv.clientWidth || 320, cssH = 150;
    if (cv.width !== Math.round(cssW * dpr)) { cv.width = Math.round(cssW * dpr); cv.height = Math.round(cssH * dpr); }
    var c = cv.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, cssW, cssH);
    var L = 30, R = 30, T = 8, B = 20;
    var w = cssW - L - R, h = cssH - T - B;
    var tMax = s.maxLaps * Body.DT, gMax = 320, gMin = 40, iMax = 140;
    function X(tm) { return L + w * tm / tMax; }
    function Y(g) { return T + h * (1 - (Math.max(gMin, Math.min(gMax, g)) - gMin) / (gMax - gMin)); }
    function YI(i) { return T + h * (1 - Math.min(iMax, i) / iMax); }

    c.fillStyle = 'rgba(95,138,82,0.16)';
    c.fillRect(L, Y(140), w, Y(70) - Y(140));
    c.strokeStyle = 'rgba(63,138,134,0.8)';
    c.setLineDash([4, 4]);
    c.beginPath(); c.moveTo(L, Y(180)); c.lineTo(L + w, Y(180)); c.stroke();
    c.setLineDash([]);
    c.strokeStyle = 'rgba(90,82,70,0.3)';
    c.strokeRect(L, T, w, h);

    c.fillStyle = '#8b857a';
    c.font = '10px ui-monospace, Menlo, monospace';
    c.textAlign = 'right'; c.textBaseline = 'middle';
    [70, 140, 180, 250].forEach(function (g) { c.fillText(g, L - 4, Y(g)); });
    c.textAlign = 'left';
    c.fillStyle = '#3f6fa8';
    [0, 50, 100].forEach(function (i) { c.fillText(i, L + w + 4, YI(i)); });
    c.fillStyle = '#8b857a';
    c.textAlign = 'center'; c.textBaseline = 'top';
    for (var hr = 0; hr <= 4; hr++) c.fillText(hr + ' h', X(hr * 60), T + h + 4);

    function line(hist, key, ys, style, width, dash) {
      if (!hist || hist.length < 2) return;
      c.strokeStyle = style; c.lineWidth = width; c.setLineDash(dash || []);
      c.beginPath();
      hist.forEach(function (pt, i) {
        var x = X(pt.t), y = ys(pt[key]);
        if (i === 0) c.moveTo(x, y); else c.lineTo(x, y);
      });
      c.stroke(); c.setLineDash([]);
    }
    if (s.preset !== 'healthy') line(s.reference, 'G', Y, 'rgba(74,69,64,0.55)', 1.5, [5, 4]);
    line(b.history, 'I', YI, '#3f6fa8', 1.6);
    line(b.history, 'G', Y, '#b0473f', 2.4);

    var me = Body.summary(b.history);
    el['curve-hint'].textContent = 'Spitze ' + Math.round(me.peak) + ' bei ' + Body.fmtT(me.peakT) + ' h';
  }

  /* ---------------------------------------------------------------- exports */

  global.UI = {
    init: init,
    paint: paint,
    run: function () { Sim.run(); paint(true); },
    resetAll: function () { Sim.replayTour(); Sim.run(); paint(true); },
    showDistrict: showDistrict,
    unpin: function () { pinnedDistrict = null; updateChips(); },
    activeDistrict: function () { return pinnedDistrict || activeDistrict; },
    takeFlyTo: function () { var f = flyTo; flyTo = null; return f; },
    el: el
  };
})(window);
