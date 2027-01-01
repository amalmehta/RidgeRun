// Runs horizon.js in the background.
import { horizons } from './horizon.js';

let land;
let quick;
self.onmessage = ({ data }) => {
  if (data.land) ({ land, quick } = data);
  else {
    const planes = horizons(land, data.azimuth, quick);
    self.postMessage({ azimuth: data.azimuth, planes }, planes.filter(Boolean).map((p) => p.buffer));
  }
};
