/**
 * Accelerated publisher: realtime semantics compressed by speedMultiplier.
 *
 * Reuses RealtimePublisher's logic by overriding scaleFactor.
 *   speedMultiplier=10  → 1 hour of data plays in 6 minutes
 *   speedMultiplier=60  → 1 hour of data plays in 1 minute
 *
 * Multipliers >100 are technically allowed but may cause setTimeout
 * batching artifacts (sleep coalescing) — recommended ≤100.
 */
const RealtimePublisher = require("./RealtimePublisher");

class AcceleratedPublisher extends RealtimePublisher {
  constructor(config, mqttClient) {
    super(config, mqttClient);
    const multiplier = Number(config.output.speedMultiplier);
    if (!Number.isFinite(multiplier) || multiplier <= 0) {
      throw new Error(
        `AcceleratedPublisher: config.output.speedMultiplier must be a positive number (got ${config.output.speedMultiplier})`
      );
    }
    this.scaleFactor = 1 / multiplier;
    this.label = `accelerated ${multiplier}×`;
  }
}

module.exports = AcceleratedPublisher;
