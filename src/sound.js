// Wind and ski sounds, made from filtered noise as they play: there are no recordings.
const LOUDEST = 24; // metres per second at which the wind is at its loudest

/** A stretch of even noise, looped. */
function noise(context, seconds) {
  const buffer = context.createBuffer(1, Math.round(context.sampleRate * seconds), context.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  source.start();
  return source;
}

function filter(context, type, frequency, Q = 0.7) {
  const f = context.createBiquadFilter();
  Object.assign(f, { type });
  f.frequency.value = frequency;
  f.Q.value = Q;
  return f;
}

/** What to play: speed in metres per second, how hard the skis are turning, 0 to 1, and whether it is snowing. */
export function mix(speed, edge, snowing = false) {
  const v = Math.min(1, Math.max(0, speed / LOUDEST));
  return { wind: Math.min(0.55, 0.5 * v * v + (snowing ? 0.09 : 0)), pitch: 260 + 620 * v, skis: v * (0.05 + 0.16 * Math.min(1, Math.max(0, edge))) };
}

/** The sounds, wired up. Returns a function that sets them for a speed and turn. */
export function play(context, out) {
  const wind = context.createGain();
  const skis = context.createGain();
  wind.gain.value = skis.gain.value = 0;
  const whistle = filter(context, 'bandpass', 300, 0.6);
  // Slow, uneven gusts: two swings that never line up.
  const gusts = context.createGain();
  for (const [rate, depth] of [[0.13, 0.2], [0.31, 0.12]]) {
    const swing = context.createOscillator();
    const amount = context.createGain();
    swing.frequency.value = rate;
    amount.gain.value = depth;
    swing.connect(amount).connect(gusts.gain);
    swing.start();
  }
  noise(context, 5.3).connect(filter(context, 'lowpass', 900)).connect(whistle).connect(gusts).connect(wind).connect(out);
  noise(context, 3.7).connect(filter(context, 'highpass', 1500)).connect(filter(context, 'lowpass', 5200)).connect(skis).connect(out);
  return (speed, edge, snowing) => {
    const to = mix(speed, edge, snowing);
    const now = context.currentTime;
    wind.gain.setTargetAtTime(to.wind, now, 0.25);
    whistle.frequency.setTargetAtTime(to.pitch, now, 0.25);
    skis.gain.setTargetAtTime(to.skis, now, 0.08);
  };
}

export class Sound {
  on = false;

  /** False too while a browser is still holding the sound back for a click it accepts. */
  get playing() {
    return this.on && this.context.state === 'running';
  }

  /** Browsers only allow sound after a click or key press, so call this from one. */
  turn(on) {
    this.on = on;
    if (on && !this.context) {
      this.context = new AudioContext();
      this.set = play(this.context, this.context.destination);
    }
    if (on) this.context.resume();
    else this.context?.suspend();
  }

  /** Quiet while the page is out of sight, when no frames run to steer the sound. */
  hush(hidden) {
    if (this.on) this.context[hidden ? 'suspend' : 'resume']();
  }

  follow(speed, edge, snowing) {
    if (this.on && this.context) this.set(speed, edge, snowing);
  }
}
