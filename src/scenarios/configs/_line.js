/**
 * Shared SMT line topology — 5 gateways, 9 machines.
 *
 * Extracted verbatim from the legacy generate_realistic_data.js (GATEWAYS
 * lines 17-23, MACHINES lines 26-99) so the parametric "normal" scenario
 * matches the legacy generator's output exactly when seeded.
 *
 * Pin transition convention:
 * - "first" = the value the pin holds *before* a board crosses
 * - "last"  = the value the pin holds *after* a board crosses
 * Consumer's transition rule: prev[pin] === first AND curr[pin] === last
 *
 * Shared pins (e.g. M1 exit + M2 entry on the same gw/pin) self-recover
 * because the next machine inverts the value. Non-shared pins (M1 entry,
 * M9 exit) require an explicit recovery event.
 */

const GATEWAYS = [
  { id: "gw932", mac: "C4DEE2AA79A8" },
  { id: "gw933", mac: "3C8A1F563CA4" },
  { id: "gw934", mac: "3C8A1F173250" },
  { id: "gw935", mac: "3C8A1F17FBB8" },
  { id: "gw936", mac: "3C8A1F56856C" },
];

// Each machine has an `errorPin` mapped from the IoTrack mes_machine table
// (smema_failed_gateway_id + smema_failed_data). Active-low: pin held at 1
// during normal operation; pulse to 0 triggers a BOARD_FAILED event in the
// new_smt_analysis consumer (src/system_functions/smema/new_smt_analysis.ts).
const MACHINES = [
  {
    name: "M1",
    id: 1,
    entry: { gwIdx: 0, pin: "smema_in5", first: 1, last: 0 },
    exit: { gwIdx: 0, pin: "smema_in2", first: 0, last: 1 },
    errorPin: { gwIdx: 0, pin: "smema_in3" },
    cycleMean: 450,
    cycleStd: 20,
  },
  {
    name: "M2",
    id: 19,
    entry: { gwIdx: 0, pin: "smema_in2", first: 1, last: 0 },
    exit: { gwIdx: 1, pin: "smema_in5", first: 0, last: 1 },
    errorPin: { gwIdx: 1, pin: "smema_in6" },
    cycleMean: 460,
    cycleStd: 18,
  },
  {
    name: "M3",
    id: 12,
    entry: { gwIdx: 1, pin: "smema_in5", first: 1, last: 0 },
    exit: { gwIdx: 1, pin: "smema_in2", first: 0, last: 1 },
    errorPin: { gwIdx: 1, pin: "smema_in3" },
    cycleMean: 440,
    cycleStd: 22,
  },
  {
    name: "M4",
    id: 20,
    entry: { gwIdx: 1, pin: "smema_in2", first: 1, last: 0 },
    exit: { gwIdx: 2, pin: "smema_in5", first: 0, last: 1 },
    errorPin: { gwIdx: 2, pin: "smema_in6" },
    cycleMean: 465,
    cycleStd: 15,
  },
  {
    name: "M5",
    id: 16,
    entry: { gwIdx: 2, pin: "smema_in5", first: 1, last: 0 },
    exit: { gwIdx: 2, pin: "smema_in2", first: 0, last: 1 },
    errorPin: { gwIdx: 2, pin: "smema_in3" },
    cycleMean: 455,
    cycleStd: 25,
  },
  {
    name: "M6",
    id: 21,
    entry: { gwIdx: 2, pin: "smema_in2", first: 1, last: 0 },
    exit: { gwIdx: 3, pin: "smema_in5", first: 0, last: 1 },
    errorPin: { gwIdx: 3, pin: "smema_in6" },
    cycleMean: 445,
    cycleStd: 20,
  },
  {
    name: "M7",
    id: 17,
    entry: { gwIdx: 3, pin: "smema_in5", first: 1, last: 0 },
    exit: { gwIdx: 3, pin: "smema_in2", first: 0, last: 1 },
    errorPin: { gwIdx: 3, pin: "smema_in3" },
    cycleMean: 470,
    cycleStd: 18,
  },
  {
    name: "M8",
    id: 22,
    entry: { gwIdx: 3, pin: "smema_in2", first: 1, last: 0 },
    exit: { gwIdx: 4, pin: "smema_in5", first: 0, last: 1 },
    errorPin: { gwIdx: 4, pin: "smema_in6" },
    cycleMean: 455,
    cycleStd: 15,
  },
  {
    name: "M9",
    id: 18,
    entry: { gwIdx: 4, pin: "smema_in5", first: 1, last: 0 },
    exit: { gwIdx: 4, pin: "smema_in2", first: 0, last: 1 },
    errorPin: { gwIdx: 4, pin: "smema_in3" },
    cycleMean: 460,
    cycleStd: 20,
  },
];

/**
 * Initial dynamic pin states per gateway.
 *
 * - smema_in2/in5: machine entry/exit signals. gw0 starts with in5=1
 *   because M1's entry pin is at "first"=1; all other gateways start at 0.
 * - smema_in3/in6: error/alarm pins. Default 1 because the IoTrack
 *   new_smt_analysis consumer treats these as **active-low**: pin 0
 *   means BOARD_FAILED. Healthy line = pin held high (1). Error inject
 *   handlers must do 1→0→1 to model a single error event.
 *   Mapping (from IoTrack mes_machine table):
 *     gw0 in3 → M1   gw1 in6 → M2   gw1 in3 → M3
 *     gw2 in6 → M4   gw2 in3 → M5   gw3 in6 → M6
 *     gw3 in3 → M7   gw4 in6 → M8   gw4 in3 → M9
 *
 * Pins not listed here default to 0 in MessageBuilder._initGatewayStates.
 */
const INITIAL_PIN_STATES = {
  [GATEWAYS[0].mac]: { smema_in2: 0, smema_in3: 1, smema_in5: 1, smema_in6: 1 },
  [GATEWAYS[1].mac]: { smema_in2: 0, smema_in3: 1, smema_in5: 0, smema_in6: 1 },
  [GATEWAYS[2].mac]: { smema_in2: 0, smema_in3: 1, smema_in5: 0, smema_in6: 1 },
  [GATEWAYS[3].mac]: { smema_in2: 0, smema_in3: 1, smema_in5: 0, smema_in6: 1 },
  [GATEWAYS[4].mac]: { smema_in2: 0, smema_in3: 1, smema_in5: 0, smema_in6: 1 },
};

module.exports = {
  gateways: GATEWAYS,
  machines: MACHINES,
  initialPinStates: INITIAL_PIN_STATES,
};
