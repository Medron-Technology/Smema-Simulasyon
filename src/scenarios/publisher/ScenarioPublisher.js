/**
 * Facade that picks the right publisher implementation based on
 * config.output.mode.
 *
 *   batch       → BatchPublisher       (1 sec spacing, data-relative timestamps)
 *   realtime    → RealtimePublisher    (real wall-clock pace, now-rewritten timestamps)
 *   accelerated → AcceleratedPublisher (realtime / speedMultiplier)
 */
const BatchPublisher = require("./BatchPublisher");
const RealtimePublisher = require("./RealtimePublisher");
const AcceleratedPublisher = require("./AcceleratedPublisher");

class ScenarioPublisher {
  /**
   * @param {Object} config - normalized scenario config
   * @param {MQTTClient|null} mqttClient - may be null for fail-fast validation
   * @returns {BatchPublisher|RealtimePublisher|AcceleratedPublisher}
   */
  static create(config, mqttClient) {
    const mode = config.output.mode;
    switch (mode) {
      case "batch":
        return new BatchPublisher(config, mqttClient);
      case "realtime":
        return new RealtimePublisher(config, mqttClient);
      case "accelerated":
        return new AcceleratedPublisher(config, mqttClient);
      default:
        throw new Error(`Unknown output mode: "${mode}"`);
    }
  }
}

module.exports = ScenarioPublisher;
