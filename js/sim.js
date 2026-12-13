/* sim.js: the state machine that drives one blood lorry round the body.
 *
 * Three ideas do all the work:
 *
 *   1. The lorry moves along a route by distance, and a station fires when it
 *      passes one. Stations own the model steps; travel owns nothing.
 *   2. The FIRST time a station fires, the lorry stops for as long as its
 *      write-up takes to read. Every later visit gets a short beat instead.
 *   3. What the reader has already read (`tour`) lives outside the run state,
 *      so a reset replays the run but not the reading.
 *
 * One lap of the loop is one model time step (Body.DT minutes). The run is a
 * meal at t = 0 followed by maxLaps laps.
 */
(function (global) {
  'use strict';

  var Body = global.Body;
  var World = global.World;
  var Iso = global.Iso;

  var BASE_SPEED = 6;        // grid units / second at 1x

  var tour = { seen: Object.create(null), done: false };

  var state = {
    running: false,
    paused: true,
    finished: false,

    station: null,
    stationT: 0,
    stepMode: false,
    speed: 1,

    /* ---- model inputs, wired to the sliders in ui.js ---- */
    p: Body.defaults(),
    preset: 'healthy',
    maxLaps: 24,

    /* ---- model state ---- */
    body: null,              // Body state: G, I, compartments, history
    deltas: null,            // station id -> mg/dL this lap
    lastDeltas: null,        // the previous complete lap, for the panel
    laps: 0,
    tookWeir: false,         // this lap's choice at the fork
    reference: null,         // a healthy body eating the same meal

    /* ---- pacing ---- */
    reading: false,
    dwellLeft: 0,
    dwellTotal: 0,
    fastForward: false,
    tourDone: false
  };

  var van = {
    routeName: 'main',
    dist: 0,
    dwell: 0,
    stationIdx: 0
  };

  var listeners = [];
  function emit(name, payload) {
    for (var i = 0; i < listeners.length; i++) listeners[i](name, payload);
  }

  /* ---- lifecycle --------------------------------------------------------- */

  function beginLap() {
    state.lastDeltas = state.deltas;
    state.deltas = Object.create(null);
    state.station = null;
    state.fastForward = state.laps > 0;
    state.tookWeir = false;
    van.routeName = 'main';
    van.dist = 0;
    van.stationIdx = 0;
    van.dwell = 0;
  }

  /* The comparison curve: the same meal eaten by the healthy preset, run organ
     by organ exactly like the lorry. Recomputed, never stored as a table. */
  function referenceRun() {
    var q = Body.copy(state.p);
    var h = Body.PRESETS.healthy;
    q.sensitivity = h.sensitivity; q.beta = h.beta; q.bolusU = h.bolusU; q.basalUph = h.basalUph;
    return Body.runLaps(q, state.maxLaps).history;
  }

  function reset() {
    state.finished = false;
    state.laps = 0;
    state.body = Body.start(state.p);
    state.reference = referenceRun();
    state.deltas = null;
    state.tourDone = tour.done;
    state.reading = false;
    state.dwellLeft = 0;
    state.dwellTotal = 0;
    beginLap();
    state.lastDeltas = null;
  }

  function run() {
    reset();
    state.running = true;
    state.paused = false;
    emit('reset');
  }

  /* ---- per-station work -------------------------------------------------- */

  function organ(id) {
    var g0 = state.body.G;
    Body.step(state.body, state.p, id);
    state.deltas[id] = state.body.G - g0;
  }

  /* Reads like the model: one lap of the body, organ by organ. */
  var OPS = {
    gut:      function () { organ('gut'); },
    liver:    function () { organ('liver'); },
    brain:    function () { organ('brain'); },
    muscle:   function () { organ('muscle'); },
    kidney:   function () { organ('kidney'); },
    depot:    function () { organ('depot'); },
    pancreas: function () { organ('pancreas'); },
    heart: function () {
      Body.step(state.body, state.p, 'heart');
      state.laps++;
      /* Every district on the main loop has now been explained. The weir may
         still be new; it gets its full reading stop whenever it first opens. */
      tour.done = true;
      state.tourDone = true;
      emit('lap', state.laps);
    }
  };

  /* ---- update ------------------------------------------------------------ */

  function routeOf(name) { return World.routes[name]; }

  function travelBoost() {
    return (state.fastForward ? 2.4 : 1) * (state.tourDone ? 3.0 : 1);
  }
  function dwellBoost() {
    return (state.fastForward ? 2.2 : 1) * (state.tourDone ? 1.4 : 1);
  }

  function fire(st) {
    state.station = st.id;
    state.stationT = 0;
    var op = OPS[st.id];
    if (op) op();
    emit('station', st.id);
  }

  function advanceRoute() {
    if (van.routeName === 'main') {
      /* The one branch in the town: the renal threshold. */
      state.tookWeir = state.body.G > Body.RENAL_T;
      van.routeName = state.tookWeir ? 'kidney' : 'bypass';
      if (!state.tookWeir) state.deltas.kidney = 0;
    } else if (van.routeName === 'kidney' || van.routeName === 'bypass') {
      van.routeName = 'ret';
    } else if (van.routeName === 'ret') {
      if (state.laps >= state.maxLaps) {
        state.finished = true;
        state.paused = true;
        state.station = 'done';
        emit('station', 'done');
        return;
      }
      beginLap();
      return;
    }
    van.dist = 0;
    van.stationIdx = 0;
  }

  function update(dt) {
    state.stationT += dt;
    if (!state.running || state.paused || state.finished) return;

    var sdt = dt * state.speed * travelBoost();

    if (van.dwell > 0) {
      /* A stop is measured in reading seconds, so only the speed slider scales
         it; the travel boosts must never cut a first read short. */
      van.dwell -= dt * state.speed;
      state.dwellLeft = Math.max(0, van.dwell);
      if (van.dwell <= 0) { state.reading = false; state.dwellTotal = 0; }
      return;
    }

    var route = routeOf(van.routeName);
    van.dist += BASE_SPEED * sdt;

    var sts = World.stations[van.routeName];
    if (van.stationIdx < sts.length) {
      var st = sts[van.stationIdx];
      if (van.dist >= st.dist) {
        van.dist = st.dist;
        van.stationIdx++;
        var topic = World.stationToDistrict[st.id] || st.id;
        var firstTime = !tour.seen[topic];
        fire(st);
        tour.seen[topic] = true;
        van.dwell = firstTime ? World.readSeconds(st.id) : st.dwell / dwellBoost();
        state.reading = firstTime;
        state.dwellTotal = van.dwell;
        state.dwellLeft = van.dwell;
        if (state.stepMode) { state.paused = true; state.stepMode = false; }
        return;
      }
    }

    if (van.dist >= route.total) advanceRoute();
  }

  /* ---- queries used by the renderer and the camera ----------------------- */

  function vanPosition() {
    return Iso.smoothAt(routeOf(van.routeName), van.dist, 0.8);
  }

  global.Sim = {
    state: state,
    van: van,
    tour: tour,
    run: run,
    reset: function () { reset(); emit('reset'); },
    replayTour: function () { tour.seen = Object.create(null); tour.done = false; },
    update: update,
    vanPosition: vanPosition,
    on: function (fn) { listeners.push(fn); },
    play: function () { if (!state.finished) { state.paused = false; state.running = true; } },
    pause: function () { state.paused = true; },
    toggle: function () { if (state.paused) this.play(); else this.pause(); },
    step: function () {
      if (state.finished) return;
      state.running = true;
      state.stepMode = true;
      state.paused = false;
      if (van.dwell > 0) van.dwell = 0;
    }
  };
})(window);
