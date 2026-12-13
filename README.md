# Blutzucker

An isometric town that runs one meal through the body in real time. The town is
one loop, because blood is one loop. A red lorry circles it, and each lap stands
for ten minutes of body time. The lorry carries the actual glucose (white cubes,
one per 2 g) and the actual insulin level (blue tokens, one per 8 µU/mL) past the
**Gut Mill** (the meal enters the blood), the **Liver Granary** (stores or
releases glucose), the **Brain Tower** and the **Muscle Yard** (use it), the
**Kidney Weir** (a fork in the road that only opens above 180 mg/dL), the **Pen
Depot** (injected insulin), the **Pancreas Works** (glucose in, insulin out) and
the **Heart Pump**, where the lap and the clock close. A run is one meal and
four hours: 24 laps. In the middle of the town, a fence of columns grows one
column per lap: the glucose curve of this run.

Four people can eat the meal: healthy, type 2 (insulin resistance plus tired
beta cells), type 1 with a bolus, and type 1 with the bolus forgotten. Any of
them can be tuned with the sliders.

Pure static site. No build step, no dependencies, no network calls.

**Not medical advice.** Do not use any number here to choose an insulin dose.

## Run it

Open `index.html` in a browser, or serve it:

```
python3 -m http.server 8000
# → http://localhost:8000
```

Add `?preset=type2`, `?preset=type1` or `?preset=missed` to the address to
start with a different person.

## Controls

| | |
|---|---|
| **Space** | play / pause (holds a reading stop indefinitely) |
| **S** | advance exactly one station |
| **R** | reset and replay the slow tour |
| **F** | toggle camera follow |
| **L** | toggle labels |
| drag / scroll | pan / zoom; ⤢ or double-click fits the whole town |
| click a station | pin its write-up; click empty ground to resume |

| Slider | Model parameter | When it acts |
|---|---|---|
| Carbs | grams of carbohydrate put in the stomach at t = 0 | on release: the meal is eaten again |
| Meal speed | gastric emptying and absorption rates | next Gut Mill visit |
| Sensitivity | insulin sensitivity of muscle, fat and liver | next station |
| Beta cells | insulin secretion capacity | next Pancreas Works visit |
| Bolus | rapid-acting units injected with the meal | on release: the meal is eaten again |

The fasting start state is recomputed for the current person on every Run.

## Pacing

The first time the lorry reaches a station it stops for as long as the write-up
takes to read: `words / 3.8 + 3.5` seconds, clamped to 9–26 s. Every station on
the loop is between 68 and 72 words, about 25 s per stop, so the first lap takes
about 3½ minutes. After the first lap everything on the loop has been explained,
and the remaining 23 laps run at speed, about 5 s each. The Kidney Weir is only
on the route when glucose is above 180 mg/dL. It gets its full reading stop the
first time it opens, even mid-fast-forward, because reading stops are scaled by
the Speed slider only. What has been read survives **Run**; **Reset (⟲)**
replays the slow tour.

## Stations

| Route | Station | Model step (`js/model.js`) |
|---|---|---|
| main | Gut Mill | `gut()`: stomach → gut → blood, Ra = 0.9 · k_abs · Q_gut |
| main | Liver Granary | `liver()`: hepatic glucose output or net uptake, glycogen balance, glucagon below 70 |
| main | Brain Tower | `brain()`: insulin-independent use, ~1 mg/kg/min |
| main | Muscle Yard | `muscle()`: insulin action X catches up with I; Michaelis–Menten uptake |
| kidney (if G > 180) | Kidney Weir | `kidney()`: renal spill 0.0005 · (G − 180) · V_G |
| ret | Pen Depot | `depot()`: two-compartment subcutaneous absorption, basal + bolus |
| ret | Pancreas Works | `pancreas()`: basal, first and second phase secretion; injected insulin joins; clearance |
| ret | Heart Pump | `heart()`: t += 10 min, one point on the curve |

The fork is the one branch in the state machine, in `advanceRoute()` in
`js/sim.js`.

## How much of it is real

