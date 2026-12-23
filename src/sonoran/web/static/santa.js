/*
 * The Santa tracker: Santa on the live map at Christmas. Just for fun.
 *
 * Nothing here is mesh data. Santa is not a node, he is in no count, and
 * this file reads and writes nothing on the server.
 *
 * HOW IT KNOWS WHERE HE IS. It asks nobody. Santa is where it is midnight
 * by the sun, so his longitude comes from the clock alone, and he visits
 * the places in STOPS on the way. The Content-Security-Policy lets this
 * page call only its own server, and a call to another site would give
 * that site the reader's address.
 *
 * TWO SWITCHES. `SANTA_TRACKER_ENABLED` is the site owner's: with it off,
 * nothing here shows. The `santa` setting is the reader's, and it is off
 * until they turn it on, on the map or on the Settings page.
 */
window.SonoranSanta = (function build() {
  const HOUR = 3_600_000;
  const DAY = 24 * HOUR;

  /*
   * The places he visits, from east to west: name, region, latitude and
   * longitude.
   *
   * Source of the positions: Natural Earth, populated places, 1:50m, in
   * the public domain. nvkelso/natural-earth-vector at commit 117488dc,
   * `geojson/ne_50m_populated_places_simple.geojson`, to 2 decimals.
   */
  const STOPS = [
    ['Funafuti', 'Tuvalu', -8.52, 179.22],
    ['Suva', 'Fiji', -18.13, 178.44],
    ['Auckland', 'New Zealand', -36.85, 174.76],
    ['Tarawa', 'Kiribati', 1.34, 173.02],
    ['Majuro', 'Marshall Islands', 7.10, 171.38],
    ['Noumea', 'New Caledonia', -22.26, 166.44],
    ['Honiara', 'Solomon Islands', -9.44, 159.95],
    ['Sydney', 'Australia', -33.92, 151.18],
    ['Port Moresby', 'Papua New Guinea', -9.46, 147.19],
    ['Melbourne', 'Australia', -37.82, 144.97],
    ['Tokyo', 'Japan', 35.69, 139.75],
    ['Seoul', 'South Korea', 37.57, 127.00],
    ['Manila', 'Philippines', 14.61, 120.98],
    ['Beijing', 'China', 39.93, 116.39],
    ['Hong Kong', 'China', 22.31, 114.18],
    ['Jakarta', 'Indonesia', -6.17, 106.83],
    ['Bangkok', 'Thailand', 13.75, 100.51],
    ['Dhaka', 'Bangladesh', 23.73, 90.41],
    ['Delhi', 'India', 28.67, 77.23],
    ['Mumbai', 'India', 19.02, 72.86],
    ['Karachi', 'Pakistan', 24.87, 66.99],
    ['Dubai', 'United Arab Emirates', 25.23, 55.28],
    ['Tehran', 'Iran', 35.67, 51.42],
    ['Nairobi', 'Kenya', -1.28, 36.81],
    ['Cairo', 'Egypt', 30.05, 31.25],
    ['Helsinki', 'Finland', 60.18, 24.93],
    ['Cape Town', 'South Africa', -33.92, 18.43],
    ['Berlin', 'Germany', 52.52, 13.40],
    ['Rome', 'Italy', 41.90, 12.48],
    ['Paris', 'France', 48.87, 2.33],
    ['London', 'United Kingdom', 51.50, -0.12],
    ['Madrid', 'Spain', 40.40, -3.69],
    ['Lisbon', 'Portugal', 38.72, -9.15],
    ['Dakar', 'Senegal', 14.72, -17.48],
    ['Reykjavik', 'Iceland', 64.15, -21.95],
    ['Recife', 'Brazil', -8.07, -34.92],
    ['Rio de Janeiro', 'Brazil', -22.92, -43.23],
    ['Sao Paulo', 'Brazil', -23.56, -46.63],
    ['Nuuk', 'Greenland', 64.20, -51.73],
    ['Buenos Aires', 'Argentina', -34.60, -58.40],
    ['Halifax', 'Canada', 44.65, -63.60],
    ['Caracas', 'Venezuela', 10.50, -66.92],
    ['New York', 'New York', 40.75, -73.98],
    ['Lima', 'Peru', -12.05, -77.05],
    ['Atlanta', 'Georgia', 33.83, -84.40],
    ['Chicago', 'Illinois', 41.83, -87.75],
    ['Dallas', 'Texas', 32.82, -96.84],
    ['Mexico City', 'Mexico', 19.44, -99.13],
    ['Denver', 'Colorado', 39.74, -104.99],
    ['Albuquerque', 'New Mexico', 35.10, -106.64],
    ['Tucson', 'Arizona', 32.21, -110.89],
    ['Flagstaff', 'Arizona', 35.20, -111.65],
    ['Phoenix', 'Arizona', 33.54, -112.07],
    ['Calgary', 'Canada', 51.08, -114.08],
    ['Las Vegas', 'Nevada', 36.21, -115.22],
    ['Los Angeles', 'California', 33.99, -118.18],
    ['San Francisco', 'California', 37.77, -122.42],
    ['Vancouver', 'Canada', 49.28, -123.12],
    ['Anchorage', 'Alaska', 61.22, -149.90],
    ['Honolulu', 'Hawaii', 21.31, -157.86],
    ['Pago Pago', 'American Samoa', -14.28, -170.71],
  ].map(([name, region, lat, lon]) => ({ name, region, lat, lon }));

  const ARIZONA = STOPS.filter((stop) => stop.region === 'Arizona');

  /* The web map stops at 85.05 degrees north, so his home is drawn there. */
  const POLE_LAT = 85;
  /* Zoom 4 shows a country and its neighbours, so he has a place to be. */
  const FOLLOW_ZOOM = 4;
  /* One Leaflet tile is 256 px wide, and the world is one tile at zoom 0. */
  const TILE_PX = 256;
  /* A map box less wide than this is a phone's: 40rem, as in installMapKey. */
  const NARROW_PX = 640;
  /*
   * Santa in his sleigh, by Google, CC BY 4.0: `vendor/santa/PROVENANCE.md`.
   * It faces west, and he only flies west. The size keeps the shape of
   * the drawing, 126 by 103.
   */
  const SLEIGH = 'static/vendor/santa/sleigh-w.svg';
  const SLEIGH_PX = [32, 26];
  /* How many stops of the way behind him are drawn. */
  const TRAIL_STOPS = 6;

  /*
   * The moments of one flight.
   *
   * Takeoff is the time that Google's Santa Tracker gave for 2026 (10:00
   * UTC on December 24). It is midnight at 180 degrees east at 12:00 UTC,
   * and midnight has gone all the way round the world 24 hours later.
   */
  const takeoff = (year) => Date.UTC(year, 11, 24, 10);
  const dateline = (year) => Date.UTC(year, 11, 24, 12);
  const landing = (year) => dateline(year) + DAY;

  /** When he is at a stop: midnight there by the sun, 15 degrees an hour. */
  function timeAt(stop, year) {
    return dateline(year) + ((180 - stop.lon) / 360) * DAY;
  }

  function points(year) {
    return [
      { t: takeoff(year), lat: POLE_LAT, lon: 180, stop: null },
      ...STOPS.map((stop) => ({ t: timeAt(stop, year), lat: stop.lat, lon: stop.lon, stop })),
      { t: landing(year), lat: POLE_LAT, lon: -180, stop: null },
    ];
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
    const way = points(year);
    const next = way.findIndex((point) => point.t > now);
    const from = way[next - 1];
    const to = way[next];
    const share = (now - from.t) / (to.t - from.t);
    return {
      phase: 'flying',
      lat: from.lat + (to.lat - from.lat) * share,
      lon: from.lon + (to.lon - from.lon) * share,
      last: from.stop,
      next: to.stop,
      trail: way.slice(Math.max(0, next - TRAIL_STOPS), next).map((point) => [point.lat, point.lon]),
    };
  }

  /** How long until he is over Arizona, or that he is there, or has been. */
  function arizona(now) {
    const year = new Date(now).getUTCFullYear();
    const first = timeAt(ARIZONA[0], year);
    const last = timeAt(ARIZONA[ARIZONA.length - 1], year);
    if (now < first) return { state: 'coming', at: first, inMs: first - now };
    return { state: now <= last ? 'here' : 'been', at: first, inMs: 0 };
  }

  /** A length of time in words. */
  function duration(ms) {
    const minutes = Math.floor(ms / 60_000);
    if (minutes < 1) return 'less than a minute';
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);
    if (days) return `${days} ${days === 1 ? 'day' : 'days'} ${hours % 24} h`;
    return hours ? `${hours} h ${minutes % 60} min` : `${minutes} min`;
  }

  /** A time on the clock in Arizona, whatever the reader's own zone is. */
  const clock = (when) => new Date(when).toLocaleString('en-US', {
    timeZone: 'America/Phoenix', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  });

  const placeName = (stop) => `${stop.name}, ${stop.region}`;

  /** The lines on the panel at one moment. */
  function words(now, spot) {
    const eta = arizona(now);
    const coming = `Arizona in ${duration(eta.inMs)} (${clock(eta.at)} there)`;
    if (spot.phase === 'waiting') {
      const start = takeoff(new Date(now).getUTCFullYear());
      return [`Takes off in ${duration(start - now)} (${clock(start)}, Arizona time)`, coming];
    }
    if (spot.phase === 'home') return ['Santa is home at the North Pole. Merry Christmas!', ''];
    const last = spot.last ? `Last stop: ${placeName(spot.last)}.` : 'He has left the North Pole.';
    const next = spot.next ? `Next: ${placeName(spot.next)}.` : 'Next: home.';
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
      const note = node('p', 'santa-note', 'Just for fun, not a mesh node. Drawing: Google, CC BY 4.0.');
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
        return;
      }
      trail = window.L.polyline(line, {
        className: 'santa-trail', color: '#d33', weight: 2, opacity: 0.7, dashArray: '4 6', interactive: false,
      }).addTo(map);
      // Not interactive: he flies over real nodes, and a tap is for them.
      marker = window.L.marker(at, {
        icon: window.L.divIcon({
          className: 'santa-marker', html: `<img src="${SLEIGH}" alt="Santa">`, iconSize: SLEIGH_PX,
        }),
        interactive: false, keyboard: false, zIndexOffset: 1000,
      }).addTo(map);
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

  return { STOPS, timeAt, where, arizona, duration, create };
})();
