/**
 * Top-level orchestrator for the parametric SMEMA scenario engine.
 *
 *   const engine = new ScenarioEngine(require("./configs/normal"));
 *   const messages = engine.generate();
 *   const verification = engine.verify();
 *   const oee = engine.expectedOEE();
 *
 * Two-phase generation:
 *   1. buildTimeline()  → applies "timeline" handlers, computes board×machine times
 *   2. generate()       → emits pin events, applies "events" handlers, builds messages
 */
const Rng = require("./Rng");
const Timeline = require("./Timeline");
const MessageBuilder = require("./MessageBuilder");
const Verifier = require("./Verifier");
const OEEEstimator = require("./OEEEstimator");
const HandlerRegistry = require("../handlers");

const DEFAULT_OUTPUT = {
  mode: "batch",
  speedMultiplier: 1,
  batchDelayMs: 1000,
  rewriteTimestampsToNow: false,
};

const DEFAULT_MQTT = {
  topicPrefix: "smema",
  testMode: false,
  publish: true,
};

const DEFAULT_NOISE = {
  cycleJitterFactor: 1.0,
  transferJitterFactor: 1.0,
};

const DEFAULT_RUN = {
  startOffsetSec: 60,
  transferTimeMin: 5,
  transferTimeMax: 15,
  recoveryDelaySec: 30,
  seed: null,
};

class ScenarioEngine {
  constructor(config) {
    this.config = ScenarioEngine.normalize(config);
    this.rng = new Rng(this.config.run.seed);
    this.handlers = HandlerRegistry.resolve(this.config.events, this.rng);

    this.timeline = null;     // populated by buildTimeline()
    this.boardTimes = null;   // 2D array from Timeline.compute()
    this.pinEvents = null;    // raw pin events (post-handlers)
    this.messages = null;     // SMEMA messages (post-filter)
  }

  /**
   * Validate + fill defaults. Throws on missing required fields.
   * Exposed as static so tests can use it without instantiating the engine.
   */
  static normalize(rawConfig) {
    if (!rawConfig || typeof rawConfig !== "object") {
      throw new Error("ScenarioEngine: config must be an object");
    }
    if (!rawConfig.name) {
      throw new Error("ScenarioEngine: config.name is required");
    }
    if (!rawConfig.line || !Array.isArray(rawConfig.line.gateways)) {
      throw new Error("ScenarioEngine: config.line.gateways is required");
    }
    if (!Array.isArray(rawConfig.line.machines)) {
      throw new Error("ScenarioEngine: config.line.machines is required");
    }
    if (!rawConfig.run || typeof rawConfig.run.totalBoards !== "number") {
      throw new Error("ScenarioEngine: config.run.totalBoards is required");
    }

    return {
      name: rawConfig.name,
      description: rawConfig.description || "",
      line: rawConfig.line,
      run: { ...DEFAULT_RUN, ...rawConfig.run },
      output: { ...DEFAULT_OUTPUT, ...(rawConfig.output || {}) },
      mqtt: { ...DEFAULT_MQTT, ...(rawConfig.mqtt || {}) },
      noise: { ...DEFAULT_NOISE, ...(rawConfig.noise || {}) },
      events: Array.isArray(rawConfig.events) ? rawConfig.events : [],
    };
  }

  // ─── Phase 1: Timeline ───

  buildTimeline() {
    const tl = new Timeline(this.config, this.rng);
    const timelineHandlers = this.handlers.filter((h) => h.phase === "timeline");
    for (const h of timelineHandlers) {
      h.apply(tl, this.config);
    }
    this.timeline = tl;
    this.boardTimes = tl.compute();
    return this.boardTimes;
  }

  // ─── Phase 2: Messages ───

  generate() {
    if (!this.boardTimes) this.buildTimeline();

    const builder = new MessageBuilder(this.config);
    let pinEvents = builder.collectPinEvents(this.boardTimes);

    const eventHandlers = this.handlers.filter((h) => h.phase === "events");
    for (const h of eventHandlers) {
      // Pass boardTimes as third arg so handlers like ErrorInjectHandler can
      // place pulses inside specific machine cycles.
      const result = h.apply(pinEvents, this.config, this.boardTimes);
      if (Array.isArray(result)) pinEvents = result;
    }

    this.pinEvents = pinEvents;
    this.messages = builder.toMessages(pinEvents);
    return this.messages;
  }

  // ─── Verification + OEE ───

  verify() {
    if (!this.messages) this.generate();
    return new Verifier(this.config).run(this.messages);
  }

  expectedOEE() {
    if (!this.boardTimes) this.buildTimeline();
    return new OEEEstimator(this.config).estimate(this.boardTimes);
  }

  // ─── Diagnostics ───

  summary() {
    return {
      name: this.config.name,
      description: this.config.description,
      totalBoards: this.config.run.totalBoards,
      machineCount: this.config.line.machines.length,
      gatewayCount: this.config.line.gateways.length,
      eventCount: this.config.events.length,
      mode: this.config.output.mode,
      seed: this.config.run.seed,
      messageCount: this.messages?.length ?? 0,
      firstTimestamp: this.messages?.[0]?.timestamp,
      lastTimestamp: this.messages?.[this.messages.length - 1]?.timestamp,
    };
  }
}

module.exports = ScenarioEngine;
