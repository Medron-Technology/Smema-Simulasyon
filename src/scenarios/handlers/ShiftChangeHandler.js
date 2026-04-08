/**
 * Shift change handler — global pause that delays M1 entry of a board,
 * shifting all subsequent boards forward in time.
 *
 * Event config:
 *   {
 *     type: "shiftChange",
 *     atBoard: 25,        // 1-based; the board whose M1 entry is delayed
 *     durationMin: 15,    // pause length in minutes
 *     reason?: "...",
 *   }
 *
 * Phase: timeline (calls Timeline.globalPause).
 *
 * Effect: a planned downtime (vardiya değişimi). Unlike `idleGap` (which
 * uses a randomized range), shift changes are deterministic and typically
 * documented in MES as planned non-production time. The OEE estimator sees
 * the >60s gap and splits the operating period accordingly.
 *
 * Note: in PR3 only `atBoard` is supported. `atTime` (wall-clock based) is
 * deferred to a future PR — it requires resolving a clock time to the
 * appropriate board index after timeline computation.
 */
const BaseHandler = require("./BaseHandler");

class ShiftChangeHandler extends BaseHandler {
  static get phase() {
    return "timeline";
  }

  apply(timeline /* config */) {
    const { atBoard, durationMin } = this.event;

    if (typeof atBoard !== "number" || atBoard < 1) {
      throw new Error(
        `shiftChange: atBoard must be a positive integer (got ${atBoard})`
      );
    }
    if (typeof durationMin !== "number" || durationMin <= 0) {
      throw new Error(
        `shiftChange: durationMin must be a positive number (got ${durationMin})`
      );
    }
    if (atBoard - 1 >= timeline.totalBoards) {
      throw new Error(
        `shiftChange: atBoard=${atBoard} exceeds totalBoards=${timeline.totalBoards}`
      );
    }

    timeline.globalPause(atBoard - 1, durationMin);
  }
}

module.exports = ShiftChangeHandler;
