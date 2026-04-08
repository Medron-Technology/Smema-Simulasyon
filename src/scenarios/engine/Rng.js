/**
 * Seedable PRNG (Mulberry32) with helpers for normal-distributed and
 * uniform sampling. Falls back to Math.random when seed is null.
 *
 * Why Mulberry32: deterministic across Node versions, ~10 lines, no deps.
 */
class Rng {
  constructor(seed) {
    this.seeded = seed != null;
    if (this.seeded) {
      let s = seed >>> 0;
      this.next = () => {
        s = (s + 0x6d2b79f5) >>> 0;
        let t = s;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    } else {
      this.next = Math.random;
    }
  }

  /** Uniform random in [min, max) */
  between(min, max) {
    return min + this.next() * (max - min);
  }

  /**
   * Normal-distributed sample via Box–Muller. Floor at mean*0.6 to match
   * the legacy generate_realistic_data.js behavior (line 122).
   */
  normal(mean, std) {
    let u1;
    do {
      u1 = this.next();
    } while (u1 === 0);
    const u2 = this.next();
    const z = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
    return Math.max(mean * 0.6, mean + z * std);
  }

  /** Pick a random element from a non-empty array */
  pick(arr) {
    return arr[Math.floor(this.next() * arr.length)];
  }

  /** Returns true with probability p (0..1) */
  chance(p) {
    return this.next() < p;
  }
}

module.exports = Rng;
