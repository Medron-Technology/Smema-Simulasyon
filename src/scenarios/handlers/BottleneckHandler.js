/**
 * Bottleneck handler — overrides a machine's cycle mean/std for a board range.
 *
 * Event config:
 *   {
 *     type: "bottleneck",
 *     machine: "M5" | 16 | 4,        // name | id | index
 *     cycleMeanOverride: 700,         // seconds
 *     cycleStdOverride?: 35,          // seconds (optional, keeps default if omitted)
 *     fromBoard: 1,                   // 1-based inclusive
 *     toBoard: 35,                    // 1-based inclusive
 *   }
 *
 * Phase: timeline (mutates Timeline before compute()).
 *
 * Effect: the targeted machine takes longer per cycle, causing upstream
 * machines to queue and downstream machines to starve. Use to demonstrate
 * line balancing issues in OEE dashboards.
 */
const BaseHandler = require("./BaseHandler");

class BottleneckHandler extends BaseHandler {
  static get phase() {
    return "timeline";
  }

  apply(timeline /* config */) {
    const {
      machine,
      cycleMeanOverride,
      cycleStdOverride,
      fromBoard,
      toBoard,
    } = this.event;

    if (machine == null) {
      throw new Error("bottleneck: `machine` is required");
    }
    if (typeof cycleMeanOverride !== "number" || cycleMeanOverride <= 0) {
      throw new Error(
        `bottleneck: cycleMeanOverride must be a positive number (got ${cycleMeanOverride})`
      );
    }
    if (typeof fromBoard !== "number" || typeof toBoard !== "number") {
      throw new Error("bottleneck: fromBoard and toBoard must be numbers");
    }
    if (fromBoard < 1 || toBoard < fromBoard) {
      throw new Error(
        `bottleneck: invalid board range fromBoard=${fromBoard} toBoard=${toBoard}`
      );
    }

    const machineIdx = timeline.resolveMachine(machine);
    timeline.overrideCycle(
      machineIdx,
      fromBoard - 1,
      toBoard - 1,
      cycleMeanOverride,
      typeof cycleStdOverride === "number" ? cycleStdOverride : null
    );
  }
}

module.exports = BottleneckHandler;
