/* model.js: what happens to blood sugar after a meal.
 *
 * THIS IS THE LESSON. Every number on the panel comes out of the functions
 * below. Nothing is a table of pre-baked curves: the glucose line moves
 * because the gut, the liver, the muscles and the pancreas moved it.
 *
 * The model is a compact compartment model in the family of the Bergman
 * minimal model and the UVA/Padova (Dalla Man 2007) meal model, reduced to the
 * terms a reader can watch:
 *
 *   stomach -> gut -> blood            meal glucose appears (Ra)
 *   liver                              releases glucose, or stores it as
 *                                      glycogen when insulin is high
 *   brain and red cells                take a steady share, insulin or not
 *   muscle and fat                     take more when insulin action is high
 *   kidney                             spills glucose above ~180 mg/dL
 *   pancreas                           secretes insulin in response to glucose
 *   insulin pen (subcutaneous depot)   injected insulin seeps into the blood
 *
 * Units: glucose G in mg/dL, fluxes in mg per kg body weight per minute,
 * insulin I in µU/mL. The glucose distribution volume is 1.88 dL/kg, so a
 * flux of 1 mg/kg/min moves G by 1/1.88 ≈ 0.53 mg/dL per minute.
 *
 * Each organ is a function that advances ONLY its own terms over one lap
 * (dt = 10 simulated minutes), in 1-minute sub-steps. Applying the organs one
 * after another is operator splitting, a standard numerical technique; the
 * error against integrating all terms together is measured by
 * splittingError() and quoted in the README.
 *
 * The honest boundary, restated in the About modal and the README:
 *   Genuinely computed  every flux, every lap: absorption, hepatic output and
 *                       glycogen, uptake, renal spill, secretion, clearance,
 *                       injected insulin absorption, the fasting start state.
 *   Assumed             every parameter below marked ASSUMED. They are chosen
 *                       to land in textbook ranges, not fitted to a person.
 *   Left out            incretins (GLP-1, GIP), exercise, stress hormones,
 *                       fat and protein beyond slowing the stomach.
 */
