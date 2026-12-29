// Picks how many pixels to draw, and then how much far-off detail, so the picture stays smooth. Fed one frame time at a time.

const FLOOR = 0.7;
const STEP = 0.85;
const SLOW = 18.5; // ms: clearly missing 60 frames a second
export const LEVELS = 2; // how many times detail can be cut once there are as few pixels as allowed
const FRAMES = 90; // judge on the middle of this many frames, not on one hiccup

export class Sharpness {
  constructor(best) {
    this.best = best;
    this.ratio = best;
    this.level = 0; // of detail left out
    this.times = [];
    this.before = null; // frame time that led to the last lowering
    this.helped = 0.95; // share of `before` it has to come down to for that to have been worth it
    this.wait = 6; // good spells needed before trying sharper again; doubles after each failed try
    this.good = 0;
    this.raised = false;
    this.capped = false; // nothing more to try
    this.trying = false; // less detail, after fewer pixels didn't help
  }

  /** Returns the pixel ratio to use from now on. `level` may have changed too. */
  frame(ms) {
    if (ms > 200) return this.ratio; // the page was hidden or busy, not slow
    this.times.push(ms);
    if (this.times.length < FRAMES) return this.ratio;
    const middle = this.times.sort((a, b) => a - b)[FRAMES >> 1];
    this.times = [];

    if (this.before && middle > this.before * this.helped && middle > SLOW) {
      // Fewer pixels didn't help. Less detail might, if it is the trees that take the time. If not, something else
      // sets the pace: a 30 or 50 Hz display, say.
      this.trying = !this.trying && this.level < LEVELS;
      this.level = this.trying ? LEVELS : 0;
      this.capped = !this.trying;
      this.before = this.trying ? middle : null;
      this.helped = 0.95;
      return (this.ratio = this.best);
    }
    if (this.trying) this.capped = true; // it did help, and pixels don't
    this.trying = false;
    this.before = null;
    if (this.capped) return this.ratio;
    if (middle > SLOW) {
      if (this.raised) this.wait *= 2;
      this.raised = false;
      this.good = 0;
      if (this.ratio > FLOOR) {
        const fewer = Math.max(FLOOR, this.ratio * STEP);
        this.before = middle;
        this.helped = 1 - (1 - fewer / this.ratio) / 3; // the last step down is a smaller one
        this.ratio = fewer;
      } else if (this.level < LEVELS) this.level++; // not judged: every little counts by now
    } else if (this.ratio < this.best && ++this.good >= this.wait) {
      this.good = 0;
      this.raised = true;
      if (this.level) this.level--;
      else this.ratio = Math.min(this.best, this.ratio / STEP);
    }
    return this.ratio;
  }
}
