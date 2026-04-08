/**
 * Builds a structured report from a generated scenario.
 *
 * Combines timeline metrics, OEE estimates, verification results, and
 * message-level statistics into a single JSON object that can be:
 *   - pretty-printed by the runner CLI
 *   - dumped to a file via --report <path>
 *   - consumed by automated tests
 *
 * The report is **derived** from the engine outputs (boardTimes, messages,
 * verification, oee) — it does not run the timeline or generate anything
 * itself, so it's safe to call multiple times.
 */
class Reporter {
  /** @param {Object} config - normalized scenario config */
  constructor(config) {
    this.config = config;
    this.machines = config.line.machines;
    this.gateways = config.line.gateways;
  }

  /**
   * @param {Object} input
   * @param {Array<Array<{entryTime:number,exitTime:number}>>} input.boardTimes
   * @param {Array<Object>} input.messages
   * @param {Object} input.verification - from Verifier.run()
   * @param {Object} input.oee          - from OEEEstimator.estimate()
   * @returns {Object} structured report
   */
  build({ boardTimes, messages, verification, oee }) {
    const totalBoards = this.config.run.totalBoards;
    const numMachines = this.machines.length;

    // ─── Timing ───
    const firstMs = new Date(messages[0].timestamp).getTime();
    const lastMs = new Date(messages[messages.length - 1].timestamp).getTime();
    const totalDurationMs = lastMs - firstMs;

    // ─── Message stats ───
    const initMessages = this.gateways.length; // one per gateway by design
    const errorMessages = this._countErrorMessages(messages);
    const transitionMessages = messages.length - initMessages - errorMessages.totalRecoveries;

    // ─── Per-machine error counts ───
    const errorsPerMachine = this._countErrorsPerMachine(messages);

    // ─── Per-machine combined ───
    const perMachine = oee.perMachine.map((row, idx) => {
      const machine = this.machines[idx];
      const v = verification.perMachine.find((m) => m.id === row.id);
      const errCount = errorsPerMachine[machine.name] || 0;
      const runtimeHours = row.runtimeMs / 3_600_000;
      const throughputBph = runtimeHours > 0 ? totalBoards / runtimeHours : 0;
      return {
        ...row,
        entryCount: v?.entryCount ?? 0,
        exitCount: v?.exitCount ?? 0,
        verifierOk: v?.ok ?? false,
        errorCount: errCount,
        errorPin: machine.errorPin || null,
        throughputBoardsPerHour: throughputBph,
      };
    });

    // ─── Throughput (line-level) ───
    const pptHours = oee.pptMs / 3_600_000;
    const lineThroughputBph = pptHours > 0 ? totalBoards / pptHours : 0;

    // ─── Bottleneck ───
    const bottleneck = perMachine.reduce(
      (worst, m) => (worst == null || m.oee < worst.oee ? m : worst),
      null
    );

    // ─── Gateway distribution ───
    const perGateway = {};
    for (const gw of this.gateways) {
      perGateway[gw.id] = { mac: gw.mac, messageCount: 0, errorCount: 0 };
    }
    for (const msg of messages) {
      const gw = this.gateways.find((g) => g.mac === msg.gm);
      if (!gw) continue;
      perGateway[gw.id].messageCount++;
      if (msg.smema_in3 === 0 || msg.smema_in6 === 0) {
        perGateway[gw.id].errorCount++;
      }
    }

    // ─── Assemble ───
    return {
      scenario: {
        name: this.config.name,
        description: this.config.description || "",
        seed: this.config.run.seed,
        mode: this.config.output.mode,
        speedMultiplier: this.config.output.speedMultiplier,
        testMode: this.config.mqtt.testMode,
      },
      generation: {
        totalMessages: messages.length,
        initMessages,
        errorMessages: errorMessages.totalErrors,
        errorRecoveryMessages: errorMessages.totalRecoveries,
        transitionMessages,
        eventCount: this.config.events.length,
      },
      timing: {
        firstTimestamp: messages[0].timestamp,
        lastTimestamp: messages[messages.length - 1].timestamp,
        totalDurationMs,
        totalDurationMin: totalDurationMs / 60_000,
        pptMs: oee.pptMs,
        pptMin: oee.pptMs / 60_000,
      },
      throughput: {
        totalBoards,
        lineThroughputBoardsPerHour: lineThroughputBph,
        avgCycleSecPerBoard: pptHours > 0 ? oee.pptMs / 1000 / totalBoards : 0,
      },
      perMachine,
      perGateway,
      bottleneck: bottleneck
        ? {
            name: bottleneck.name,
            id: bottleneck.id,
            oee: bottleneck.oee,
            availability: bottleneck.availability,
            performance: bottleneck.performance,
          }
        : null,
      verification: {
        ok: verification.ok,
        expected: verification.expected,
        allOnesViolations: verification.allOnesViolations,
      },
    };
  }

  // ─── Internal helpers ───

  _countErrorMessages(messages) {
    // Walk per-gateway, detect 1→0 (error) and 0→1 (recovery) on in3/in6
    const prev = {};
    let totalErrors = 0;
    let totalRecoveries = 0;
    for (const msg of messages) {
      const p = prev[msg.gm];
      if (p) {
        for (const pin of ["smema_in3", "smema_in6"]) {
          if (p[pin] === 1 && msg[pin] === 0) totalErrors++;
          if (p[pin] === 0 && msg[pin] === 1) totalRecoveries++;
        }
      }
      prev[msg.gm] = msg;
    }
    return { totalErrors, totalRecoveries };
  }

  _countErrorsPerMachine(messages) {
    const counts = {};
    for (const machine of this.machines) {
      if (!machine.errorPin) {
        counts[machine.name] = 0;
        continue;
      }
      const targetMac = this.gateways[machine.errorPin.gwIdx].mac;
      const targetPin = machine.errorPin.pin;
      // Count 1→0 transitions on (targetMac, targetPin) — each is one BOARD_FAILED
      let count = 0;
      let prevValue = null;
      for (const msg of messages) {
        if (msg.gm !== targetMac) continue;
        const v = msg[targetPin];
        if (prevValue === 1 && v === 0) count++;
        prevValue = v;
      }
      counts[machine.name] = count;
    }
    return counts;
  }
}

module.exports = Reporter;
