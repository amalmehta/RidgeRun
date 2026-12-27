// Picks how many pixels to draw so the picture stays smooth. Fed one frame time at a time.

const FLOOR = 0.7;
const STEP = 0.85;
const SLOW = 18.5; // ms: clearly missing 60 frames a second
const FRAMES = 90; // judge on the middle of this many frames, not on one hiccup

export class Sharpness {
  constructor(best) {
    this.best = best;
    this.ratio = best;
    this.times = [];
    this.before = null; // frame time that led to the last lowering
    this.wait = 6; // good spells needed before trying sharper again; doubles after each failed try
    this.good = 0;
    this.raised = false;
    this.capped = false;
  }

  /** Returns the pixel ratio to use from now on. */
  frame(ms) {
    if (ms > 200) return this.ratio; // the page was hidden or busy, not slow
    this.times.push(ms);
    if (this.times.length < FRAMES) return this.ratio;
    const middle = this.times.sort((a, b) => a - b)[FRAMES >> 1];
    this.times = [];

    if (this.before && middle > this.before * 0.95 && middle > SLOW) {
      // Fewer pixels didn't help, so something else sets the pace: a 30 or 50 Hz display, say.
      this.capped = true;
      this.before = null;
      return (this.ratio = this.best);
    }
    this.before = null;
    if (this.capped) return this.ratio;
    if (middle > SLOW) {
      if (this.raised) this.wait *= 2;
      this.raised = false;
      this.good = 0;
      if (this.ratio > FLOOR) {
        this.before = middle;
        this.ratio = Math.max(FLOOR, this.ratio * STEP);
      }
    } else if (this.ratio < this.best && ++this.good >= this.wait) {
      this.good = 0;
      this.raised = true;
      this.ratio = Math.min(this.best, this.ratio / STEP);
    }
    return this.ratio;
  }
}
