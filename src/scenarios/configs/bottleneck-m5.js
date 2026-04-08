/**
 * Bottleneck scenario: M5 cycle inflated to ~700s vs the ~455s baseline.
 *
 * Expected behavior:
 *  - M5 OEE drops sharply (longer runtime, lower performance)
 *  - M4 (upstream) shows queueing — its boards finish quickly but wait
 *    for M5 to free up before they can transfer
 *  - M6 (downstream) shows starvation — sits idle waiting for M5 to deliver
 *  - Overall PPT increases ~30-40% vs the normal scenario
 *
 * Use this to validate that IoTrack's OEE engine correctly localizes the
 * performance dip to M5 instead of distributing it across the line.
 */
const line = require("./_line");

module.exports = {
  name: "bottleneck-m5",
  description:
    "M5 cycle inflated to ~700s. M5 OEE drops, M4 queues, M6 starves. Use to validate localized performance dip detection.",

  line,

  run: {
    totalBoards: 35,
    startOffsetSec: 60,
    transferTimeMin: 5,
    transferTimeMax: 15,
    recoveryDelaySec: 30,
    seed: 4242, // reproducible for repeatable demo
  },

  output: {
    mode: "batch",
    batchDelayMs: 1000,
  },

  mqtt: {
    topicPrefix: "smema",
    testMode: true, // publishes to smema/gateway/packet/test
    publish: true,
  },

  noise: {
    cycleJitterFactor: 1.0,
    transferJitterFactor: 1.0,
  },

  events: [
    {
      type: "bottleneck",
      machine: "M5",
      cycleMeanOverride: 700,
      cycleStdOverride: 35,
      fromBoard: 1,
      toBoard: 35,
    },
    // Optional: a single mid-run break to make the chart more interesting
    { type: "idleGap", afterBoard: 18, minSec: 6 * 60, maxSec: 9 * 60, reason: "break" },
  ],
};
