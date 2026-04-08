/**
 * Wire-compat constants for SMEMA messages.
 *
 * Pin semantics (must match IoTrack new_smt_analysis consumer):
 * - smema_in1, smema_in4: always 0 (legacy unused pins, kept as safety floor)
 * - smema_in2, smema_in5: machine entry/exit signals (vary per scenario)
 * - smema_in3, smema_in6: error/alarm pins (default 0; consumer logs an error
 *     when these go to 1). Per-gateway initial value comes from
 *     line.initialPinStates so a scenario can model alarm behavior; an
 *     errorInject event handler (future PR) will toggle them at runtime.
 */
module.exports = {
  // Pins forced to fixed values regardless of scenario
  FIXED_PINS: {
    smema_in1: 0,
    smema_in4: 0,
  },

  // Pins that can change based on gateway state
  DYNAMIC_PINS: ["smema_in2", "smema_in3", "smema_in5", "smema_in6"],

  // Init message offset: emitted N ms before the first real event so that
  // the consumer's "previous state" cache (Redis) is primed.
  INIT_MESSAGE_OFFSET_MS: 10_000,

  // Default machine_ready_signal value for emitted messages
  DEFAULT_MACHINE_READY_SIGNAL: true,

  // Floor cap for normal-distributed cycle times (mean * this factor)
  CYCLE_TIME_FLOOR_FACTOR: 0.6,
};
