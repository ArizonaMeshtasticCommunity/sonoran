/*
 * The Santa tracker: where he is, when he reaches Arizona, and that he
 * stays off until a reader asks for him.
 *
 * The expected times come from the rule, worked out by hand here: at
 * longitude L, midnight by the sun is 24 h x (180 - L) / 360 after it is
 * midnight at 180 E, which is 12:00 UTC on December 24.
 */
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const SRC = readFileSync(
  new URL('../../../src/sonoran/web/static/santa.js', import.meta.url), 'utf8',
);

let failed = 0;
const eq = (name, got, want) => {
  if (JSON.stringify(got) === JSON.stringify(want)) console.log(`  PASS ${name}`);
  else { failed += 1; console.log(`  FAIL ${name}\n       got  ${JSON.stringify(got)}\n       want ${JSON.stringify(want)}`); }
};
const near = (name, got, want, by) => {
  if (typeof got === 'number' && Math.abs(got - want) <= by) console.log(`  PASS ${name}`);
  else { failed += 1; console.log(`  FAIL ${name}\n       got  ${got}\n       want ${want} +/- ${by}`); }
};

/** The module, with a stand-in for Leaflet, a clock and a setting. */
function load({ setting = 'off' } = {}) {
  const timers = new Map();
  let nextTimer = 1;
  const listeners = new Set();
  const store = { santa: setting };
  const layers = new Set();
  const node = () => ({
    children: [], attrs: {}, hidden: false, textContent: '', on: {},
    setAttribute(k, v) { this.attrs[k] = v; },
    append(...c) { this.children.push(...c); },
    addEventListener(type, fn) { this.on[type] = fn; },
  });
  const layer = (extra = {}) => ({
    addTo() { layers.add(this); return this; },
    remove() { layers.delete(this); return this; },
    ...extra,
  });
  const L = {
    divIcon: (options) => options,
    marker: (at, options) => layer({ kind: 'marker', at, options, setLatLng(p) { this.at = p; } }),
    polyline: (at, options) => layer({ kind: 'trail', at, options, setLatLngs(p) { this.at = p; } }),
    Control: {
      extend: (spec) => function Made() {
        return layer({ kind: 'panel', box: spec.onAdd(), position: spec.options.position });
      },
    },
    DomEvent: { disableClickPropagation() {}, disableScrollPropagation() {} },
  };
  const window = {
    L,
    SonoranSettings: {
      get: (name) => store[name],
      set(name, value) {
        if (store[name] === value) return false;
        store[name] = value;
        for (const fn of listeners) fn(name, value);
        return true;
      },
      onChange: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    },
  };
  const sandbox = {
    window, console, Intl, Date, Math,
    document: { hidden: false, createElement: node },
    setInterval: (fn) => { timers.set(nextTimer, fn); return nextTimer++; },
    clearInterval: (id) => timers.delete(id),
  };
  vm.createContext(sandbox);
  new vm.Script(SRC).runInContext(sandbox);
  const map = {
    handlers: {}, views: [], center: { lat: 34, lng: -111.5 }, zoom: 7, width: 800,
    on(type, fn) { this.handlers[type] = fn; return this; },
    getCenter() { return this.center; },
    getZoom() { return this.zoom; },
    getContainer() { return { clientWidth: this.width }; },
    setView(at, zoom, options) {
      this.center = Array.isArray(at) ? { lat: at[0], lng: at[1] } : at;
      this.zoom = zoom;
      this.views.push([this.center.lat, this.center.lng, zoom, options]);
      return this;
    },
  };
  return {
    S: window.SonoranSanta,
    settings: window.SonoranSettings,
    map,
    timers,
    tick: () => { for (const fn of [...timers.values()]) fn(); },
    of: (kind) => [...layers].find((one) => one.kind === kind),
    layers,
    document: sandbox.document,
    button: node(),
  };
}

const at = (text) => Date.parse(text);
const text = (box) => [box.textContent, ...(box.children || []).map(text)].join(' ');

// --- the route -------------------------------------------------------
{
  const { S } = load();
  const longitudes = S.STOPS.map((stop) => stop.lon);
  eq('the stops run west, so he never turns back',
    longitudes, [...longitudes].sort((a, b) => b - a));
  eq('every stop is a real place on the map',
    S.STOPS.filter((s) => !(Math.abs(s.lat) < 85 && Math.abs(s.lon) <= 180 && s.name && s.region)), []);
  eq('he visits these places in Arizona',
    S.STOPS.filter((s) => s.region === 'Arizona').map((s) => s.name), ['Tucson', 'Flagstaff', 'Phoenix']);
}

