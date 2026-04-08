/**
 * Board×machine timeline computation.
 *
 * Refactor of computeBoardTimeline() from the legacy generate_realistic_data.js
 * (lines 182-228). Adds a mutation API so timeline-phase event handlers
 * (idleGap, bottleneck, breakdown, shiftChange) can override cycle params,
 * insert idle gaps, and freeze machines before compute() runs.
 *
 * Output: boardTimes[boardIdx][machineIdx] = { entryTime, exitTime } in ms.
 */
class Timeline {
  /**
   * @param {Object} config - normalized scenario config
   * @param {Rng}    rng    - seedable RNG instance
   */
  constructor(config, rng) {
    this.config = config;
    this.rng = rng;
    this.machines = config.line.machines;
    this.totalBoards = config.run.totalBoards;
    this.transferMin = config.run.transferTimeMin;
    this.transferMax = config.run.transferTimeMax;

    // Mutations registered by timeline-phase handlers
    this._cycleOverrides = [];   // { machineIdx, fromBoard, toBoard, mean, std }
    this._idleGaps = [];         // { afterBoard, minSec, maxSec }
    this._entryDelays = [];      // { machineIdx, atBoard, durationSec } — machine offline before board
    this._globalPauses = [];     // { atBoard, durationMin } — applied to M1 entry of `atBoard`
  }

  // ─── Mutation API (called by handlers in the "timeline" phase) ───

  /**
   * Override cycle mean/std for a machine over a board range (inclusive).
   * @param {number} machineIdx
   * @param {number} fromBoard - 0-indexed
   * @param {number} toBoard   - 0-indexed inclusive
   * @param {number} mean      - seconds
   * @param {number|null} std  - seconds; null = keep machine's default
   */
  overrideCycle(machineIdx, fromBoard, toBoard, mean, std = null) {
    this._cycleOverrides.push({ machineIdx, fromBoard, toBoard, mean, std });
  }

  /**
   * Insert an idle gap after a specific board (delays board+1 M1 entry).
   * @param {number} afterBoard - 0-indexed
   * @param {number} minSec
   * @param {number} maxSec
   */
  insertGap(afterBoard, minSec, maxSec) {
    this._idleGaps.push({ afterBoard, minSec, maxSec });
  }

  /**
   * Delay a machine's entry for a specific board (machine offline before that
   * board enters). The delay is applied AFTER all other entry constraints,
   * producing a >60s between-board gap that the OEE estimator detects as a
   * runtime split → availability hit. Models a real machine breakdown.
   *
   * @param {number} machineIdx
   * @param {number} atBoard - 0-indexed
   * @param {number} durationSec
   */
  delayBoardEntry(machineIdx, atBoard, durationSec) {
    this._entryDelays.push({ machineIdx, atBoard, durationSec });
  }

  /**
   * Global pause: at the start of `atBoard`, all subsequent boards shift right
   * by `durationMin` minutes (M1 entry of atBoard is delayed).
   */
  globalPause(atBoard, durationMin) {
    this._globalPauses.push({ atBoard, durationMin });
  }

  // ─── Resolution helpers ───

  /**
   * Resolve a machine by name (e.g. "M5"), id (e.g. 16), or index (e.g. 4).
   * @returns {number} machineIdx (0-based)
   */
  resolveMachine(ref) {
    if (typeof ref === "number") {
      // Could be id or index — prefer name match first, fall back to direct index
      const byId = this.machines.findIndex((m) => m.id === ref);
      if (byId >= 0) return byId;
      if (ref >= 0 && ref < this.machines.length) return ref;
      throw new Error(`Cannot resolve machine: ${ref}`);
    }
    const byName = this.machines.findIndex((m) => m.name === ref);
    if (byName < 0) throw new Error(`Unknown machine name: ${ref}`);
    return byName;
  }

  // ─── Compute ───

