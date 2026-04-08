/**
 * Replays generated SMEMA messages through the consumer's transition rule
 * (`prev[pin] === first AND curr[pin] === last`) and asserts that each
 * machine has exactly `totalBoards` entries and exits.
 *
 * Refactor of verifyTransitions() from the legacy generate_realistic_data.js
 * (lines 347-390). Returns a structured result instead of console-logging,
 * so the runner can format the output and decide whether to publish.
 */
class Verifier {
  /** @param {Object} config - normalized scenario config */
  constructor(config) {
    this.config = config;
    this.machines = config.line.machines;
    this.gateways = config.line.gateways;
    this.totalBoards = config.run.totalBoards;
  }

  /**
   * @param {Array<Object>} messages - SMEMA messages from MessageBuilder
   * @returns {{
   *   ok: boolean,
   *   expected: number,
   *   perMachine: Array<{
   *     name: string, id: number,
   *     entryCount: number, exitCount: number,
   *     ok: boolean
   *   }>,
   *   allOnesViolations: number
   * }}
   */
  run(messages) {
    const perMachine = [];
    let allOk = true;
    let allOnesViolations = 0;

    // Sanity: count any all-pins-1 messages that slipped through
    for (const msg of messages) {
      if (
        msg.smema_in1 === 1 &&
        msg.smema_in2 === 1 &&
        msg.smema_in3 === 1 &&
        msg.smema_in4 === 1 &&
        msg.smema_in5 === 1 &&
        msg.smema_in6 === 1
      ) {
        allOnesViolations++;
      }
    }

    for (const machine of this.machines) {
      const entryGwMac = this.gateways[machine.entry.gwIdx].mac;
      const exitGwMac = this.gateways[machine.exit.gwIdx].mac;

      let entryCount = 0;
      let exitCount = 0;
      const prevByGw = {};

      for (const msg of messages) {
        const prev = prevByGw[msg.gm];
        if (prev) {
          if (
            msg.gm === entryGwMac &&
            prev[machine.entry.pin] === machine.entry.first &&
            msg[machine.entry.pin] === machine.entry.last
          ) {
            entryCount++;
          }
          if (
            msg.gm === exitGwMac &&
            prev[machine.exit.pin] === machine.exit.first &&
            msg[machine.exit.pin] === machine.exit.last
          ) {
            exitCount++;
          }
        }
        prevByGw[msg.gm] = { ...msg };
      }

      const ok =
        entryCount === this.totalBoards && exitCount === this.totalBoards;
      if (!ok) allOk = false;

      perMachine.push({
        name: machine.name,
        id: machine.id,
        entryCount,
        exitCount,
        ok,
      });
    }

    return {
      ok: allOk && allOnesViolations === 0,
      expected: this.totalBoards,
      perMachine,
      allOnesViolations,
    };
  }
}

module.exports = Verifier;
