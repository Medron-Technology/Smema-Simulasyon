/**
 * Breakdown handler — freezes a machine for one board.
 *
 * Event config:
 *   {
 *     type: "breakdown",
 *     machine: "M3" | 12 | 2,        // name | id | index
 *     atBoard: 15,                    // 1-based; the board where the machine breaks down
 *     durationSec: 600,               // how long the machine is stuck
 *     mode?: "freeze",                // PR3: only "freeze" is supported
 *   }
 *
 * Phase: timeline (delays one board's entry on the target machine).
 *
 * Effect: machine M is offline before board `atBoard` enters — the entry of
 * that board is pushed forward by `durationSec` seconds, creating a >60s
 * gap between M's previous board exit and atBoard's entry. The OEE estimator
 * detects this as a runtime split → availability hit on M. Upstream queues,
 * downstream starves.
 *
 * Future modes (PR4):
 *   - "stuck-low" / "stuck-high": event-phase, holds a sensor pin
 */
const BaseHandler = require("./BaseHandler");

const SUPPORTED_MODES = new Set(["freeze"]);

class BreakdownHandler extends BaseHandler {
  static get phase() {
    return "timeline";
  }

  apply(timeline /* config */) {
    const { machine, atBoard, durationSec, mode = "freeze" } = this.event;

    if (machine == null) {
      throw new Error("breakdown: `machine` is required");
    }
    if (typeof atBoard !== "number" || atBoard < 1) {
      throw new Error(
        `breakdown: atBoard must be a positive integer (got ${atBoard})`
      );
    }
    if (typeof durationSec !== "number" || durationSec <= 0) {
      throw new Error(
        `breakdown: durationSec must be a positive number (got ${durationSec})`
      );
    }
    if (!SUPPORTED_MODES.has(mode)) {
      throw new Error(
        `breakdown: mode "${mode}" not supported in PR3 (only: ${[...SUPPORTED_MODES].join(", ")})`
      );
    }

    const machineIdx = timeline.resolveMachine(machine);
    if (atBoard - 1 >= timeline.totalBoards) {
      throw new Error(
        `breakdown: atBoard=${atBoard} exceeds totalBoards=${timeline.totalBoards}`
      );
    }

    timeline.delayBoardEntry(machineIdx, atBoard - 1, durationSec);
  }
}

module.exports = BreakdownHandler;
