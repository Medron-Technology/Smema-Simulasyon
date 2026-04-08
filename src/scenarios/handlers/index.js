/**
 * Handler registry. Maps event `type` strings to handler classes.
 *
 * To add a new event type:
 *   1. Create handlers/<Name>Handler.js extending BaseHandler.
 *   2. Add it to the registry below.
 *   3. The engine picks it up automatically.
 */
const IdleGapHandler = require("./IdleGapHandler");
const BottleneckHandler = require("./BottleneckHandler");
const BreakdownHandler = require("./BreakdownHandler");
const ShiftChangeHandler = require("./ShiftChangeHandler");
const ErrorInjectHandler = require("./ErrorInjectHandler");

const REGISTRY = {
  idleGap: IdleGapHandler,
  bottleneck: BottleneckHandler,
  breakdown: BreakdownHandler,
  shiftChange: ShiftChangeHandler,
  errorInject: ErrorInjectHandler,
  // Future: sensorStuck, sensorGlitch, gatewayLoss
};

/**
 * Resolve a list of event configs into instantiated handlers.
 * Each handler instance carries its `phase` so the engine can group them.
 *
 * @param {Array<Object>} events - the scenario config's `events` array
 * @param {Rng} rng              - shared seedable RNG
 * @returns {Array<BaseHandler>}
 */
function resolve(events, rng) {
  if (!Array.isArray(events)) return [];
  return events.map((evt) => {
    const Cls = REGISTRY[evt.type];
    if (!Cls) {
      throw new Error(
        `Unknown event type: "${evt.type}". Known: ${Object.keys(REGISTRY).join(", ")}`
      );
    }
    const handler = new Cls(evt, rng);
    handler.phase = Cls.phase;
    return handler;
  });
}

module.exports = { resolve, REGISTRY };
