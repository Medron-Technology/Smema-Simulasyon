/**
 * Batch publisher: sends all messages with a fixed delay between them.
 *
 * Wraps the existing MQTTClient.publishBulkSMEMAData. Timestamps in the
 * generated messages are NOT rewritten — they remain data-relative (the
 * legacy behavior used by app.js when DATA_SOURCE=json).
 */
class BatchPublisher {
  /**
   * @param {Object} config - normalized scenario config
   * @param {MQTTClient} mqttClient
   */
  constructor(config, mqttClient) {
    this.config = config;
    this.mqtt = mqttClient;
  }

  /**
   * @param {Array<Object>} messages
   * @param {{cancelled: boolean}} [cancelToken]
   * @returns {Promise<{total:number, success:number, errors:number}>}
   */
  async publish(messages, cancelToken) {
    if (!messages || messages.length === 0) {
      console.log("⚠️  No messages to publish.");
      return { total: 0, success: 0, errors: 0 };
    }

    // Cancel-aware wrapper: do a manual loop instead of publishBulkSMEMAData
    // so SIGINT actually interrupts mid-stream.
    const delayMs = this.config.output.batchDelayMs;
    const topicPrefix = this.config.mqtt.topicPrefix;
    const isTest = this.config.mqtt.testMode;

    console.log(
      `📤 [batch] Publishing ${messages.length} messages, delay=${delayMs}ms, topic=${topicPrefix}/gateway/packet${isTest ? "/test" : ""}`
    );

    let success = 0;
    let errors = 0;
    const errorDetails = [];

    for (let i = 0; i < messages.length; i++) {
      if (cancelToken && cancelToken.cancelled) {
        console.log(`\n🛑 Cancelled after ${i}/${messages.length} messages.`);
        break;
      }

      try {
        const ok = await this.mqtt.publishSMEMAData(messages[i], topicPrefix, isTest);
        if (ok) success++;
        else {
          errors++;
          errorDetails.push(`msg ${i + 1}: publish returned false`);
        }
      } catch (err) {
        errors++;
        errorDetails.push(`msg ${i + 1}: ${err.message}`);
      }

      if ((i + 1) % 10 === 0 || i === messages.length - 1) {
        const pct = Math.round(((i + 1) / messages.length) * 100);
        console.log(`   📊 ${i + 1}/${messages.length} (${pct}%)`);
      }

      if (i < messages.length - 1 && delayMs > 0) {
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }

    return {
      total: messages.length,
      success,
      errors,
      errorDetails: errorDetails.slice(0, 10),
    };
  }
}

module.exports = BatchPublisher;
