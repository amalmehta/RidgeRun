// How bright light turns into colours on a screen. This is the usual "neutral" curve with one change: that one takes a little
// away from every colour, to make up for the gleam of glossy things, and nothing here is glossy. It left deep skies, the lake and
// dark needles short of red beside photographs of the place.
import { Fn, If, div, max, min, mix, mul, select, sub, vec3 } from 'three/tsl';

const LESS = 0.65; // the share of that gleam still taken away; set against photographs of clear days on the ridge
const [STARTS, FADES] = [0.76, 0.15]; // how bright a colour is before it is held back, and how soon it then turns white

export const onFilm = Fn(([light, exposure]) => {
  const colour = light.mul(exposure).toVar();
  const least = min(colour.r, min(colour.g, colour.b)).toVar();
  colour.subAssign(select(least.lessThan(0.08), least.sub(mul(6.25, least, least)), 0.04).mul(LESS));
  const peak = max(colour.r, max(colour.g, colour.b)).toVar();
  If(peak.greaterThanEqual(STARTS), () => {
    const room = 1 - STARTS;
    const held = sub(1, div(room * room, peak.add(room - STARTS))).toVar();
    const pale = sub(1, div(1, peak.sub(held).mul(FADES).add(1)));
    colour.assign(mix(colour.mul(held.div(peak)), vec3(held), pale));
  });
  return colour;
}, { light: 'vec3', exposure: 'float', return: 'vec3' });
