/**
 * The public page's entry: mounts the NFL Data views (src/package/) on #app with the data baked in at build time
 * (no network) and the nflverse adapter's wording, and keeps the route in the location hash.
 */
import data from '@roster-data';
import { mountNflData } from '../package/index.ts';
import { NFLVERSE_LABELS, NFLVERSE_TITLE } from '../sources/nflverse/labels.ts';

const app = document.getElementById('app');
if (app) {
  mountNflData(app, data, {
    source: NFLVERSE_LABELS,
    title: NFLVERSE_TITLE,
    route: location.hash,
    onRoute: (h) => {
      try {
        history.replaceState(null, '', h ? `#${h}` : location.pathname + location.search);
      } catch {
        /* sandboxed frames may refuse; the page works without it */
      }
    },
  });
}
