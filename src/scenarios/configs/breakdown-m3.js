/**
 * Breakdown scenario: M3 freezes for 10 minutes when processing board 15.
 *
 * Expected behavior:
 *  - M3's cycle for board 15 is extended by 600s (10 min)
 *  - Downstream machines (M4..M9) starve during the freeze window
 *  - Upstream machines (M1, M2) continue producing and queue up boards
 *    waiting for M3 to recover
 *  - OEE estimator splits M3's operating period at the >60s gap, dropping
 *    M3 availability noticeably
 *  - Other machines see brief availability hits as well due to starvation
 *
 * Use this to validate that IoTrack detects unplanned downtime events and
 * attributes them to the correct machine.
 */
const line = require("./_line");

module.exports = {
  name: "breakdown-m3",
  description:
    "M3 freezes 10 min while processing board 15. Downstream starvation + upstream queue. Validates downtime event detection.",

  line,

  run: {
    totalBoards: 35,
    startOffsetSec: 60,
    transferTimeMin: 5,
    transferTimeMax: 15,
    recoveryDelaySec: 30,
    seed: 1337,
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
      type: "breakdown",
      machine: "M3",
      atBoard: 15,
      durationSec: 600, // 10 minutes
      mode: "freeze",
    },
    { type: "idleGap", afterBoard: 8, minSec: 10 * 60, maxSec: 14 * 60, reason: "early-break" },
  ],
};
