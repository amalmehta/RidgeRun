// Steering by leaning a phone or with a game controller, and the thump one feels in the hand.
const RAD = Math.PI / 180;
const FULL = 24 * RAD; // how far a phone is tipped for the hardest turn
const STILL = 2 * RAD; // tipped less than this, it goes straight on
const LOOSE = 0.14; // how far a stick may rest from its middle

const past = (v, gap, full) => Math.sign(v) * Math.min(1, Math.max(0, Math.abs(v) - gap) / (full - gap));

/**
 * How hard to turn, -1 (left) to 1, from the angles a phone reports in degrees and which way up its screen is. It asks
 * only how far the screen's right edge is below its left one, so lying flat, upright or on its side all work.
 */
export function steerFrom({ beta, gamma }, angle = 0) {
  if (!Number.isFinite(beta) || !Number.isFinite(gamma)) return 0;
  const [b, g, a] = [beta * RAD, gamma * RAD, angle * RAD];
  const [x, y] = [Math.cos(b) * Math.sin(g), -Math.sin(b)]; // which way is down, along the phone's own right and top
  return past(Math.asin(Math.max(-1, Math.min(1, x * Math.cos(a) - y * Math.sin(a)))), STILL, FULL);
}

/** What a controller asks for, in its standard layout. `was` holds the buttons down last time; `pressed` those new since. */
export function readPad({ axes, buttons }, was = new Set()) {
  const down = (i) => Boolean(buttons[i]?.pressed);
  const pull = (i) => buttons[i]?.value ?? 0;
  const now = new Set(buttons.flatMap((b, i) => (b.pressed ? [i] : [])));
  return {
    steer: (down(15) ? 1 : 0) - (down(14) ? 1 : 0) || past(axes[0] ?? 0, LOOSE, 1),
    brake: Math.max(down(13) || down(1) ? 1 : 0, pull(6) > 0.05 ? pull(6) : 0),
    push: down(12) || down(0) || pull(7) > 0.3,
    look: [past(axes[2] ?? 0, LOOSE, 1), past(axes[3] ?? 0, LOOSE, 1)],
    pressed: [...now].filter((i) => !was.has(i)),
    down: now,
  };
}

/** Listens to how the phone is held. */
export class Tilt {
  constructor() {
    this.on = false; // whether the phone has said anything
    this.steer = 0;
    this.hear = (e) => {
      if (e.gamma === null) return; // a device without the sensor sends one empty event
      this.on = true;
      this.steer = steerFrom(e, screen.orientation?.angle ?? window.orientation ?? 0);
    };
  }

  static get possible() {
    return isSecureContext && 'DeviceOrientationEvent' in window;
  }

  /** Start listening; false if that was refused, null if it could not be asked. iPhones ask first, and only just after a tap. */
  async start() {
    if (this.listening) return true;
    this.asking = true;
    try {
      const asked = await DeviceOrientationEvent.requestPermission?.();
      if (asked && asked !== 'granted') return false;
    } catch {
      return null;
    } finally {
      this.asking = false;
    }
    this.listening = true;
    addEventListener('deviceorientation', this.hear);
    return true;
  }

  stop() {
    removeEventListener('deviceorientation', this.hear);
    Object.assign(this, { listening: false, on: false, steer: 0 });
  }
}

/** A thump, 0 to 1, in the controller or phone in hand. Neither has to be able to. */
export function shake(hard, pad) {
  const ms = Math.round(40 + 160 * hard);
  try {
    if (pad) pad.vibrationActuator?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: hard, weakMagnitude: hard * 0.6 })?.catch?.(() => {});
    else navigator.vibrate?.(Math.round(ms / 3));
  } catch {
    // Not on this one.
  }
}
