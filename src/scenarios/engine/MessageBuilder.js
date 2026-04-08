/**
 * Builds SMEMA messages from a board×machine timeline.
 *
 * Refactor of generateMessages() from the legacy generate_realistic_data.js
 * (lines 232-343). Split into two phases so event-phase handlers can mutate
 * the pin event stream:
 *
 *   collectPinEvents(boardTimes) -> pinEvents[]
 *   toMessages(pinEvents)        -> SMEMA messages[]
 *
 * Wire-compat invariants:
 * - One init message per gateway, INIT_MESSAGE_OFFSET_MS before first event
 * - smema_in1=0, smema_in4=0 always (legacy unused pins)
 * - smema_in2/in3/in5/in6 tracked per gateway, seeded from initialPinStates
 * - All-pins-1 messages skipped (defensive — should never trigger now)
 * - M1 entry-recovery and M9 exit-recovery emitted (+recoveryDelaySec)
 */
const {
  FIXED_PINS,
  INIT_MESSAGE_OFFSET_MS,
  DEFAULT_MACHINE_READY_SIGNAL,
} = require("./constants");

class MessageBuilder {
  /**
   * @param {Object} config - normalized scenario config
   */
  constructor(config) {
    this.config = config;
    this.machines = config.line.machines;
    this.gateways = config.line.gateways;
    this.recoveryDelayMs = config.run.recoveryDelaySec * 1000;
  }

  /**
   * Walk the timeline and emit raw pin events.
   * @param {Array<Array<{entryTime:number, exitTime:number}>>} boardTimes
   * @returns {Array<{timeMs:number, gwMac:string, pin:string, value:number, label:string}>}
   */
  collectPinEvents(boardTimes) {
    const events = [];
    const totalBoards = boardTimes.length;
    const numMachines = this.machines.length;

    for (let b = 0; b < totalBoards; b++) {
      for (let m = 0; m < numMachines; m++) {
        const machine = this.machines[m];
        const { entryTime, exitTime } = boardTimes[b][m];
        const entryGwMac = this.gateways[machine.entry.gwIdx].mac;
        const exitGwMac = this.gateways[machine.exit.gwIdx].mac;

        // Entry trigger
        events.push({
          timeMs: entryTime,
          gwMac: entryGwMac,
          pin: machine.entry.pin,
          value: machine.entry.last,
          label: `B${b + 1} ${machine.name} entry`,
        });

        // M1 entry recovery (non-shared pin needs explicit reset)
        if (m === 0) {
          events.push({
            timeMs: entryTime + this.recoveryDelayMs,
            gwMac: entryGwMac,
            pin: machine.entry.pin,
            value: machine.entry.first,
            label: `B${b + 1} ${machine.name} entry-recovery`,
          });
        }

        // Exit trigger
        events.push({
          timeMs: exitTime,
          gwMac: exitGwMac,
          pin: machine.exit.pin,
          value: machine.exit.last,
          label: `B${b + 1} ${machine.name} exit`,
        });

        // M9 exit recovery (non-shared pin needs explicit reset)
        if (m === numMachines - 1) {
          events.push({
            timeMs: exitTime + this.recoveryDelayMs,
            gwMac: exitGwMac,
            pin: machine.exit.pin,
            value: machine.exit.first,
            label: `B${b + 1} ${machine.name} exit-recovery`,
          });
        }
      }
    }

    return events;
  }

  /**
   * Convert pin events into SMEMA messages.
   * - Sorts events by time
   * - Walks per-gateway state, emitting one message per actual change
   * - Prepends one init message per gateway
   * - Drops all-pins-1 messages
   *
   * @param {Array} pinEvents - output of collectPinEvents (or handler-mutated)
   * @returns {Array<Object>} SMEMA messages
   */
  toMessages(pinEvents) {
    // Sort by time (handlers may have inserted events out of order)
    const sorted = [...pinEvents].sort((a, b) => a.timeMs - b.timeMs);

    // Per-gateway dynamic pin state, seeded from config.line.initialPinStates
    const gwStates = this._initGatewayStates();

    const messages = [];

    // Init messages: prime the consumer's "previous state" cache
    const initTimeMs =
      sorted.length > 0 ? sorted[0].timeMs - INIT_MESSAGE_OFFSET_MS : Date.now();
    for (const gw of this.gateways) {
      const s = gwStates[gw.mac];
      messages.push(this._makeMessage(gw.mac, s, initTimeMs));
    }

    // Walk events
    for (const evt of sorted) {
      const state = gwStates[evt.gwMac];
      if (!state) continue; // unknown gateway (e.g. handler bug) — skip

      const oldVal = state[evt.pin];
      if (oldVal === evt.value) continue; // no change → no message

      state[evt.pin] = evt.value;

      const msg = this._makeMessage(evt.gwMac, state, evt.timeMs);

      // All-pins-1 skip filter (wire-compat with consumer)
      if (this._isAllOnes(msg)) continue;

      messages.push(msg);
    }

    return messages;
  }

  // ─── Internal helpers ───

  _initGatewayStates() {
    const states = {};
    const initial = this.config.line.initialPinStates || {};
    for (const gw of this.gateways) {
      const seed = initial[gw.mac] || {};
      states[gw.mac] = {
        smema_in2: seed.smema_in2 ?? 0,
        smema_in3: seed.smema_in3 ?? 0,
        smema_in5: seed.smema_in5 ?? 0,
        smema_in6: seed.smema_in6 ?? 0,
      };
    }
    return states;
  }

  _makeMessage(gwMac, state, timeMs) {
    return {
      gm: gwMac,
      smema_in1: FIXED_PINS.smema_in1,
      smema_in2: state.smema_in2,
      smema_in3: state.smema_in3,
      smema_in4: FIXED_PINS.smema_in4,
      smema_in5: state.smema_in5,
      smema_in6: state.smema_in6,
      machine_ready_signal: DEFAULT_MACHINE_READY_SIGNAL,
      timestamp: new Date(timeMs).toISOString(),
    };
  }

  _isAllOnes(msg) {
    return (
      msg.smema_in1 === 1 &&
      msg.smema_in2 === 1 &&
      msg.smema_in3 === 1 &&
      msg.smema_in4 === 1 &&
      msg.smema_in5 === 1 &&
      msg.smema_in6 === 1
    );
  }
}

module.exports = MessageBuilder;
