/**
 * The mount check's page (test/browser/check-mount.mjs drives it in a real browser): mounts the package's views on
 * #app with the committed sample data and nflverse wording, or with the fictional league built in the page, and
 * exposes mount/teardown to the driver. Test harness only; never shipped.
 */
import sample from '../fixtures/sample-output.json';
import { buildModel, mountNflData, type ModelOutput } from '../../src/package/index.ts';
import { NFLVERSE_LABELS } from '../../src/sources/nflverse/labels.ts';
import { FICTIONAL_LABELS, fictionalInputs } from '../fixtures/fictional.ts';

interface Harness {
  /** Mount `which` data opening on `route`; returns nothing (the driver reads the DOM). */
  mount(which: 'sample' | 'fictional', route?: string): void;
  /** A team id and two players with a player page, from `which` data: what the driver routes to. */
  ids(which: 'sample' | 'fictional'): { team: string; players: string[] };
  /** Run the last mount's teardown. */
  teardown(): void;
  /** Routes the views reported through onRoute, in order. */
  routes: string[];
  /** keydown listeners on the document added and not yet removed (counted by wrapping add/removeEventListener). */
  keyListeners(): number;
}

// count document keydown listeners, so the driver can see the teardown removes the one the views add
const live = new Set<unknown>();
const add = document.addEventListener.bind(document);
const remove = document.removeEventListener.bind(document);
document.addEventListener = ((type: string, fn: EventListenerOrEventListenerObject, opts?: boolean | AddEventListenerOptions) => {
  if (type === 'keydown') live.add(fn);
  add(type, fn, opts);
}) as typeof document.addEventListener;
document.removeEventListener = ((type: string, fn: EventListenerOrEventListenerObject, opts?: boolean | EventListenerOptions) => {
  if (type === 'keydown') live.delete(fn);
  remove(type, fn, opts);
}) as typeof document.removeEventListener;

const app = document.getElementById('app') as HTMLElement;
const built: Partial<Record<'sample' | 'fictional', ModelOutput>> = {};
const dataOf = (which: 'sample' | 'fictional'): ModelOutput =>
  (built[which] ??= which === 'sample'
    ? (sample as unknown as ModelOutput)
    : buildModel(fictionalInputs(), { sources: [], dataAsOf: '2030-10-06' }));
let down: (() => void) | null = null;
const harness: Harness = {
  routes: [],
  ids(which) {
    const d = dataOf(which);
    return { team: d.teams[0]?.team ?? '', players: d.profiles.slice(0, 2).map((p) => p.id) };
  },
  mount(which, route = '') {
    down?.();
    const data = dataOf(which);
    down = mountNflData(app, data, {
      source: which === 'sample' ? NFLVERSE_LABELS : FICTIONAL_LABELS,
      route,
      onRoute: (r) => harness.routes.push(r),
    });
  },
  teardown() {
    down?.();
    down = null;
  },
  keyListeners: () => live.size,
};
(window as unknown as { harness: Harness }).harness = harness;