  /**
   * Computes the full timeline. Returns boardTimes[b][m] = { entryTime, exitTime }.
   *
   * Algorithm (preserves legacy semantics):
   * - For each board b, for each machine m:
   *   - cycleMs = normalRandom(effectiveCycleMean, effectiveCycleStd) * 1000 + freezeAddMs
   *   - transferMs = randBetween(transferMin, transferMax) * 1000
   *   - if m === 0:
   *       b === 0: entryTime = startMs
   *       else:    entryTime = boardTimes[b-1][0].exitTime + transferMs
   *                + (any idle gap with afterBoard === b-1)
   *                + (any global pause with atBoard === b)
   *   - else:
   *       entryTime = max(
   *         boardTimes[b][m-1].exitTime + transferMs,
   *         (b > 0) ? boardTimes[b-1][m].exitTime + transferMs : 0
   *       )
   *   - exitTime = entryTime + cycleMs
   */
  compute() {
    const boardTimes = [];
    const startMs = Date.now() + this.config.run.startOffsetSec * 1000;
    const numMachines = this.machines.length;

    for (let b = 0; b < this.totalBoards; b++) {
      boardTimes[b] = [];

      for (let m = 0; m < numMachines; m++) {
        const machine = this.machines[m];
        const { mean, std } = this._effectiveCycleParams(m, b);
        const entryDelayMs = this._entryDelayMs(m, b);

        const cycleMs = this.rng.normal(mean, std) * 1000;
        const transferMs = this.rng.between(this.transferMin, this.transferMax) * 1000;

        let entryTime;

        if (m === 0) {
          if (b === 0) {
            entryTime = startMs;
          } else {
            entryTime = boardTimes[b - 1][0].exitTime + transferMs;

            // Idle gap after previous board (afterBoard is 0-indexed)
            for (const gap of this._idleGaps) {
              if (b - 1 === gap.afterBoard) {
                entryTime += this.rng.between(gap.minSec, gap.maxSec) * 1000;
              }
            }

            // Global pause at this board
            for (const pause of this._globalPauses) {
              if (b === pause.atBoard) {
                entryTime += pause.durationMin * 60 * 1000;
              }
            }
          }
        } else {
          entryTime = boardTimes[b][m - 1].exitTime + transferMs;
          if (b > 0) {
            const prevBoardExit =
              boardTimes[b - 1][m].exitTime +
              this.rng.between(this.transferMin, this.transferMax) * 1000;
            entryTime = Math.max(entryTime, prevBoardExit);
          }
        }

        // Apply machine offline delay (breakdown) — pushes entry forward,
        // creating a >60s between-board gap that OEE attributes to downtime.
        if (entryDelayMs > 0) {
          entryTime += entryDelayMs;
        }

        // Physical constraint: M_n cannot raise its exit signal until the
        // downstream machine M_(n+1) has taken the previous board off the
        // shared buffer (otherwise the pin is already at "last" and the
        // 0→1 transition is lost). This becomes load-bearing for slow
        // downstream machines (bottleneck) or downstream freezes (breakdown).
        let exitTime = entryTime + cycleMs;
        if (m < numMachines - 1 && b > 0) {
          const downstreamPrevEntry = boardTimes[b - 1][m + 1].entryTime;
          if (downstreamPrevEntry > exitTime) exitTime = downstreamPrevEntry;
        }

        boardTimes[b][m] = { entryTime, exitTime };
      }
    }

    return boardTimes;
  }

  // ─── Internal helpers ───

  _effectiveCycleParams(machineIdx, boardIdx) {
    const machine = this.machines[machineIdx];
    let mean = machine.cycleMean;
    let std = machine.cycleStd;

    // Apply noise jitter from config (multiplies std)
    if (this.config.noise && typeof this.config.noise.cycleJitterFactor === "number") {
      std = std * this.config.noise.cycleJitterFactor;
    }

    // Apply overrides (last one wins for overlapping ranges)
    for (const ov of this._cycleOverrides) {
      if (
        ov.machineIdx === machineIdx &&
        boardIdx >= ov.fromBoard &&
        boardIdx <= ov.toBoard
      ) {
        mean = ov.mean;
        if (ov.std != null) std = ov.std;
      }
    }

    return { mean, std };
  }

  _entryDelayMs(machineIdx, boardIdx) {
    let total = 0;
    for (const d of this._entryDelays) {
      if (d.machineIdx === machineIdx && d.atBoard === boardIdx) {
        total += d.durationSec * 1000;
      }
    }
    return total;
  }

  /** Diagnostic: list all registered mutations */
  describeMutations() {
    return {
      cycleOverrides: this._cycleOverrides.length,
      idleGaps: this._idleGaps.length,
      entryDelays: this._entryDelays.length,
      globalPauses: this._globalPauses.length,
    };
  }
}

module.exports = Timeline;
