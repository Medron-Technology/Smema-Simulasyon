/**
 * Shift change scenario: 15 minute global pause at the start of board 25.
 *
 * Expected behavior:
 *  - Boards 1..24 run normally
 *  - Board 25's M1 entry is delayed 15 minutes — the entire line is paused
 *  - Boards 25..35 run normally after the pause
 *  - Every machine's operating period is split by the >60s gap
 *  - Availability dips uniformly across all machines
 *  - PPT extends by ~15 min vs the normal scenario
 *
 * Use this to validate that IoTrack distinguishes planned downtime
 * (vardiya değişimi) from unplanned breakdowns. A correct OEE engine
 * should attribute this gap to "planned non-production time" rather than
 * counting it against availability.
 */
const line = require("./_line");

module.exports = {
  name: "shift-change",
  description:
    "15 min global pause at board 25. Every machine pauses; PPT extends. Validates planned-downtime classification.",

  line,

  run: {
    totalBoards: 35,
    startOffsetSec: 60,
    transferTimeMin: 5,
    transferTimeMax: 15,
    recoveryDelaySec: 30,
    seed: 9001,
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
    {
      type: "shiftChange",
      atBoard: 25,
      durationMin: 15,
      reason: "vardiya değişimi",
    },
  ],
};