// --- when he is where ------------------------------------------------
{
  const { S } = load();
  // Phoenix, 112.07 W: 24 x 292.07 / 360 = 19.4713 h after noon UTC.
  const phoenix = S.STOPS.find((s) => s.name === 'Phoenix');
  near('he is over Phoenix at 12:28 AM on December 25, Arizona time',
    S.timeAt(phoenix, 2026), at('2026-12-25T07:28:17Z'), 30_000);
  const there = S.where(at('2026-12-25T07:28:17Z'));
  near('and the marker is on Phoenix then (latitude)', there.lat, 33.54, 0.1);
  near('and the marker is on Phoenix then (longitude)', there.lon, -112.07, 0.1);
  // Greenwich: 180 / 360 x 24 h = 12 h, so midnight UTC.
  near('at midnight UTC he is on the Greenwich meridian',
    S.where(at('2026-12-25T00:00:00Z')).lon, 0, 0.1);
  eq('he works in any year', S.where(at('2031-12-25T00:00:00Z')).phase, 'flying');
}

// --- the season ------------------------------------------------------
{
  const { S } = load();
  const phase = (when) => S.where(at(when)).phase;
  eq('in July there is no Santa', phase('2026-07-04T12:00:00Z'), 'away');
  eq('on November 30 there is no Santa', phase('2026-11-30T23:59:59Z'), 'away');
  eq('from December 1 he gets ready', phase('2026-12-01T00:00:00Z'), 'waiting');
  eq('one second before takeoff he still waits', phase('2026-12-24T09:59:59Z'), 'waiting');
  eq('he takes off at 3 AM Arizona time', phase('2026-12-24T10:00:00Z'), 'flying');
  eq('one second before landing he flies', phase('2026-12-25T11:59:59Z'), 'flying');
  eq('then he is home', phase('2026-12-25T12:00:00Z'), 'home');
  eq('a day later he is gone', phase('2026-12-26T12:00:00Z'), 'away');
  eq('on New Year he is gone', phase('2027-01-01T00:00:00Z'), 'away');
}

// --- he never jumps --------------------------------------------------
{
  const { S } = load();
  let worst = 0;
  let before = S.where(at('2026-12-24T12:10:00Z'));
  for (let t = at('2026-12-24T12:11:00Z'); t < at('2026-12-25T11:59:00Z'); t += 60_000) {
    const now = S.where(t);
    worst = Math.max(worst, Math.abs(now.lon - before.lon));
    before = now;
  }
  // 360 degrees in 24 h is 0.25 degrees in one minute.
  near('he moves a quarter of a degree each minute, always', worst, 0.25, 0.05);
}

// --- the countdown to Arizona ----------------------------------------
{
  const { S } = load();
  // Tucson, 110.89 W, is the first stop: 24 x 290.89 / 360 = 19.3927 h.
  const eta = (when) => S.arizona(at(when));
  near('the countdown is to Tucson, the first Arizona stop',
    eta('2026-12-24T07:23:34Z').inMs, 24 * 3_600_000, 30_000);
  eq('before he comes it says coming', eta('2026-12-24T20:00:00Z').state, 'coming');
  eq('over Flagstaff it says here', eta('2026-12-25T07:26:00Z').state, 'here');
  eq('after Phoenix it says been', eta('2026-12-25T07:40:00Z').state, 'been');
  eq('hours and minutes', S.duration(14 * 3_600_000 + 25 * 60_000), '14 h 25 min');
  eq('days when it is days away', S.duration(50 * 3_600_000), '2 days 2 h');
  eq('one day is singular', S.duration(25 * 3_600_000), '1 day 1 h');
  eq('minutes only', S.duration(5 * 60_000 + 1000), '5 min');
  eq('the last minute', S.duration(59_000), 'less than a minute');
}

// --- off until a reader asks -----------------------------------------
{
  const env = load();
  env.S.create(env.map, { enabled: true, button: env.button, now: () => at('2026-12-25T00:00:00Z') });
  eq('off: nothing is on the map', env.layers.size, 0);
  eq('off: no timer runs', env.timers.size, 0);
  eq('off: the map does not move', env.map.views, []);
  eq('off: the button can be seen', env.button.hidden, false);
  eq('off: and says so', env.button.attrs['aria-pressed'], 'false');
}

// --- the site owner's switch -----------------------------------------
{
  const env = load({ setting: 'on' });
  env.S.create(env.map, { enabled: false, button: env.button, now: () => at('2026-12-25T00:00:00Z') });
  eq('switched off for the site: nothing is on the map, even if a reader chose it', env.layers.size, 0);
  eq('switched off for the site: no button', env.button.hidden, true);
  eq('switched off for the site: no timer', env.timers.size, 0);
}

// --- out of season ---------------------------------------------------
{
  const env = load({ setting: 'on' });
  env.S.create(env.map, { enabled: true, button: env.button, now: () => at('2026-07-04T00:00:00Z') });
  eq('in July the button is hidden', env.button.hidden, true);
  eq('in July nothing is on the map', env.layers.size, 0);
}

