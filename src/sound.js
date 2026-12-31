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

/**
 * What to play: speed in metres per second, how hard the skis are turning, 0 to 1, how windy the weather is (1 while it snows, more on a ridge in a gust), how near a
 * lift tower is, 0 to 1, whether the skis are on the snow, how fast they slide sideways, in metres per second, and
 * how deep and how icy the snow is, 0 to 1.
 */
export function mix(speed, edge, windy = 0, lift = 0, touching = true, skid = 0, deep = 0, ice = 0) {
  const v = Math.min(1, Math.max(0, speed / LOUDEST));
  return { wind: Math.min(0.55, 0.5 * v * v + 0.09 * windy), pitch: 260 + 620 * v, skis: touching ? v * (0.05 + 0.16 * Math.min(1, Math.max(0, edge))) * (1 - 0.35 * deep) * (1 + 0.8 * ice) : 0, tone: 5200 - 3900 * deep + 3000 * ice, lift: 0.09 * Math.min(1, Math.max(0, lift)), scrape: touching ? 0.2 * Math.min(1, Math.max(0, skid - 0.4) / 4) * (1 - 0.6 * deep) * (1 + ice) : 0 };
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
  const tone = filter(context, 'lowpass', 5200); // a hiss on packed snow, a hush in powder, a rasp on ice
  noise(context, 3.7).connect(filter(context, 'highpass', 1500)).connect(tone).connect(skis).connect(out);
  // A lift tower: a low motor hum, and wheels rattling as the rope runs over them.
  const lift = context.createGain();
  lift.gain.value = 0;
  for (const [pitch, loud] of [[58, 0.5], [116.6, 0.3], [233, 0.1]]) {
    const hum = context.createOscillator();
    const level = context.createGain();
    hum.frequency.value = pitch;
    level.gain.value = loud;
    hum.connect(level).connect(lift);
    hum.start();
  }
  const rattle = context.createGain();
  const wheels = context.createOscillator();
  const depth = context.createGain();
  rattle.gain.value = 0.5;
  wheels.frequency.value = 9;
  depth.gain.value = 0.35;
  wheels.connect(depth).connect(rattle.gain);
  wheels.start();
  noise(context, 2.9).connect(filter(context, 'bandpass', 420, 1.6)).connect(rattle).connect(lift);
  lift.connect(out);
  // Skis scraping sideways: lower and rougher than running straight.
  const scrape = context.createGain();
  scrape.gain.value = 0;
  noise(context, 3.1).connect(filter(context, 'bandpass', 720, 0.9)).connect(scrape).connect(out);
  return (...heard) => {
    const to = mix(...heard);
    const now = context.currentTime;
    wind.gain.setTargetAtTime(to.wind, now, 0.25);
    whistle.frequency.setTargetAtTime(to.pitch, now, 0.25);
    skis.gain.setTargetAtTime(to.skis, now, 0.08);
    tone.frequency.setTargetAtTime(to.tone, now, 0.12);
    lift.gain.setTargetAtTime(to.lift, now, 0.2);
    scrape.gain.setTargetAtTime(to.scrape, now, 0.05);
  };
}

/** A short burst of noise that dies away: `loud` 0 to 1, over `seconds`, below `pitch`. */
function burst(context, out, loud, seconds, pitch) {
  const now = context.currentTime;
  const gain = context.createGain();
  gain.gain.setValueAtTime(loud, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + seconds);
  const source = noise(context, seconds);
  source.connect(filter(context, 'lowpass', pitch)).connect(gain).connect(out);
  source.stop(now + seconds);
}

/** One soft note. */
function note(context, out, pitch, loud, seconds, after = 0) {
  const start = context.currentTime + after;
  const [tone, gain] = [context.createOscillator(), context.createGain()];
  tone.type = 'sine';
  tone.frequency.value = pitch;
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(loud, start + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
  tone.connect(gain).connect(out);
  tone.start(start);
  tone.stop(start + seconds);
}

export class Sound {
  last = -1; // when the last knock was, so that a run of bumps doesn't rattle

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

  /** Something hit, or a hard landing: 0 to 1. light: a pole, not a body. */
  knock(hard, light = false) {
    if (!this.playing || this.context.currentTime - this.last < 0.12) return;
    this.last = this.context.currentTime;
    const out = this.context.destination;
    burst(this.context, out, 0.25 + 0.6 * hard, light ? 0.07 : 0.16 + 0.12 * hard, light ? 2600 : 240 + 260 * hard);
    if (!light) note(this.context, out, 62, 0.35 * hard + 0.05, 0.22);
  }

  /** A fall: a long slide through the snow. */
  slide() {
    if (this.playing) burst(this.context, this.context.destination, 0.4, 1.3, 1500);
  }

  /** What the course says, as in Race.step(). */
  chime(says) {
    if (!this.playing) return;
    const notes = { started: [[660, 0.09, 0.25]], passed: [[880, 0.035, 0.12]], missed: [[196, 0.1, 0.35]], finished: [[660, 0.09, 0.3], [880, 0.09, 0.5, 0.16]] }[says];
    for (const [pitch, loud, seconds, after] of notes ?? []) note(this.context, this.context.destination, pitch, loud, seconds, after);
  }

  /** Takes what mix() does. */
  follow(...heard) {
    if (this.on && this.context) this.set(...heard);
  }
}