(function (global) {
  'use strict';

  var BW = 75;            // kg, ASSUMED reference adult
  var VG = 1.88;          // dL/kg glucose distribution volume (Dalla Man 2007)
  var VI_ML = 12000;      // mL insulin distribution volume, ~0.16 L/kg (ASSUMED)
  var MU_PER_U = 1e6 / VI_ML;   // µU/mL added to plasma per unit absorbed: 83.3

  var GB = 90;            // mg/dL, reference fasting glucose
  var IB = 10;            // µU/mL, reference fasting insulin (≈ 60 pmol/L)
  var DT = 10;            // simulated minutes per lap
  var SUB = 1;            // minutes per sub-step inside a station

  /* ---- gut ---------------------------------------------------------------- */
  var F_ABS = 0.9;        // fraction of meal carbohydrate reaching the blood
                          // (Dalla Man 2007 uses f = 0.9)
  function gutRates(speed) {
    /* ASSUMED: one dial from slow (wholegrain, fat, fibre) to fast (a sugary
       drink). Gastric emptying and intestinal absorption both scale with it. */
    return { kempt: 0.004 + 0.016 * speed, kabs: 0.015 + 0.035 * speed };
  }

  /* ---- liver -------------------------------------------------------------- */
  var EGP_B = 2.0;        // mg/kg/min fasting glucose output (textbook ~2)
  var GNG = 0.8;          // mg/kg/min of that from gluconeogenesis (ASSUMED ~40%)
  var K_EGP_G = 0.012;    // ASSUMED: output falls as glucose rises
  var K_EGP_I = 0.055;    // ASSUMED: output falls as insulin rises
  var K_GLUCAGON = 0.06;  // ASSUMED: glucagon kick per mg/dL below 70
  var EGP_MIN = -1.2;     // net hepatic uptake ceiling, mg/kg/min (ASSUMED)
  var EGP_MAX = 4.5;
  var GLYCOGEN_MAX = 110; // g, liver glycogen capacity (textbook ~100-120)

  /* ---- uptake ------------------------------------------------------------- */
  var U_II = 1.0;         // mg/kg/min insulin-independent use at 90 mg/dL
                          // (brain ~0.7 plus red cells; Dalla Man Fsnc = 1)
  var K_II = 30;          // mg/dL, saturation of that use (ASSUMED)
  var KM = 225;           // mg/dL Michaelis constant of muscle/fat uptake
                          // (Dalla Man Km0 = 225.59)
  var VM0 = 3.5;          // gives 1.0 mg/kg/min at 90 mg/dL and basal insulin
  var VMX = 0.24;         // ASSUMED: extra uptake capacity per µU/mL of action
  var P2U = 0.045;        // 1/min, insulin action lags plasma insulin by ~22 min

  /* ---- kidney ------------------------------------------------------------- */
  var KE1 = 0.0005;       // 1/min (Dalla Man 2007)
  var RENAL_T = 180;      // mg/dL threshold (Dalla Man ke2 = 339 mg/kg)

  /* ---- pancreas ----------------------------------------------------------- */
  var N_CLEAR = 0.14;     // 1/min insulin clearance, half-life ≈ 5 min
  var SIG_B = N_CLEAR * IB;   // basal secretion that holds I at IB: 1.4
  var BETA_S = 0.14;      // ASSUMED: second phase, per mg/dL above 90
  var ALPHA = 0.08;       // 1/min, second phase builds over ~20 min
  var K_D = 1.6;          // ASSUMED: first phase, per mg/dL/min of rise

  /* ---- insulin pen -------------------------------------------------------- */
  var KA = 0.025;         // 1/min, two-compartment subcutaneous absorption;
                          // peaks ~50 min, like rapid-acting analogues

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  /* ---- the organs ----------------------------------------------------------
     Each takes the body state s and the parameters p, advances its own terms
     by DT minutes, and returns the change it made to blood glucose (mg/dL). */

  function gut(s, p) {
    var k = gutRates(p.mealSpeed), g0 = s.G, absorbedMg = 0;
    for (var m = 0; m < DT; m += SUB) {
      var e = k.kempt * s.sto;
      var a = k.kabs * s.int;
      s.sto -= e * SUB;
      s.int += (e - a) * SUB;
      var ra = F_ABS * a;                  // mg/kg/min appearing in blood
      s.G += ra / VG * SUB;
      absorbedMg += ra * SUB;
    }
    s.absorbedG += absorbedMg * BW / 1000;
    return s.G - g0;
  }

  function hepaticOutput(s, p) {
    var egp = EGP_B - K_EGP_G * (s.G - GB) - K_EGP_I * p.sensitivity * (s.I - IB);
    if (s.G < 70) egp += K_GLUCAGON * (70 - s.G);   // glucagon
    egp = clamp(egp, EGP_MIN, EGP_MAX);
    /* Glucose made fresh (gluconeogenesis) needs no glycogen. Anything above
       that comes out of the store; anything below it goes into the store. */
    if (s.glycogen <= 0 && egp > GNG) egp = GNG;
    if (s.glycogen >= GLYCOGEN_MAX && egp < GNG) egp = GNG;
    return egp;
  }

  function liver(s, p) {
    var g0 = s.G;
    for (var m = 0; m < DT; m += SUB) {
      var egp = hepaticOutput(s, p);
      s.G += egp / VG * SUB;
      s.glycogen = clamp(s.glycogen - (egp - GNG) * BW / 1000 * SUB, 0, GLYCOGEN_MAX);
      s.egp = egp;
    }
    return s.G - g0;
  }

  function brainUse(G) {
    return U_II * (G / (K_II + G)) / (GB / (K_II + GB));
  }

  function brain(s) {
    var g0 = s.G;
    for (var m = 0; m < DT; m += SUB) {
      var u = brainUse(s.G);
      s.G -= u / VG * SUB;
      s.uii = u;
    }
    s.brainG += (g0 - s.G) * VG * BW / 1000;
    return s.G - g0;
  }

  function muscleUse(s, p) {
    /* Resistance blunts basal uptake as well as the insulin-driven part
       (ASSUMED split: 40% of basal uptake survives any resistance). */
    var vm = Math.max(0.3, VM0 * (0.4 + 0.6 * p.sensitivity) + VMX * p.sensitivity * (s.X - IB));
    return vm * s.G / (KM + s.G);
  }

  function muscle(s, p) {
    var g0 = s.G;
    for (var m = 0; m < DT; m += SUB) {
      s.X += P2U * (s.I - s.X) * SUB;      // insulin action catches up slowly
      var u = muscleUse(s, p);
      s.G -= u / VG * SUB;
      s.uid = u;
    }
    s.muscleG += (g0 - s.G) * VG * BW / 1000;
    return s.G - g0;
  }

  function renalSpill(G) {
    return G > RENAL_T ? KE1 * (G - RENAL_T) * VG : 0;   // mg/kg/min
  }

  function kidney(s) {
    var g0 = s.G;
    for (var m = 0; m < DT; m += SUB) s.G -= renalSpill(s.G) / VG * SUB;
    s.urineG += (g0 - s.G) * VG * BW / 1000;
    return s.G - g0;
  }

  /* The injected insulin sits under the skin and seeps out. Whatever reaches
     the blood this lap is handed on (s.carryU) and joins the plasma in the
     pancreas step, where all insulin entering and leaving is balanced. */
  function depot(s, p) {
    var absorbed = 0, basal = p.basalUph / 60;
    for (var m = 0; m < DT; m += SUB) {
      var out1 = KA * s.sc1, out2 = KA * s.sc2;
      s.sc1 += (basal - out1) * SUB;
      s.sc2 += (out1 - out2) * SUB;
      absorbed += out2 * SUB;
    }
    s.carryU = absorbed;
    return absorbed;
  }

  function pancreas(s, p) {
    var rise = (s.G - s.Gpan) / DT;              // mg/dL per minute since last lap
    var penRate = s.carryU * MU_PER_U / DT;      // injected insulin, µU/mL/min
    var secreted = 0;
    for (var m = 0; m < DT; m += SUB) {
      s.Y += ALPHA * (BETA_S * Math.max(0, s.G - GB) - s.Y) * SUB;
      var first = m === 0 ? K_D * Math.max(0, rise) : 0;   // a burst, once per lap
      var sig = p.beta * (SIG_B + s.Y) + p.beta * first;
      s.I += (sig + penRate - N_CLEAR * s.I) * SUB;
      secreted += sig * SUB;
    }
    s.I = Math.max(0, s.I);
    s.Gpan = s.G;
    s.secreted = secreted;                       // µU/mL secreted this lap
    s.injectedU += s.carryU;
    s.carryU = 0;
    return secreted;
  }

  function heart(s) {
    s.t += DT;
    s.history.push({ t: s.t, G: s.G, I: s.I, glycogen: s.glycogen });
  }

  var LAP = ['gut', 'liver', 'brain', 'muscle', 'kidney', 'depot', 'pancreas', 'heart'];
  var ORGANS = {
    gut: gut, liver: liver, brain: brain, muscle: muscle, kidney: kidney,
    depot: depot, pancreas: pancreas, heart: heart
  };

  /* ---- start state ---------------------------------------------------------
     The body before the meal is not a preset either: it is the steady state
     this body settles into overnight with these parameters, found by running
     the coupled equations for 24 fasting hours. That is why an insulin
     resistant body starts higher. */

  function blank() {
    return {
      t: 0, G: GB, I: IB, X: IB, Y: 0, Gpan: GB,
      sto: 0, int: 0, sc1: 0, sc2: 0, carryU: 0,
      glycogen: 60,          // g after an overnight fast (ASSUMED, ~half full)
      egp: EGP_B, uii: U_II, uid: 1, secreted: 0,
      absorbedG: 0, brainG: 0, muscleG: 0, urineG: 0, injectedU: 0,
      history: []
    };
  }

  /* All terms together, small steps. Used for the fasting state and as the
     reference splittingError() compares against. */
  function coupledStep(s, p, h) {
    var k = gutRates(p.mealSpeed);
    var e = k.kempt * s.sto, a = k.kabs * s.int;
    var egp = hepaticOutput(s, p);
    var dG = (F_ABS * a + egp - brainUse(s.G) - muscleUse(s, p) - renalSpill(s.G)) / VG;
    var out1 = KA * s.sc1, out2 = KA * s.sc2;
    var rise = dG > 0 ? dG : 0;
    var sig = p.beta * (SIG_B + s.Y + K_D * rise / DT);
    s.sto -= e * h; s.int += (e - a) * h;
    s.sc1 += (p.basalUph / 60 - out1) * h; s.sc2 += (out1 - out2) * h;
    s.Y += ALPHA * (BETA_S * Math.max(0, s.G - GB) - s.Y) * h;
    s.X += P2U * (s.I - s.X) * h;
    s.I = Math.max(0, s.I + (sig + out2 * MU_PER_U - N_CLEAR * s.I) * h);
    s.glycogen = clamp(s.glycogen - (egp - GNG) * BW / 1000 * h, 0, GLYCOGEN_MAX);
    s.G += dG * h;
    s.t += h;
  }

  function fasting(p) {
    var s = blank();
    var q = copy(p); q.bolusU = 0;
    /* basal insulin from a pen is already in steady state overnight */
    s.sc1 = s.sc2 = q.basalUph / 60 / KA;
    /* The glycogen store is held fixed while settling: how full it is after
       the night is an assumption (see blank()), not something to drain. */
    var glyc = s.glycogen;
    for (var m = 0; m < 24 * 60; m += 0.5) { coupledStep(s, q, 0.5); s.glycogen = glyc; }
    s.t = 0; s.Gpan = s.G; s.Y = BETA_S * Math.max(0, s.G - GB);
    return s;
  }

  /* The meal and the bolus go in at t = 0. */
  function start(p) {
    var s = fasting(p);
    s.sto = p.carbs * 1000 / BW;      // mg/kg in the stomach
    s.int = 0;
    s.sc1 += p.bolusU;
    s.G0 = s.G;
    s.history = [{ t: 0, G: s.G, I: s.I, glycogen: s.glycogen }];
    return s;
  }

  function step(s, p, organ) { return ORGANS[organ](s, p); }

  /* A whole run, organ by organ, exactly as the lorry does it. Used for the
     comparison curve and by the node checks. */
  function runLaps(p, laps) {
    var s = start(p);
    for (var l = 0; l < laps; l++) {
      for (var i = 0; i < LAP.length; i++) {
        if (LAP[i] === 'kidney' && s.G <= RENAL_T) continue;   // the bypass
        step(s, p, LAP[i]);
      }
    }
    return s;
  }

  function splittingError(p, laps) {
    var a = runLaps(p, laps);
    var b = start(p), worst = 0, j = 1;
    for (var m = 0; m < laps * DT; m += 0.25) {
      coupledStep(b, p, 0.25);
      if (Math.abs(b.t - a.history[j].t) < 1e-6) {
        worst = Math.max(worst, Math.abs(b.G - a.history[j].G));
        j++;
      }
    }
    return worst;
  }

  /* ---- summaries ---------------------------------------------------------- */

  function summary(hist) {
    var peak = hist[0], above140 = 0, above180 = 0, below70 = 0, back = null;
    for (var i = 1; i < hist.length; i++) {
      var h = hist[i];
      if (h.G > peak.G) peak = h;
      if (h.G > 140) above140 += DT;
      if (h.G > 180) above180 += DT;
      if (h.G < 70) below70 += DT;
    }
    for (i = hist.length - 1; i > 0; i--) {
      if (hist[i].t <= peak.t) break;
      if (hist[i].G < 140 && hist[i - 1].G >= 140) { back = hist[i].t; break; }
    }
    return { peak: peak.G, peakT: peak.t, above140: above140, above180: above180,
             below70: below70, back140: back };
  }

  /* ---- people --------------------------------------------------------------
     ASSUMED profiles, chosen to show the mechanism, not to describe anyone. */
  var PRESETS = {
    healthy:   { label: 'Gesund',             sensitivity: 1.0,  beta: 1.0, bolusU: 0, basalUph: 0 },
    type2:     { label: 'Typ 2',              sensitivity: 0.3,  beta: 0.4, bolusU: 0, basalUph: 0 },
    type1:     { label: 'Typ 1 mit Bolus',    sensitivity: 1.0,  beta: 0,   bolusU: 7, basalUph: 0.9 },
    missed:    { label: 'Typ 1 ohne Bolus',   sensitivity: 1.0,  beta: 0,   bolusU: 0, basalUph: 0.9 }
  };

  function defaults() {
    return { carbs: 75, mealSpeed: 0.55, sensitivity: 1.0, beta: 1.0, bolusU: 0, basalUph: 0 };
  }

  function copy(o) { var r = {}; for (var k in o) r[k] = o[k]; return r; }

  function mmol(G) { return G / 18.016; }
  function fmtG(G) { return Math.round(G) + ' mg/dL'; }
  /* German decimal comma for everything shown to the reader */
  function num(v, d) { return v.toFixed(d).replace('.', ','); }
  function fmtT(min) {
    var h = Math.floor(min / 60), m = Math.round(min % 60);
    return h + ':' + (m < 10 ? '0' : '') + m;
  }

  global.Body = {
    BW: BW, VG: VG, GB: GB, IB: IB, DT: DT, RENAL_T: RENAL_T, GLYCOGEN_MAX: GLYCOGEN_MAX,
    MU_PER_U: MU_PER_U, LAP: LAP, PRESETS: PRESETS,
    defaults: defaults, start: start, step: step, runLaps: runLaps,
    splittingError: splittingError, summary: summary,
    brainUse: brainUse, hepaticOutput: hepaticOutput,
    mmol: mmol, fmtG: fmtG, fmtT: fmtT, num: num, copy: copy,
    gutRates: gutRates
  };
})(typeof window !== 'undefined' ? window : globalThis);
