/**
 * Works out the coves' marks at sea (src/client/coves.js sketch) off the main
 * thread: making a cove's ground (src/sim/hideout.js coveFor) takes tens of
 * milliseconds, which would jolt the sea as a ship comes up on one.
 *
 * In: { key, b }, b a public base. Out: { key, field, placed }.
 */
import polys from '../../assets/chart.js';
import { Chart } from '../sim/chart.js';
import { sketch } from './coves.js';

let chart = null;
self.onmessage = ({ data: m }) => {
  chart ||= new Chart(polys);
  const r = sketch(chart, m.b);
  self.postMessage({ key: m.key, ...r }, [r.field.buffer]);
};
