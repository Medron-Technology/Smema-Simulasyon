/**
 * Inject error pulses on a machine's error pin to trigger BOARD_FAILED
 * events in the IoTrack new_smt_analysis consumer.
 *
 * Event config:
 *   {
 *     type: "errorInject",
 *     machine: "M3" | 12 | 2,        // name | id | index
 *     atBoards: [5, 12, 20],         // 1-based board numbers
 *     recoverySec?: 5,               // pulse width (default 5)
 *   }
 *
 * Phase: events (mutates the pin event stream after MessageBuilder.collectPinEvents).
 *
 * Semantics — read after studying new_smt_analysis.ts:
 *   - Active-low: error pins (smema_in3 / smema_in6) are held at 1 during
 *     normal operation. Consumer fires BOARD_FAILED when it sees the pin
 *     value === 0 in any incoming message (current value, not transition).
 *   - When BOARD_FAILED is recorded, the analysis function early-returns
 *     and skips entry/exit blocks (new_smt_analysis.ts:174-178). So the
 *     error pulse must NOT coincide with any in2/in5 transition on the
 *     same gateway, or that transition will be lost.
 *   - We model "1 error" as a 1→0→1 pulse: pin drops to 0 at the inject
 *     time, then back to 1 after `recoverySec` seconds.
 *
 * Algorithm:
 *   1. Resolve machine → errorPin mapping from line.machines[m].errorPin
 *   2. For each requested board, find a quiet window inside that machine's
 *      cycle on the error pin's gateway: a span of (recoverySec + safety)
 *      seconds with no other gateway events.
 *   3. Place the 1→0 event at the start of the gap, the 0→1 event
 *      `recoverySec` seconds later.
 *   4. If no clear window exists for a board, log a warning and skip it.
 */
const BaseHandler = require("./BaseHandler");

const SAFETY_MS = 1000;

class ErrorInjectHandler extends BaseHandler {
  static get phase() {
    return "events";
  }

  apply(pinEvents, config, boardTimes) {
    const { machine, atBoards, recoverySec = 5 } = this.event;

    // ─── Validate ───
    if (machine == null) {
      throw new Error("errorInject: `machine` is required");
    }
    if (!Array.isArray(atBoards) || atBoards.length === 0) {
      throw new Error("errorInject: `atBoards` must be a non-empty array of board numbers");
    }
    if (typeof recoverySec !== "number" || recoverySec <= 0) {
      throw new Error(`errorInject: recoverySec must be positive (got ${recoverySec})`);
    }

    const machines = config.line.machines;
    const machineIdx = resolveMachineIdx(machine, machines);
    const m = machines[machineIdx];

    if (!m.errorPin || !m.errorPin.pin) {
      throw new Error(
        `errorInject: machine ${m.name} has no errorPin in line config — add { errorPin: { gwIdx, pin } } to _line.js`
      );
    }

    const errorGwMac = config.line.gateways[m.errorPin.gwIdx].mac;
    const errorPinName = m.errorPin.pin;
    const recoveryMs = recoverySec * 1000;
    const gapNeededMs = recoveryMs + 2 * SAFETY_MS;

    // ─── Process each board ───
    const newEvents = [...pinEvents];
    const sortedBoards = [...atBoards].sort((a, b) => a - b);
    const totalBoards = boardTimes.length;
    let injectedCount = 0;
    let skippedCount = 0;

    for (const board1 of sortedBoards) {
      const b = board1 - 1;
      if (b < 0 || b >= totalBoards) {
        throw new Error(
          `errorInject: atBoard ${board1} out of range (totalBoards=${totalBoards})`
        );
      }

      const { entryTime, exitTime } = boardTimes[b][machineIdx];
      const cycleMs = exitTime - entryTime;

      if (cycleMs < gapNeededMs) {
        console.warn(
          `⚠️  errorInject: ${m.name} board ${board1} cycle ${(cycleMs / 1000).toFixed(1)}s < required ${(gapNeededMs / 1000).toFixed(1)}s, skipping`
        );
        skippedCount++;
        continue;
      }

      // Find a quiet window on the error gateway inside the cycle
      const cycleEvents = newEvents
        .filter(
          (e) =>
            e.gwMac === errorGwMac &&
            e.timeMs >= entryTime &&
            e.timeMs <= exitTime
        )
        .sort((a, b) => a.timeMs - b.timeMs);

      let injectionStart = null;
      let cursor = entryTime + SAFETY_MS;

      for (const e of cycleEvents) {
        if (e.timeMs - cursor >= gapNeededMs) {
          injectionStart = cursor + SAFETY_MS;
          break;
        }
        cursor = e.timeMs + SAFETY_MS;
      }
      if (injectionStart == null && exitTime - cursor >= gapNeededMs) {
        injectionStart = cursor + SAFETY_MS;
      }

      if (injectionStart == null) {
        console.warn(
          `⚠️  errorInject: no clear ${(gapNeededMs / 1000).toFixed(1)}s gap on ${errorGwMac} during ${m.name} board ${board1}, skipping`
        );
        skippedCount++;
        continue;
      }

      const recoveryAt = injectionStart + recoveryMs;

      newEvents.push({
        timeMs: injectionStart,
        gwMac: errorGwMac,
        pin: errorPinName,
        value: 0,
        label: `B${board1} ${m.name} error-inject`,
      });
      newEvents.push({
        timeMs: recoveryAt,
        gwMac: errorGwMac,
        pin: errorPinName,
        value: 1,
        label: `B${board1} ${m.name} error-recovery`,
      });
      injectedCount++;
    }

    console.log(
      `   💥 errorInject ${m.name} (${errorGwMac} ${errorPinName}): ${injectedCount} pulses injected, ${skippedCount} skipped`
    );

    return newEvents;
  }
}

// ─── Helper ───
function resolveMachineIdx(ref, machines) {
  if (typeof ref === "number") {
    const byId = machines.findIndex((m) => m.id === ref);
    if (byId >= 0) return byId;
    if (ref >= 0 && ref < machines.length) return ref;
    throw new Error(`Cannot resolve machine: ${ref}`);
  }
  const byName = machines.findIndex((m) => m.name === ref);
  if (byName < 0) throw new Error(`Unknown machine name: ${ref}`);
  return byName;
}

module.exports = ErrorInjectHandler;
