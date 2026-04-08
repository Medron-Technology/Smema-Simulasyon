/**
 * Realtime publisher: emits messages at the wall-clock pace dictated by
 * their data-relative timestamps.
 *
 * Algorithm:
 *   t0Data = first message timestamp (ms)
 *   t0Wall = Date.now() at start
 *   for each msg:
 *     dataDelta  = msg.timestamp - t0Data
 *     wallTarget = t0Wall + dataDelta * scaleFactor
 *     sleep until wallTarget (cancellable, polled every 200ms)
 *     rewrite msg.timestamp = ISO(wallTarget)  // consumer sees "now"-relative
 *     publish
 *
 * Subclassed by AcceleratedPublisher with scaleFactor = 1/speedMultiplier.
 */
const SLEEP_POLL_MS = 200;
const LONG_SLEEP_THRESHOLD_MS = 5_000;

class RealtimePublisher {
  /**
   * @param {Object} config - normalized scenario config
   * @param {MQTTClient} mqttClient
   */
  constructor(config, mqttClient) {
    this.config = config;
    this.mqtt = mqttClient;
    this.scaleFactor = 1.0; // overridden by AcceleratedPublisher
    this.label = "realtime";
  }

  /**
   * @param {Array<Object>} messages
   * @param {{cancelled: boolean}} [cancelToken]
   * @returns {Promise<{total:number, success:number, errors:number, errorDetails:string[]}>}
   */
  async publish(messages, cancelToken) {
    if (!messages || messages.length === 0) {
      console.log("⚠️  No messages to publish.");
      return { total: 0, success: 0, errors: 0, errorDetails: [] };
    }

    const topicPrefix = this.config.mqtt.topicPrefix;
    const isTest = this.config.mqtt.testMode;
    const t0Data = new Date(messages[0].timestamp).getTime();
    const t0Wall = Date.now();
    const totalScaledMs =
      (new Date(messages[messages.length - 1].timestamp).getTime() - t0Data) *
      this.scaleFactor;

    console.log(
      `📤 [${this.label}] Publishing ${messages.length} messages over ~${(totalScaledMs / 60000).toFixed(1)} min wall time, ` +
        `topic=${topicPrefix}/gateway/packet${isTest ? "/test" : ""}` +
        (this.scaleFactor !== 1
          ? ` (scale=${(1 / this.scaleFactor).toFixed(1)}×)`
          : "")
    );

    let success = 0;
    let errors = 0;
    const errorDetails = [];

    for (let i = 0; i < messages.length; i++) {
      if (cancelToken && cancelToken.cancelled) {
        console.log(`\n🛑 Cancelled after ${i}/${messages.length} messages.`);
        break;
      }

      const msg = messages[i];
      const dataDelta = new Date(msg.timestamp).getTime() - t0Data;
      const wallTarget = t0Wall + dataDelta * this.scaleFactor;

      // Cancellable sleep until wallTarget
      const sleepMs = wallTarget - Date.now();
      if (sleepMs >= LONG_SLEEP_THRESHOLD_MS) {
        const reason =
          msg.label || (i === 0 ? "first event" : `event ${i + 1}`);
        console.log(
          `   💤 sleeping ${(sleepMs / 1000).toFixed(1)}s until next event...`
        );
      }
      const interrupted = await this._sleepUntil(wallTarget, cancelToken);
      if (interrupted) {
        console.log(`\n🛑 Cancelled mid-sleep at message ${i + 1}/${messages.length}.`);
        break;
      }

      // Rewrite timestamp so the consumer sees current wall time
      const rewritten = {
        ...msg,
        timestamp: new Date(wallTarget).toISOString(),
      };

      try {
        const ok = await this.mqtt.publishSMEMAData(rewritten, topicPrefix, isTest);
        if (ok) success++;
        else {
          errors++;
          errorDetails.push(`msg ${i + 1}: publish returned false`);
        }
      } catch (err) {
        errors++;
        errorDetails.push(`msg ${i + 1}: ${err.message}`);
      }

      if ((i + 1) % 25 === 0 || i === messages.length - 1) {
        const pct = Math.round(((i + 1) / messages.length) * 100);
        console.log(`   📊 ${i + 1}/${messages.length} (${pct}%)`);
      }
    }

    return {
      total: messages.length,
      success,
      errors,
      errorDetails: errorDetails.slice(0, 10),
    };
  }

  /**
   * Sleep until `targetMs` or until cancelToken is set.
   * Polls every SLEEP_POLL_MS so SIGINT can interrupt long idle gaps.
   * @returns {Promise<boolean>} true if interrupted by cancel
   */
  async _sleepUntil(targetMs, cancelToken) {
    while (true) {
      if (cancelToken && cancelToken.cancelled) return true;
      const remaining = targetMs - Date.now();
      if (remaining <= 0) return false;
      const wait = Math.min(SLEEP_POLL_MS, remaining);
      await new Promise((r) => setTimeout(r, wait));
    }
  }
}

module.exports = RealtimePublisher;
