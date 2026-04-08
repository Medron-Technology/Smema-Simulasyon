/**
 * Abstract base for scenario event handlers.
 *
 * Subclasses declare a static `phase` (timeline | events) telling the engine
 * when to invoke them, and implement `apply(target, config)` to mutate either
 * a Timeline instance or a pin events array.
 *
 *   phase = "timeline"  → apply(timeline, config)  before Timeline.compute()
 *   phase = "events"    → apply(pinEvents, config) after MessageBuilder.collectPinEvents()
 *                          (must return the new pinEvents array)
 */
class BaseHandler {
  /**
   * @param {Object} eventConfig - the event entry from scenario config.events[]
   * @param {Rng}    rng         - shared seedable RNG
   */
  constructor(eventConfig, rng) {
    this.event = eventConfig;
    this.rng = rng;
  }

  /** Override in subclass: "timeline" or "events". */
  static get phase() {
    throw new Error("BaseHandler.phase must be overridden");
  }

  /**
   * Apply the handler.
   * - Timeline-phase handlers: mutate `target` (a Timeline instance), return value ignored.
   * - Events-phase handlers: receive the current pinEvents array and return the new one.
   */
  apply(/* target, config */) {
    throw new Error(`${this.constructor.name}.apply() not implemented`);
  }
}

module.exports = BaseHandler;
