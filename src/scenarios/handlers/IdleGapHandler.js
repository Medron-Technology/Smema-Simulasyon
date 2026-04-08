/**
 * Inserts an idle gap after a specific board on M1 entry.
 *
 * Event config:
 *   { type: "idleGap", afterBoard: <1-based>, minSec: <num>, maxSec: <num>, reason?: <str> }
 *
 * The handler is "timeline" phase: it calls Timeline.insertGap() which causes
 * the M1 entry of board (afterBoard+1) to be delayed by a random duration in
 * [minSec, maxSec). Equivalent to the legacy IDLE_GAPS constant.
 */
const BaseHandler = require("./BaseHandler");

class IdleGapHandler extends BaseHandler {
  static get phase() {
    return "timeline";
  }

  apply(timeline /* config */) {
    const { afterBoard, minSec, maxSec } = this.event;
    if (typeof afterBoard !== "number" || afterBoard < 1) {
      throw new Error(
        `idleGap: afterBoard must be a positive integer (got ${afterBoard})`
      );
    }
    if (typeof minSec !== "number" || typeof maxSec !== "number") {
      throw new Error(`idleGap: minSec and maxSec must be numbers`);
    }
    // Convert 1-based "afterBoard" to 0-based for Timeline (which uses 0-based)
    timeline.insertGap(afterBoard - 1, minSec, maxSec);
  }
}

module.exports = IdleGapHandler;
