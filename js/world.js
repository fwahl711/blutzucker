/* world.js: the static place — routes, stations, districts, buildings, props.
 *
 * Nothing here animates and nothing here computes the lesson. This file only
 * answers "where is everything, and what does each place mean".
 *
 * The town is one loop because blood is one loop. The lorry drives it once per
 * lap, and a lap is ten minutes of body time, so the loop in the road is the
 * time step of the model. The one fork is the kidney: above 180 mg/dL the road
 * runs through the weir, below it the lorry takes the bypass.
 *
 * Two contracts the rest of the code depends on:
 *   routes[name]      a polyline the lorry drives, parameterised by distance
 *   stations[name]    distances along that polyline that fire a model step
 */
(function (global) {
  'use strict';

  var Iso = global.Iso;
  var makeRoute = Iso.makeRoute;

  /* ---- routes ------------------------------------------------------------ */

  /* From the heart along the top of the town and down the east side. */
  var MAIN = makeRoute([
    [10, 8],       // 0 leaving the heart
    [17, 8],       // 1 gut mill
    [28, 8],       // 2 liver granary
    [39, 8],       // 3 brain tower
    [46, 8],       // 4 corner
    [46, 17],      // 5 muscle yard
    [46, 23]       // 6 the fork: weir or bypass
  ]);

  /* Below the renal threshold the kidney takes nothing back out of the blood
     that it did not return, so the lorry skips it. */
  var BYPASS = makeRoute([
    [46, 23],
    [46, 32]
  ]);

  var KIDNEY = makeRoute([
    [46, 23],
    [52, 23],      // 1 corner
    [52, 28],      // 2 kidney weir
    [52, 32],      // 3 corner
    [46, 32]       // 4 rejoins the bypass
  ]);

  /* Home along the south side and up the west side to the heart. */
  var RET = makeRoute([
    [46, 32],      // 0 junction
    [33, 32],      // 1 pen depot
    [21, 32],      // 2 pancreas works
    [8, 32],       // 3 corner
    [8, 10],       // 4
    [10, 8]        // 5 heart pump: the lap closes, the clock advances
  ]);

  /* `dwell` is how long the lorry waits once the reader has already read this
     district. The much longer first-visit stop is derived from the length of
     the write-up; see readSeconds() below. */
  function station(route, idx, id, dwell) {
    return { dist: route.cum[idx], id: id, dwell: dwell == null ? 0.8 : dwell };
  }

  var STATIONS = {
    main: [
      station(MAIN, 1, 'gut', 1.0),
      station(MAIN, 2, 'liver', 1.0),
      station(MAIN, 3, 'brain', 0.6),
      station(MAIN, 5, 'muscle', 1.0)
    ],
    bypass: [],
    kidney: [
      station(KIDNEY, 2, 'kidney', 1.2)
    ],
    ret: [
      station(RET, 1, 'depot', 0.6),
      station(RET, 2, 'pancreas', 1.0),
      station(RET, 5, 'heart', 0.8)
    ]
  };

  var STATION_TO_DISTRICT = {
    gut: 'gut', liver: 'liver', brain: 'brain', muscle: 'muscle',
    kidney: 'kidney', depot: 'depot', pancreas: 'pancreas', heart: 'heart'
  };

  /* ---- palette ----------------------------------------------------------- */

  var C = {
    blood:  '#b0473f',
    ochre:  '#c2913c',
    liver:  '#8f5a3a',
    violet: '#6f63a8',
    rose:   '#b05470',
    teal:   '#3f8a86',
    blue:   '#3f6fa8',
    green:  '#5f8a52',
    steel:  '#4a7a9b',
    ink:    '#4a4540',
    paper:  '#e5e1d5',
    road:   '#c9b9b0',
    roadTop:'#dccbc2',
    insulin:'#3f6fa8',
    sugar:  '#fbf8ef'
  };

  /* ---- districts (clickable, narrated) ----------------------------------- */

  var DISTRICTS = [
    {
      id: 'heart', name: 'Herzpumpe', x: 6, y: 6, r: 4.2, color: C.blood,
      tag: 'Eine Runde = 10 Minuten',
      short: 'Blut umrundet den Körper etwa einmal pro Minute. Hier steht eine Runde für zehn Minuten Körperzeit.',
      body: 'Die Stadt ist ein einziger Kreis, weil das Blut ein Kreislauf ist: Was ein Organ hinzufügt oder entnimmt, bekommen alle anderen zu spüren. Echtes Blut braucht etwa eine Minute pro Umlauf; eine Runde hier steht für zehn Minuten, 24 Runden also für vier Stunden nach dem Essen. Die weißen Würfel auf dem Laster sind die im Körper gelöste Glukose, einer pro 2 g. Die blauen Marken sind der Insulinspiegel.'
    },
    {
      id: 'gut', name: 'Darmmühle', x: 17, y: 5, r: 4.2, color: C.ochre,
      tag: 'Mahlzeit → Glukose',
      short: 'Stärke und Zucker werden zu Glukose, aber nur so schnell, wie der Magen sie durchlässt.',
      body: 'Eine Mahlzeit mit 75 g Kohlenhydraten erreicht das Blut nicht auf einmal. Der Magen gibt sie portionsweise ab, der Dünndarm spaltet Stärke in Glukose und nimmt etwa 90 Prozent davon auf. Die beiden Silos zeigen die Gramm, die noch warten. Das Tempo ist der Hebel: Ein Softdrink verlässt den Magen viel schneller als Vollkornbrot mit Fett. Stell den Regler Mahlzeit auf schnell, und die Spitze steigt deutlich, bei gleicher Kohlenhydratmenge.'
    },
    {
      id: 'liver', name: 'Leberspeicher', x: 28, y: 5, r: 4.4, color: C.liver,
      tag: 'Speichern oder abgeben',
      short: 'Die Leber ist Zuckerfabrik und Zuckerlager zugleich, und das Insulin entscheidet, welches von beiden.',
      body: 'Zwischen den Mahlzeiten gibt die Leber pro Kilogramm Körpergewicht etwa 2 mg Glukose pro Minute ab, teils aus ihrem Glykogenspeicher, teils frisch hergestellt. Steigt nach dem Essen das Insulin, hört sie auf abzugeben und beginnt zu speichern; die Säcke neben dem Speicher sind ihr Glykogen, einer pro 10 g, bis etwa 110 g. Unter 70 mg/dL drückt Glukagon in die Gegenrichtung. Bei Typ-2-Diabetes überhört die Leber das Insulin und gibt weiter ab.'
    },
    {
      id: 'brain', name: 'Hirnturm', x: 39, y: 5, r: 4.0, color: C.violet,
      tag: 'Ständiger Bedarf',
      short: 'Das Gehirn verbrennt ständig Glukose und braucht dafür kein Insulin.',
      body: 'Rund 120 g Glukose am Tag gehen an das Gehirn, etwa 5 g pro Stunde, ob mit oder ohne Insulin. Rote Blutkörperchen machen es genauso. Zusammen ziehen sie etwa 1 mg pro Kilogramm und Minute ab, und deshalb darf der Blutzucker nie zu tief fallen: Unter etwa 55 mg/dL wird der Brennstoff knapp, und die Kuppel auf dem Turm wird dunkler. Ein Hoch schadet über Jahre, ein Tief innerhalb von Minuten.'
    },
    {
      id: 'muscle', name: 'Muskelhalle', x: 41.5, y: 17, r: 4.4, color: C.rose,
      tag: 'Insulin öffnet die Tür',
      short: 'Muskel- und Fettzellen nehmen Glukose im Verhältnis zur Insulinwirkung auf, mit Verzögerung.',
      body: 'Muskel- und Fettzellen halten ihre Glukosetüren, die GLUT4-Transporter, meist im Zellinneren. Insulin holt sie an die Oberfläche, sodass die Aufnahme nach dem Essen von etwa 1 auf 5 mg pro Kilogramm und Minute steigt; die offenen Tore der Halle zeigen es. Die Wirkung hinkt dem Insulin im Blut etwa 20 Minuten hinterher. Zieh die Empfindlichkeit herunter: Die Marken kommen an, aber weniger Tore öffnen sich. Das ist Insulinresistenz.'
    },
    {
      id: 'kidney', name: 'Nierenwehr', x: 49, y: 27.5, r: 3.6, color: C.teal,
      tag: 'Überlauf ab 180',
      short: 'Die Niere verliert nur dann Zucker, wenn das Blut so voll ist, dass es überläuft.',
      body: 'Die Nieren filtern etwa 180 Liter Plasma am Tag und holen normalerweise jedes Gramm Glukose zurück. Ihre Pumpen sind bei rund 180 mg/dL ausgelastet. Darunter nimmt der Laster die Umgehung; darüber führt die Straße durch das Wehr, und Glukose fließt in den Urin ab, Wasser mit ihr. Daher der Name Diabetes mellitus, honigsüßer Durchfluss, und der Durst. Ein Sicherheitsventil, kein Regler: Selbst ein schlechter Nachmittag kostet nur ein, zwei Gramm.'
    },
    {
      id: 'depot', name: 'Pen-Depot', x: 33, y: 28, r: 4.0, color: C.blue,
      tag: 'Gespritztes Insulin',
      short: 'Insulin aus dem Pen liegt unter der Haut und sickert über Stunden ins Blut.',
      body: 'Bei Typ-1-Diabetes bildet die Bauchspeicheldrüse kein Insulin, also kommt es aus dem Pen. Unter die Haut gespritzt, wirkt ein schnelles Insulin nach 10 bis 20 Minuten, erreicht nach etwa 50 seinen Höhepunkt und hält 3 bis 5 Stunden. Die zwei Tanks enthalten die Einheiten, die noch unter der Haut liegen. Wähle Typ 1 und zieh am Bolus: zu wenig, und die Kurve steigt über 180, zu viel, und sie fällt später unter 70.'
    },
    {
      id: 'pancreas', name: 'Pankreaswerk', x: 21, y: 28, r: 4.4, color: C.green,
      tag: 'Glukose → Insulin',
      short: 'Die Betazellen messen in jeder Runde die Glukose und antworten binnen Minuten mit Insulin.',
      body: 'Rund eine Million Inseln aus Betazellen geben ein basales Rinnsal ab, einen schnellen Schub, wenn die Glukose steigt, und eine langsamere zweite Phase, die mit der Höhe der Glukose wächst. Insulin hat eine Halbwertszeit von etwa 5 Minuten, die Marken auf dem Laster sind also immer eine frische Antwort auf die aktuelle Glukose. Bei Typ 1 sind diese Zellen zerstört, bei Typ 2 antworten sie zu schwach und zu spät. Zieh die Betazellen herunter.'
    }
  ];

  var DISTRICT_BY_ID = {};
  DISTRICTS.forEach(function (d) { DISTRICT_BY_ID[d.id] = d; });

  /* First-visit stop, in seconds, scaled to how much there is to read. */
  function readSeconds(stationId) {
    var d = DISTRICT_BY_ID[STATION_TO_DISTRICT[stationId] || stationId];
    if (!d) return 9;
    var words = (d.short + ' ' + d.body).split(/\s+/).length;
    return Math.min(26, Math.max(9, words / 3.8 + 3.5));
  }

  /* ---- the glucose fence in the middle of the loop ---------------------

     One column per lap, standing on a line across the plaza: time runs along
     +x, glucose is height. A wall behind the columns carries the target band
     and the renal threshold, so a column that pokes through the dashed line is
     a lap the kidney spent spilling. */
  var CHART = { x0: 14, y: 20, wallY: 19.2, lapW: 1.0, mgPerZ: 64, tMax: 240, gMax: 320 };
  function chartX(tMin) { return CHART.x0 + CHART.lapW * tMin / 10; }
  function chartZ(G) { return Math.max(0, Math.min(CHART.gMax, G)) / CHART.mgPerZ; }

  /* ---- buildings and props ----------------------------------------------- */

  var buildings = [];
  var props = [];

  function put(o) { buildings.push(o); return o; }

  function block(x, y, o) {
    put({
      x: x, y: y, z: 0, w: o.w, d: o.d, h: o.h, color: o.color,
      roof: o.roof, roofH: o.roofH,
      windows: { cols: o.cols || 3, seed: Math.round(x * 7 + y * 13), color: o.lit }
    });
  }

  function distToRoutes(x, y) {
    var best = 1e9;
    [MAIN, BYPASS, KIDNEY, RET].forEach(function (r) {
      r.segs.forEach(function (s) {
        var vx = s.b.x - s.a.x, vy = s.b.y - s.a.y;
        var t = ((x - s.a.x) * vx + (y - s.a.y) * vy) / (vx * vx + vy * vy);
        t = Math.max(0, Math.min(1, t));
        var d = Math.hypot(x - (s.a.x + vx * t), y - (s.a.y + vy * t));
        if (d < best) best = d;
      });
    });
    return best;
  }

  /* Glycogen sacks beside the granary: one per 10 g in the liver. */
  var SACK_MAX = 11;
  function sackPos(i) {
    var col = i % 6, row = (i / 6) | 0;
    return { x: 24.6 + col * 1.0, y: 5.4 + row * 0.9 };
  }

  function build() {
    if (buildings.length) return;

    /* -- Heart Pump: a pump house outside the north-west corner ----------- */
    put({ kind: 'heart', x: 3.6, y: 3.6, color: C.blood });
    block(1.6, 9.2, { w: 2.4, d: 2.6, h: 1.8, color: '#d8c2bc', cols: 2, lit: C.blood, roof: '#b29790', roofH: 0.5 });

    /* -- Gut Mill: dining hall, then the stomach and intestine silos ------ */
    block(10.6, 1.8, { w: 3.0, d: 2.6, h: 2.0, color: '#e2d2b0', cols: 3, lit: C.ochre, roof: '#c4a878', roofH: 0.7 });
    put({ kind: 'silos', x: 17.5, y: 4.0, color: C.ochre });

    /* -- Liver Granary: the hall and its glycogen sacks ------------------- */
    put({
      x: 24.4, y: 1.4, z: 0, w: 6.0, d: 3.0, h: 2.4, color: '#c9a58c',
      panels: { cols: 6, seed: 9, color: '#e8d2c2' }, rooftop: C.liver
    });

    /* -- Brain Tower ------------------------------------------------------- */
    put({ kind: 'brain', x: 39.4, y: 3.4, color: C.violet });

    /* -- Muscle Yard: a long hall inside the loop, doors toward the road ---
       It stands on the far side of the east road (smaller x), so it can never
       hide the lorry there; against the north road its top sits below the
       carriageway on screen, so the (w + d) / 2 rule holds there too. */
    put({ kind: 'gym', x: 39.2, y: 14.6, color: C.rose });

    /* -- Kidney Weir: a small filter house inside the fork, and the tank --- */
    put({ kind: 'weir', x: 48.6, y: 26.2, color: C.teal });
    put({ kind: 'tank', x: 55.0, y: 28.0, color: C.teal });

    /* -- Pen Depot: a clinic with the subcutaneous tanks ------------------- */
    put({ kind: 'pen', x: 33.0, y: 27.6, color: C.blue });

    /* -- Pancreas Works: islet domes and the key press --------------------- */
    put({ kind: 'islets', x: 21.0, y: 27.4, color: C.green });

    /* -- scenery ----------------------------------------------------------- */
    var spots = [
      [5, 14], [3, 20], [5, 26], [3, 34], [12, 36], [26, 36], [40, 36], [50, 36],
      [55, 34], [55, 22], [52, 16], [55, 10], [50, 4], [44, 2], [33, 2], [21, 1.5],
      [6, 30], [14, 28.5], [40, 27], [44, 12], [11, 12], [11, 21]
    ];
    spots.forEach(function (s, i) {
      if (distToRoutes(s[0], s[1]) < 2.6) return;
      var n = Iso.hash2(s[0] * 10, s[1] * 10, 3);
      if (n < 0.3 && s[1] > 30) {
        block(s[0], s[1], {
          w: 1.8 + n * 1.6, d: 1.6 + n, h: 1.2 + n * 1.6,
          color: '#d8cfbe', cols: 2, lit: '#8b9aa4', roof: '#b09a86', roofH: 0.5
        });
      } else {
        props.push({ kind: 'tree', x: s[0], y: s[1], seed: i });
      }
    });
  }

  global.World = {
    GW: 58, GH: 40,
    routes: { main: MAIN, bypass: BYPASS, kidney: KIDNEY, ret: RET },
    stations: STATIONS,
    districts: DISTRICTS,
    districtById: DISTRICT_BY_ID,
    stationToDistrict: STATION_TO_DISTRICT,
    readSeconds: readSeconds,
    buildings: buildings,
    props: props,
    palette: C,
    chart: CHART, chartX: chartX, chartZ: chartZ,
    sackPos: sackPos, SACK_MAX: SACK_MAX,
    distToRoutes: distToRoutes,
    build: build
  };
})(window);