// --- following -------------------------------------------------------
{
  const env = load();
  let clock = at('2026-12-25T00:00:00Z');
  let took = 0;
  const santa = env.S.create(env.map, {
    enabled: true, button: env.button, now: () => clock, onFollow: () => { took += 1; },
  });
  env.button.on.click();
  eq('one press turns the setting on', env.settings.get('santa'), 'on');
  eq('the button shows it', env.button.attrs['aria-pressed'], 'true');
  eq('Santa, his trail and the panel are on the map',
    [...env.layers].map((one) => one.kind).sort(), ['marker', 'panel', 'trail']);
  near('the map goes to him', env.map.center.lng, 0, 0.5);
  eq('the app is told, so its own first fit stays out of the way', took, 1);
  eq('he cannot take a tap meant for a node', env.of('marker').options.interactive, false);
  const icon = env.of('marker').options.icon;
  eq('he is in his sleigh', icon.html.includes('static/vendor/santa/sleigh-w.svg'), true);
  eq('and he is small: no more than 32 px', Math.max(...icon.iconSize) <= 32, true);
  clock += 3_600_000;
  env.tick();
  near('an hour later the map is 15 degrees further west', env.map.center.lng, -15, 0.5);
  env.map.zoom = 6;
  env.tick();
  eq('a zoom the reader chose is kept', env.map.zoom, 6);

  // Dragging the map means the reader wants to look at something else.
  env.map.handlers.dragstart();
  env.map.center = { lat: 34, lng: -111.5 };
  clock += 3_600_000;
  env.tick();
  eq('after a drag the map stays where the reader put it', env.map.center.lng, -111.5);
  near('but Santa still moves', env.of('marker').at[1], -30, 0.5);
  eq('and he is not followed', santa.isFollowing(), false);
  santa.follow();
  near('Follow Santa goes back to him', env.map.center.lng, -30, 0.5);

  env.button.on.click();
  eq('a second press turns it off', env.settings.get('santa'), 'off');
  eq('and everything goes', env.layers.size, 0);
  eq('and the timer stops', env.timers.size, 0);
  eq('and the map is back where it was', [env.map.center.lat, env.map.center.lng, env.map.zoom], [34, -111.5, 7]);
}

// --- the panel does not cover him -------------------------------------
{
  const placed = (width) => {
    const env = load({ setting: 'on' });
    env.map.width = width;
    env.S.create(env.map, { enabled: true, button: env.button, now: () => at('2026-12-25T00:00:00Z') });
    return env.of('panel').position;
  };
  eq('on a phone the panel is at the bottom, below the middle', placed(328), 'bottomleft');
  eq('on a wide map it is at the top', placed(976), 'topleft');
}

// --- a hidden page or tab costs nothing ------------------------------
{
  const env = load({ setting: 'on' });
  let clock = at('2026-12-25T00:00:00Z');
  env.S.create(env.map, { enabled: true, button: env.button, now: () => clock });
  const moves = env.map.views.length;
  env.document.hidden = true;
  clock += 3_600_000;
  env.tick();
  eq('a hidden tab does not move the map', env.map.views.length, moves);
  env.document.hidden = false;
  env.map.width = 0;
  env.tick();
  eq('nor does a map page that is not open', env.map.views.length, moves);
}

// --- before takeoff --------------------------------------------------
{
  const env = load({ setting: 'on' });
  let clock = at('2026-12-24T09:00:00Z');
  env.S.create(env.map, { enabled: true, button: env.button, now: () => clock });
  eq('before takeoff the map stays on the mesh', env.map.views, []);
  eq('and there is no marker to look for', env.of('marker'), undefined);
  const said = text(env.of('panel').box);
  eq('the panel counts down to takeoff', said.includes('Takes off in 1 h 0 min'), true);
  eq('and to Arizona', said.includes('Arizona in 22 h 23 min'), true);
  eq('and says it is for fun', said.includes('Just for fun'), true);
  clock = at('2026-12-24T14:00:00Z');
  env.tick();
  eq('at takeoff the map starts to follow him', env.map.views.length, 1);
  clock = at('2026-12-25T12:00:30Z');
  env.tick();
  eq('when he lands the marker goes', env.of('marker'), undefined);
  eq('and the map goes back to the mesh', env.map.center.lng, -111.5);
  clock = at('2026-12-26T12:00:30Z');
  env.tick();
  eq('a day later the panel and the timer go too', [env.layers.size, env.timers.size], [0, 0]);
  eq('and the button', env.button.hidden, true);
}

if (failed) { console.log(`\n${failed} case(s) failed`); process.exit(1); }
console.log('\nall cases passed');
