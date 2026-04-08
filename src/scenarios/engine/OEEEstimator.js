/**
 * Computes expected OEE per machine from a board×machine timeline.
 *
 * Refactor of printExpectedOEE() from the legacy generate_realistic_data.js
 * (lines 394-459). Returns structured numbers; the runner formats the table.
 *
 * Algorithm (matches IoTrack new_smt_analysis):
 * - PPT = lastExit - firstEntry over the whole line
 * - Per machine:
 *   - runtimeMs = sum of contiguous operating periods (gap > 60s splits a period)
 *   - idealCycleMs = 25th percentile of cycle diffs (exit→exit deltas)
 *   - avgCycleMs   = mean of cycle diffs
 *   - availability = runtime / PPT
 *   - performance  = (idealCycle * totalBoards) / runtime
 *   - quality      = 1.0 (synthetic)
 *   - oee = availability * performance * quality
 */
class OEEEstimator {
  /** @param {Object} config - normalized scenario config */
  constructor(config) {
    this.config = config;
    this.machines = config.line.machines;
    this.totalBoards = config.run.totalBoards;
  }

  /**
   * @param {Array<Array<{entryTime:number, exitTime:number}>>} boardTimes
   * @returns {{
   *   pptMs: number,
   *   perMachine: Array<{
   *     name: string, id: number,
   *     runtimeMs: number, idealCycleMs: number, avgCycleMs: number,
   *     availability: number, performance: number, quality: number, oee: number
   *   }>
   * }}
   */
  estimate(boardTimes) {
    const numMachines = this.machines.length;
    const firstEntry = boardTimes[0][0].entryTime;
    const lastExit = boardTimes[this.totalBoards - 1][numMachines - 1].exitTime;
    const pptMs = lastExit - firstEntry;

    const perMachine = [];

    for (let m = 0; m < numMachines; m++) {
      const machine = this.machines[m];
      const exits = [];

      // Runtime: contiguous operating periods, gap > 60s splits
      let runtimeMs = 0;
      let opStart = boardTimes[0][m].entryTime;

      for (let b = 0; b < this.totalBoards; b++) {
        exits.push(boardTimes[b][m].exitTime);
        if (b > 0) {
          const gap =
            boardTimes[b][m].entryTime - boardTimes[b - 1][m].exitTime;
          if (gap > 60_000) {
            runtimeMs += boardTimes[b - 1][m].exitTime - opStart;
            opStart = boardTimes[b][m].entryTime;
          }
        }
      }
      runtimeMs += boardTimes[this.totalBoards - 1][m].exitTime - opStart;

      // Cycle diffs (exit→exit)
      const diffs = [];
      for (let i = 1; i < exits.length; i++) {
        diffs.push(exits[i] - exits[i - 1]);
      }
      diffs.sort((a, b) => a - b);

      const q1Idx = Math.floor(diffs.length * 0.25);
      const idealCycleMs = diffs[q1Idx] ?? 0;
      const avgCycleMs =
        diffs.length > 0 ? diffs.reduce((a, b) => a + b, 0) / diffs.length : 0;

      const availability = pptMs > 0 ? runtimeMs / pptMs : 0;
      const performance =
        runtimeMs > 0 ? (idealCycleMs * this.totalBoards) / runtimeMs : 0;
      const quality = 1.0;
      const oee = availability * performance * quality;

      perMachine.push({
        name: machine.name,
        id: machine.id,
        runtimeMs,
        idealCycleMs,
        avgCycleMs,
        availability,
        performance,
        quality,
        oee,
      });
    }

    return { pptMs, perMachine };
  }
}

module.exports = OEEEstimator;
