/**
 * Baseline scenario: 9-machine line, 35 boards, 3 idle gaps.
 *
 * Mirrors the legacy generate_realistic_data.js output. With seed=null
 * the RNG matches Math.random; with a fixed integer seed (e.g. 4242)
 * the output becomes reproducible run-to-run.
 */
const line = require("./_line");

module.exports = {
  name: "normal",
  description:
    "Baseline 9-machine line, 35 boards, 3 idle gaps (after boards 10/22/30). Smoke-test scenario for the engine.",

  line,

  run: {
    totalBoards: 35,
    startOffsetSec: 60,
    transferTimeMin: 5,
    transferTimeMax: 15,
    recoveryDelaySec: 30,
    seed: null,
  },

  output: {
    mode: "batch",
    batchDelayMs: 1000,
  },

  mqtt: {
    topicPrefix: "smema",
    testMode: false,
    publish: true,
  },

  noise: {
    cycleJitterFactor: 1.0,
    transferJitterFactor: 1.0,
  },

  events: [
    { type: "idleGap", afterBoard: 10, minSec: 15 * 60, maxSec: 20 * 60, reason: "break" },
    { type: "idleGap", afterBoard: 22, minSec: 18 * 60, maxSec: 25 * 60, reason: "lunch" },
    { type: "idleGap", afterBoard: 30, minSec: 12 * 60, maxSec: 18 * 60, reason: "break" },
  ],
};
