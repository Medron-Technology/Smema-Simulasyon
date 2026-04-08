/**
 * Wizard tarafından 2026-04-08T08:53:31.910Z tarihinde oluşturuldu.
 *
 * Bu dosyayı elle düzenleyebilirsin — gerçek bir JS modülüdür ve
 * ScenarioEngine tarafından require edilerek yüklenir.
 */
const line = require("./_line");

module.exports = {
  name: "test-1",
  description: "ilk deneme",

  line,

  run: {
    "totalBoards": 10,
    "startOffsetSec": 60,
    "transferTimeMin": 10,
    "transferTimeMax": 20,
    "recoveryDelaySec": 30,
    "seed": null
  },

  output: {
    "mode": "batch",
    "speedMultiplier": 1,
    "batchDelayMs": 1000
  },

  mqtt: {
    "topicPrefix": "smema",
    "testMode": true,
    "publish": true
  },

  noise: {
    "cycleJitterFactor": 1,
    "transferJitterFactor": 1
  },

  events: [
    {
      "type": "errorInject",
      "machine": "M2",
      "atBoards": [
        2,
        6
      ],
      "recoverySec": 5
    },
    {
      "type": "idleGap",
      "afterBoard": 8,
      "minSec": 120,
      "maxSec": 240,
      "reason": "hammadde bitti"
    }
  ],
};
