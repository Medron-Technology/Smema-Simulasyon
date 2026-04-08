/**
 * Error injection demo: M3, M5, and M7 each see scheduled BOARD_FAILED events.
 *
 * Expected consumer behavior (IoTrack new_smt_analysis.ts):
 *  - M3: 3 BOARD_FAILED events (boards 5, 12, 20) on gw1.smema_in3
 *  - M5: 2 BOARD_FAILED events (boards 8, 22) on gw2.smema_in3
 *  - M7: 1 BOARD_FAILED event  (board 15)        on gw3.smema_in3
 *  - Total 6 BOARD_FAILED events expected
 *  - All other machines: 35 entries + 35 exits as normal (engine Verifier
 *    should still PASS — error pulses are placed in quiet windows of the
 *    machine cycle so they don't collide with in2/in5 transitions).
 *
 * Use this to validate that IoTrack correctly attributes failures to the
 * right machine via mes_machine.smema_failed_gateway_id + smema_failed_data.
 */
const line = require("./_line");

module.exports = {
  name: "error-demo",
  description:
    "M3 fails at boards 5/12/20, M5 at 8/22, M7 at 15. 6 BOARD_FAILED events expected; all 35 entries+exits preserved.",

  line,

  run: {
    totalBoards: 35,
    startOffsetSec: 60,
    transferTimeMin: 5,
    transferTimeMax: 15,
    recoveryDelaySec: 30,
    seed: 7777,
  },

  output: {
    mode: "batch",
    batchDelayMs: 1000,
  },

  mqtt: {
    topicPrefix: "smema",
    testMode: true,
    publish: true,
  },

  noise: {
    cycleJitterFactor: 1.0,
    transferJitterFactor: 1.0,
  },

  events: [
    { type: "errorInject", machine: "M3", atBoards: [5, 12, 20], recoverySec: 5 },
    { type: "errorInject", machine: "M5", atBoards: [8, 22], recoverySec: 5 },
    { type: "errorInject", machine: "M7", atBoards: [15], recoverySec: 5 },
  ],
};
