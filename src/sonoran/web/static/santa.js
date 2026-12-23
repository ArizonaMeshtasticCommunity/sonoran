/*
 * The Santa tracker: Santa on the live map at Christmas. Just for fun.
 *
 * Nothing here is mesh data. Santa is not a node, he is in no count, and
 * this file reads and writes nothing on the server.
 *
 * HOW IT KNOWS WHERE HE IS. It asks nobody. It has the stops and times of
 * Google Santa Tracker in a file of its own, and the rest comes from the
 * clock. The Content-Security-Policy lets this page call only its own
 * server, and a call to Google would give Google the reader's address.
 *
 * TWO SWITCHES. `SANTA_TRACKER_ENABLED` is the site owner's: with it off,
 * nothing here shows. The `santa` setting is the reader's, and it is off
 * until they turn it on, on the map or on the Settings page.
 */
window.SonoranSanta = (function build() {
  const MINUTE = 60_000;
  const DAY = 24 * 60 * MINUTE;

  /*
   * The places he visits: Google Santa Tracker's stops and times, so that
   * he is in the same place on both maps (`vendor/santa/PROVENANCE.md`).
   *
   * The longitudes are made continuous. Google gives 178 for one stop and
   * -173 for the next, which is a short hop over the date line, and a line
   * between those two numbers would go the long way round the world.
   */
  const STOPS = [];
  for (const [name, region, lat, longitude, minute] of window.SonoranSantaRoute) {
    let lon = longitude;
    const from = STOPS.length ? STOPS[STOPS.length - 1].lon : lon;
    while (lon - from > 180) lon -= 360;
    while (lon - from < -180) lon += 360;
    STOPS.push({ name, region, lat, lon, minute });
  }

  const ARIZONA = STOPS.filter((stop) => stop.region === 'Arizona');

  /* Zoom 4 shows a country and its neighbours, so he has a place to be. */
  const FOLLOW_ZOOM = 4;
  /* One Leaflet tile is 256 px wide, and the world is one tile at zoom 0. */
  const TILE_PX = 256;
  /* A map box less wide than this is a phone's: 40rem, as in installMapKey. */
  const NARROW_PX = 640;
  /*
   * Santa in his sleigh, by Google, CC BY 4.0: `vendor/santa/PROVENANCE.md`.
   * It faces west, and app.css turns it round when he flies east. The
   * size keeps the shape of the drawing, 126 by 103.
   */
  const SLEIGH = 'static/vendor/santa/sleigh-w.svg';
  const SLEIGH_PX = [32, 26];
  /* How many stops of the way behind him are drawn. */
  const TRAIL_STOPS = 6;

  /* He stays one minute at each stop, as in Google's route. */
  const STAY = MINUTE;

  /*
   * The moments of one flight. Takeoff is 10:00 UTC on December 24, and
   * the last stop is his home, 25 hours later. Google moves each of its
   * visitors by up to a minute, so no two maps agree to the second.
   */
  const takeoff = (year) => Date.UTC(year, 11, 24, 10);
  const timeAt = (stop, year) => takeoff(year) + stop.minute * MINUTE;
  const landing = (year) => timeAt(STOPS[STOPS.length - 1], year);

  /**
   * The place a share of the way from one stop to the next, on the
   * shortest path over the globe. Google places him the same way.
   */
  function between(a, b, share) {
    const rad = Math.PI / 180;
    const [aLat, aLon, bLat, bLon] = [a.lat, a.lon, b.lat, b.lon].map((degrees) => degrees * rad);
    const cos = Math.sin(aLat) * Math.sin(bLat)
      + Math.cos(aLat) * Math.cos(bLat) * Math.cos(aLon - bLon);
    const angle = Math.acos(Math.min(1, cos));
    if (angle < 1e-6) return { lat: a.lat, lon: a.lon };
    const from = Math.sin((1 - share) * angle) / Math.sin(angle);
    const to = Math.sin(share * angle) / Math.sin(angle);
    const x = from * Math.cos(aLat) * Math.cos(aLon) + to * Math.cos(bLat) * Math.cos(bLon);
    const y = from * Math.cos(aLat) * Math.sin(aLon) + to * Math.cos(bLat) * Math.sin(bLon);
    const z = from * Math.sin(aLat) + to * Math.sin(bLat);
    const lon = Math.atan2(y, x) / rad;
    // Back to the same turn of the world as the stop he left.
    return { lat: Math.atan2(z, Math.hypot(x, y)) / rad, lon: lon + 360 * Math.round((a.lon - lon) / 360) };
  }

  /**
   * What Santa does at one moment.
   *
   * `phase` is `away` (not in season), `waiting` (December, before
   * takeoff), `flying`, or `home` (the day after he lands). Only `flying`
   * has a position.
   */
  function where(now) {
    const year = new Date(now).getUTCFullYear();
    if (now < Date.UTC(year, 11, 1) || now >= landing(year) + DAY) return { phase: 'away' };
    if (now < takeoff(year)) return { phase: 'waiting' };
    if (now >= landing(year)) return { phase: 'home' };
    const index = STOPS.findIndex((stop) => timeAt(stop, year) > now);
    const last = STOPS[index - 1];
    const next = STOPS[index];
    // He leaves home at once. At every other stop he stays for a minute.
    const leaves = timeAt(last, year) + (index === 1 ? 0 : STAY);
    const stopped = now < leaves;
    const share = stopped ? 0 : (now - leaves) / (timeAt(next, year) - leaves);
    return {
      phase: 'flying',
      ...between(last, next, share),
      last,
      next,
      stopped,
      east: next.lon > last.lon,
      trail: STOPS.slice(Math.max(0, index - TRAIL_STOPS), index).map((stop) => [stop.lat, stop.lon]),
    };
  }

  /** How long until he is over Arizona, or that he is there, or has been. */
  function arizona(now) {
    const year = new Date(now).getUTCFullYear();
    const first = timeAt(ARIZONA[0], year);
    const last = timeAt(ARIZONA[ARIZONA.length - 1], year) + STAY;
    if (now < first) return { state: 'coming', at: first, inMs: first - now };
    return { state: now <= last ? 'here' : 'been', at: first, inMs: 0 };
  }

  /** A length of time in words. */
  function duration(ms) {
    const minutes = Math.floor(ms / MINUTE);
    if (minutes < 1) return 'less than a minute';
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);
    if (days) return `${days} ${days === 1 ? 'day' : 'days'} ${hours % 24} h`;
    return hours ? `${hours} h ${minutes % 60} min` : `${minutes} min`;
  }

  /**
   * A time on the clock in Arizona, whatever the reader's own zone is.
   * The date is there only when it is a day or more away: on a phone each
   * line of the panel brings it nearer to Santa.
   */
  const clock = (when, now) => new Date(when).toLocaleString('en-US', {
    timeZone: 'America/Phoenix', hour: 'numeric', minute: '2-digit',
    ...(when - now >= DAY ? { month: 'short', day: 'numeric' } : {}),
  });

  const placeName = (stop) => `${stop.name}, ${stop.region}`;

  /** The lines on the panel at one moment. */
  function words(now, spot) {
    const eta = arizona(now);
    const coming = `Arizona in ${duration(eta.inMs)} (${clock(eta.at, now)})`;
    if (spot.phase === 'waiting') {
      const start = takeoff(new Date(now).getUTCFullYear());
      return [`Takes off in ${duration(start - now)} (${clock(start, now)} in Arizona)`, coming];
    }
    if (spot.phase === 'home') return ['Santa is home at the North Pole. Merry Christmas!', ''];
    const last = `${spot.stopped ? 'Now in' : 'Last stop:'} ${placeName(spot.last)}.`;
    const next = `Next: ${placeName(spot.next)}.`;
    const line = { coming, here: 'Santa is over Arizona now!', been: 'He has been to Arizona.' }[eta.state];
    return [`${last} ${next}`, line];
  }

  function node(tag, className, text) {
    const made = document.createElement(tag);
    made.className = className;
    if (text) made.textContent = text;
    return made;
  }

  /** Change the text only when it is different, so an open page rests. */
  function say(element, text) {
    if (element.textContent !== text) element.textContent = text;
  }

  /**
   * Put the tracker on a map.
   *
   * `enabled` is the site owner's switch, `button` the control in the
   * map's row, `reduced` tells if the reader wants less motion, and
   * `onFollow` tells the app that Santa now chooses the view. `now` is
   * the clock, so a test can choose the time.
   */
  function create(map, {
    enabled = false, button = null, reduced = () => false, onFollow = () => {}, now = Date.now,
  } = {}) {
    const settings = window.SonoranSettings;
    let timer = null;
    let panel = null;
    let marker = null;
    let trail = null;
    let facesEast = false;
    let following = true;
    /* The view before he took the map, to give back afterwards. */
    let before = null;

    const wanted = () => settings.get('santa') === 'on';
    const isFollowing = () => Boolean(marker) && following;

    /** The map draws nothing while its page or its tab is out of view. */
    const inView = () => !document.hidden && map.getContainer().clientWidth > 0;

    function centre(spot) {
      if (!following || !inView()) return;
      const first = !before;
      if (first) {
        before = { center: map.getCenter(), zoom: map.getZoom() };
        onFollow();
      }
      const zoom = first ? FOLLOW_ZOOM : map.getZoom();
      const at = map.getCenter();
      const perDegree = (TILE_PX * 2 ** zoom) / 360;
      const moved = Math.max(Math.abs(at.lat - spot.lat), Math.abs(at.lng - spot.lon)) * perDegree;
      // Less than one pixel is no move, only work for every listener.
      if (!first && moved < 1) return;
      map.setView([spot.lat, spot.lon], zoom, { animate: !reduced() });
    }

    function giveBack() {
      if (before && following) map.setView(before.center, before.zoom, { animate: !reduced() });
      before = null;
    }

    function follow() {
      following = true;
      const spot = where(now());
      if (spot.phase === 'flying') {
        if (before) map.setView([spot.lat, spot.lon], FOLLOW_ZOOM, { animate: !reduced() });
        else centre(spot);
      }
      draw();
    }

    function unfollow() {
      following = false;
      draw();
    }

    function buildPanel() {
      const box = node('section', 'santa-panel leaflet-control');
      box.setAttribute('aria-label', 'Santa tracker');
      const title = node('p', 'santa-title', '\u{1F385} Santa tracker');
      const place = node('p', 'santa-place');
      const eta = node('p', 'santa-eta');
      const action = node('button', 'santa-action');
      action.type = 'button';
      action.addEventListener('click', () => {
        if (!isFollowing()) { follow(); return; }
        giveBack();
        unfollow();
      });
      const note = node('p', 'santa-note', 'Just for fun, not a node. Route and drawing (CC BY 4.0): Google.');
      box.append(title, place, eta, action, note);
      window.L.DomEvent.disableClickPropagation(box);
      window.L.DomEvent.disableScrollPropagation(box);
      /*
       * Santa is in the middle of the map while it follows him. On a
       * phone a panel at the top reaches the middle and covers him, so
       * it goes to the bottom, where it ends below him.
       */
      const position = map.getContainer().clientWidth < NARROW_PX ? 'bottomleft' : 'topleft';
      const Panel = window.L.Control.extend({ options: { position }, onAdd: () => box });
      return { control: new Panel().addTo(map), place, eta, action };
    }

    const sleigh = (east) => window.L.divIcon({
      className: `santa-marker${east ? ' santa-east' : ''}`,
      html: `<img src="${SLEIGH}" alt="Santa">`,
      iconSize: SLEIGH_PX,
    });

    function removeSanta() {
      if (marker) marker.remove();
      if (trail) trail.remove();
      marker = null;
      trail = null;
    }

    function drawSanta(spot) {
      const at = [spot.lat, spot.lon];
      const line = [...spot.trail, at];
      if (marker) {
        marker.setLatLng(at);
        trail.setLatLngs(line);
        if (facesEast !== spot.east) marker.setIcon(sleigh(spot.east));
        facesEast = spot.east;
        return;
      }
      trail = window.L.polyline(line, {
        className: 'santa-trail', color: '#d33', weight: 2, opacity: 0.7, dashArray: '4 6', interactive: false,
      }).addTo(map);
      // Not interactive: he flies over real nodes, and a tap is for them.
      marker = window.L.marker(at, {
        icon: sleigh(spot.east),
        interactive: false, keyboard: false, zIndexOffset: 1000,
      }).addTo(map);
      facesEast = spot.east;
    }

    function draw() {
      const spot = where(now());
      if (spot.phase === 'away' || !wanted()) { stop(); return; }
      if (!panel) panel = buildPanel();
      if (spot.phase === 'flying') {
        drawSanta(spot);
        centre(spot);
      } else if (marker) {
        giveBack();
        removeSanta();
      }
      const [place, eta] = words(now(), spot);
      say(panel.place, place);
      say(panel.eta, eta);
      panel.action.hidden = spot.phase !== 'flying';
      say(panel.action, isFollowing() ? 'Back to the mesh' : 'Follow Santa');
    }

    function stop() {
      if (timer !== null) clearInterval(timer);
      timer = null;
      if (marker) giveBack();
      removeSanta();
      if (panel) panel.control.remove();
      panel = null;
      before = null;
      if (button) button.hidden = where(now()).phase === 'away';
    }

    function sync() {
      const season = where(now()).phase !== 'away';
      const on = wanted();
      if (button) {
        button.hidden = !season;
        button.setAttribute('aria-pressed', String(on));
      }
      if (!on || !season) { stop(); return; }
      if (timer !== null) return;
      following = true;
      timer = setInterval(() => { if (inView()) draw(); }, 1000);
      draw();
    }

    if (!enabled || !settings) {
      if (button) button.hidden = true;
      return { follow() {}, unfollow() {}, isFollowing: () => false };
    }
    if (button) {
      button.addEventListener('click', () => settings.set('santa', wanted() ? 'off' : 'on'));
    }
    settings.onChange((name) => { if (name === 'santa') sync(); });
    // A drag means the reader wants to look at something else.
    map.on('dragstart', () => { if (isFollowing()) unfollow(); });
    sync();
    return { follow, unfollow, isFollowing };
  }

  return { STOPS, where, arizona, duration, create };
})();
