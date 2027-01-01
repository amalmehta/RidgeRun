// How the lake looks from kilometres away, where no single wave can be seen: gusts roughen it in patches, the sun or moon
// glitters off the slopes that happen to face it, and the shallows are paler. The waves are invented; how often a wave tilts how far
// follows measurements of real water (Cox and Munk, 1954).
import { Fn, If, cameraPosition, clamp, dFdx, dFdy, dot, exp, float, max, mix, normalize, pow, smoothstep, texture, vec2, vec3 } from 'three/tsl';

const DEEP = [0.007, 0.015, 0.024]; // approximate: deep, very clear water seen from above, set against photographs from the ridge
const SHALLOW = [0.05, 0.135, 0.14]; // approximate: pale sand under a few metres of it
const SHELF = 12; // metres; the lake's floor, which is invented, gets no deeper
const GLOW = [0.34, 0.47, 0.42]; // share of the town's light that comes back off it. Set by eye.
const DRIFTS = 5; // metres per second that gusts move
const CALM = [0.006, 0.11]; // how much waves tilt (mean square), and how high above the horizon the sky they mirror lies
const ROUGH = [0.034, 0.22]; // the same in a gust

/**
 * The lake's colour at `surface`, before the air in front of it. wind: [east, south] it blows toward. now: seconds. level: the lake's height.
 * grain: the snow's tiling bumps, used for gusts. The rest is the scene's shared pieces.
 */
export function lakeColour(surface, { wind, now, level, grain, groundHeight, daylight, sunlight, toSun, skyColour, night, clouds }) {
  const [windX, windZ] = wind;
  const along = (v) => vec2(dot(v, vec2(-windZ, windX)), dot(v, vec2(windX, windZ))); // across the wind, and along it
  return Fn(() => {
    const xz = surface.xz;
    const [right, down] = [dFdx(xz).toVar(), dFdy(xz).toVar()];
    const ray = normalize(surface.sub(cameraPosition)).toVar();
    const spot = along(xz).sub(vec2(0, now.mul(DRIFTS))).toVar();
    const [stepX, stepY] = [along(right).toVar(), along(down).toVar()];
    const read = (wide, long) => texture(grain, spot.div(vec2(wide, long))).grad(stepX.div(vec2(wide, long)), stepY.div(vec2(wide, long)));
    // Gusts come in streaks along the wind, large ones carrying small.
    const gust = clamp(read(9000, 26000).r.mul(0.3).add(read(3100, 7000).g.mul(0.2)).add(read(700, 1300).r.mul(0.12)).add(0.45), 0, 1).toVar();
    const sunned = float(1).toVar();
    If(clouds.there.greaterThan(0), () => {
      sunned.assign(clouds.sunAt(surface));
    });

    const depth = max(float(level).sub(groundHeight(xz)), 0).toVar();
    const sand = pow(depth.div(SHELF).oneMinus().max(0), 1.7).toVar();
    const body = mix(vec3(...DEEP), vec3(...SHALLOW), sand).mul(daylight).mul(sunned.mul(0.85).add(0.15)).toVar();
    // The town lights the air above it, and the water passes some of that on.
    If(night.on.greaterThan(0), () => {
      body.addAssign(night.townOn(xz).mul(vec3(...GLOW)));
    });

    // Waves tilt the surface, so from far off it mirrors sky well above the horizon, and higher up in a gust.
    const tilted = mix(float(CALM[1]), float(ROUGH[1]), gust).toVar();
    const facing = max(ray.y.abs(), tilted);
    const mirror = pow(facing.oneMinus(), 5).mul(0.98).add(0.02);
    const above = skyColour(ray, facing.asin().add(tilted.mul(1.7))).toVar();
    above.assign(mix(above, clouds.white, clouds.there.mul(0.2)));
    const water = mix(body, above, mirror).toVar();

    const half = normalize(toSun.sub(ray)).toVar();
    const rough = mix(float(CALM[0]), float(ROUGH[0]), gust);
    const slope = dot(half.xz, half.xz).div(half.y.mul(half.y));
    If(slope.lessThan(rough.mul(7)), () => { // elsewhere there is as good as none
      const fresnel = pow(dot(half, ray).add(1), 5).mul(0.98).add(0.02);
      const share = exp(slope.div(rough).negate()).div(rough.mul(Math.PI)).mul(fresnel).div(max(ray.y.negate(), 0.1).mul(4).mul(half.y.pow(4)));
      const twinkle = max(read(90, 60).g.mul(0.9).add(1), 0.1); // fades by itself where a pixel holds many
      water.addAssign(sunlight.mul(share).mul(twinkle).mul(sunned));
    });
    return water;
  })();
}