**Genuinely computed, live, in the browser.** A compartment model of glucose
and insulin in the family of the Bergman minimal model and the UVA/Padova meal
model (Dalla Man, Rizza & Cobelli, 2007), in `js/model.js`:

- gastric emptying and intestinal absorption of the meal, with 90% bioavailability
- liver glucose output, which falls with rising glucose and insulin, turns into
  net uptake after a meal, keeps a glycogen balance in grams, and gets a
  glucagon push below 70 mg/dL
- steady, insulin-independent use by brain and red cells
- Michaelis–Menten uptake by muscle and fat, rising with insulin action, which
  lags plasma insulin with a 22-minute time constant
- renal spill above 180 mg/dL
- insulin secretion with a basal, a first-phase and a second-phase component,
  and clearance with a 5-minute half-life
- two-compartment absorption of injected insulin (peak near 50 min)
- the fasting start: the steady state this body reaches after 24 simulated hours
  without food, so an insulin-resistant body starts higher
- the dashed "healthy" comparison curve and the done-card comparison: the same
  model rerun with the healthy preset (`Sim.referenceRun()`)

The cubes, tokens, gauge, silos, sacks, tanks, muscle-hall doors and columns are
all read from the model state each frame.

**Scaled down.** Time: real blood circles in about a minute, here one lap is ten
minutes. Each organ applies its own ten minutes in turn, in one-minute sub-steps
(operator splitting). Against integrating all terms together
(`Body.splittingError()`), the largest gap over the four hours is 6.1 mg/dL for
healthy, 9.2 for type 2, 16.6 for type 1 with a bolus and 12.0 for type 1
without one. One 75 kg body, one meal, one plasma compartment.

**Assumed.** Every parameter marked `ASSUMED` in `js/model.js`. They are tuned
so the healthy preset lands where textbook glucose tolerance curves land (75 g:
peak 152 mg/dL at 50 min, back under 140 at 80 min, 95 at two hours). The type 2
preset ends two hours at 234 mg/dL, above the 200 mg/dL diagnostic line. These
are illustrations, not fits to any person. The weakest assumptions are the
split of basal uptake that resistance can and cannot touch (40% untouchable),
the strength of the glucagon term, 60 g of liver glycogen at breakfast, and the
single meal speed dial.

**Left out.** The incretins GLP-1 and GIP, exercise, stress hormones, the dawn
effect, fat and protein beyond slowing the stomach, and counter-regulation
other than glucagon. A small splitting bias also makes a body with no meal
drift about 4 mg/dL below its fasting value over four hours.

**Scenery.** The buildings, trees and roads. Treat the town as an illustration
and the numbers on the panel as the lesson.

## Files

```
index.html          markup, controls, About modal with the fidelity ledger
css/styles.css      light print-like UI: full-screen canvas, floating panels
js/iso.js           engine: projection, solids, routes
js/model.js         the physiology: organs, fasting state, presets, summaries
js/world.js         routes, stations, districts and their write-ups, buildings
js/sim.js           engine: state machine, pacing, the kidney fork
js/render.js        sorted painter's pass, landmarks, lorry, glucose fence, labels
js/ui.js            panel, presets, sliders, curve, interpretation sentence
js/main.js          engine: camera, input, frame loop
smoke.mjs           headless check (Playwright): node smoke.mjs <url>
```

## Architecture notes

- **One lap is one model time step.** Stations call `Body.step(state, p, organ)`;
  the order of the stations in `world.js` is the order of the operator split.
- **The fork** is decided at the end of the `main` route from the current
  glucose. Below 180 the kidney term is zero anyway, so the bypass costs nothing
  but makes the threshold visible.
- **The fence** in the middle of the loop is in the sorted pass: the back wall
  sorts by its far end, each column by its own position.
- **Occlusion:** big landmarks stand on the far side of the road they belong to
  (smaller x + y), so they can never hide the lorry. See the skill's
  `references/isometric-drawing.md`.
- **Smoke test:** a healthy run never opens the weir, so test with
  `?preset=missed` to see every station fire:
  `node smoke.mjs "http://localhost:8000/?preset=missed" --steps 220`.
