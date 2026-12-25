/**
 * SERENA helm: reads the live feed, moves the boat on the chart, draws the
 * instruments and sends commands.
 */
import gsap from 'gsap';
import { chartStyle } from './chart.js';

const $ = (id) => document.getElementById(id);
const root = document.documentElement;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const small = matchMedia('(max-width: 860px)');
const POINTS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
const point = (deg) => POINTS[Math.round(deg / 22.5) % 16];
const three = (deg) => String(((Math.round(deg) % 360) + 360) % 360).padStart(3, '0');
/** `from` moved to `to` the short way round, so nothing spins through 360°. */
const nearest = (from, to) => from + ((((to - from) % 360) + 540) % 360) - 180;
const CREDIT = '<a href="https://openfreemap.org">OpenFreeMap</a> &copy; <a href="https://www.openmaptiles.org/">OpenMapTiles</a> <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

class Helm {
  constructor() {
    this.data = null;
    this.boat = null; // what is drawn; eases towards the last reading
    this.following = true;
    this.trail = [];
    this.engineLog = [];
    this.windTurn = 0;
    this.dragging = false;

    this.buildMap();
    this.bindControls();
    this.startClock();
    this.connect();
    document.fonts.ready.then(() => this.moveThumb(true));
  }

  /** A twin-engine motor boat seen from above, bow up. */
  boatSvg() {
    return `<svg viewBox="-50 -50 100 100" aria-hidden="true">
      <defs>
        <linearGradient id="aheadFade" gradientUnits="userSpaceOnUse" x1="0" y1="-46" x2="0" y2="-130"><stop stop-color="currentColor" stop-opacity=".6"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient>
        <linearGradient id="hullShade"><stop stop-color="#fff"/><stop offset=".55" stop-color="#f3f7f9"/><stop offset="1" stop-color="#c3d2dc"/></linearGradient>
        <linearGradient id="foamFade" gradientUnits="userSpaceOnUse" x1="0" y1="34" x2="0" y2="82"><stop stop-color="#fff" stop-opacity=".55"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
      </defs>
      <g data-boat>
        <path class="ahead" d="M0-46L.01-130"/>
        <path class="foam" d="M-10 32L-19 92Q-9 72 0 92Q9 72 19 92L10 32Z"/>
        <path class="shadow" d="M2.5-37C10-28 16-14 16 1L15 33Q15 37 11 37H-6Q-10 37-10 33L-11 1C-11-14-5-28 2.5-37Z"/>
        <rect class="motor" x="-7" y="32" width="5" height="9" rx="1.8"/><rect class="motor" x="2" y="32" width="5" height="9" rx="1.8"/>
        <path class="hull" d="M0-41C7-32 13.5-17 13.5-1L12.5 30Q12.3 34 8.5 34H-8.5Q-12.3 34-12.5 30L-13.5-1C-13.5-17-7-32 0-41Z"/>
        <path class="deck" d="M0-34C5-27 10.4-14 10.4-1L9.7 30.5H-9.7L-10.4-1C-10.4-14-5-27 0-34Z"/>
        <path class="rail" d="M-8.3-13C-6.5-21-3-27.5 0-31.5C3-27.5 6.5-21 8.3-13"/>
        <rect class="roof" x="-2.6" y="-21" width="5.2" height="5.2" rx="1.4"/>
        <path class="glazing" d="M-9.3-1Q-7.5-10 0-10.8Q7.5-10 9.3-1L8.6 11H-8.6Z"/>
        <path class="roof" d="M-7-.5Q0-5.8 7-.5L6.7 12.5H-6.7Z"/>
        <path class="well" d="M-8.2 14.5H8.2L7.9 28.5H-7.9Z"/>
        <rect class="seat" x="-6.3" y="15.8" width="5.3" height="4.6" rx="1.3"/><rect class="seat" x="1" y="15.8" width="5.3" height="4.6" rx="1.3"/>
        <rect class="seat" x="-6.3" y="24" width="12.6" height="3.6" rx="1.3"/>
      </g></svg>`;
  }

  buildMap() {
    const start = [40.668, -74.042];
    this.map = L.map('map', { zoomControl: false, scrollWheelZoom: 'center', zoomSnap: 0.5, minZoom: 11 }).setView(start, 14.5);
    L.control.zoom({ position: 'bottomright' }).addTo(this.map);
    this.map.attributionControl.setPrefix(false);
this.chart = L.maplibreGL({ style: chartStyle(root.dataset.theme), attributionControl: false, pixelRatio: Math.min(devicePixelRatio, 2) }).addTo(this.map);
    this.map.attributionControl.addAttribution(CREDIT);
    // the wake fades with age
    this.wake = [[600, 0.18, 1.5], [90, 0.4, 2], [25, 0.9, 2.5]].map(([length, opacity, weight]) => ({
      length, line: L.polyline([], { className: 'wake', opacity, weight, interactive: false }).addTo(this.map),
    }));
    this.marker = L.marker(start, { interactive: false, keyboard: false, icon: L.divIcon({ className: 'boat', iconSize: [88, 88], html: this.boatSvg() }) }).addTo(this.map);
    this.foamEl = this.marker.getElement().querySelector('.foam');
    this.boatEl = this.marker.getElement().querySelector('[data-boat]');

    this.map.on('dragstart', () => this.follow(false));
    this.map.on('zoomend', () => this.following && this.centre());
    new ResizeObserver(() => { this.placeCredit(); this.map.invalidateSize({ pan: false }); if (this.following) this.centre(); }).observe($('map'));
  }

  /** Where the boat should sit: the middle of the chart the panels leave free. */
  focus() {
    const { x, y } = this.map.getSize();
    const dock = document.querySelector('.dock');
    const bottom = small.matches ? $('card').offsetTop : dock.offsetTop;
    return L.point(x / 2, ((small.matches ? 110 : 60) + Math.min(bottom, y)) / 2);
  }

  /** On phones the map credit sits just above the card, whatever its height. */
  placeCredit() {
    $('app').style.setProperty('--card-top', `${$('card').offsetTop - 4}px`);
  }

  centre(animate = false) {
    if (!this.boat) return;
    const by = this.map.latLngToContainerPoint([this.boat.lat, this.boat.lng]).subtract(this.focus()).round();
    if (by.x || by.y) this.map.panBy(by, { animate, duration: 0.6 });
  }

  follow(on) {
    this.following = on;
    $('recentreBtn').hidden = on;
    if (on) this.centre(!reducedMotion);
  }

  drawBoat() {
    const { lat, lng, heading } = this.boat;
    this.marker.setLatLng([lat, lng]);
    this.boatEl.setAttribute('transform', `rotate(${heading})`);
    $('heading').textContent = three(heading);
    $('headingPoint').textContent = point(((heading % 360) + 360) % 360);
    for (const { length, line } of this.wake) line.setLatLngs([...this.trail.slice(-length), [lat, lng]]);
    if (this.following && !this.map._animatingZoom) this.centre();
  }

  connect() {
    this.socket = io();
    this.socket.on('boatData', (d) => this.update(d));
    this.socket.on('connect', () => this.setLink('on', 'Connected'));
    this.socket.on('disconnect', () => this.setLink('off', 'No signal'));
    this.socket.on('connect_error', () => this.setLink('off', 'No signal'));
  }

  setLink(state, text) {
    $('link').dataset.state = state;
    $('connectionStatus').textContent = text;
  }

  startClock() {
    const tick = () => { $('currentTime').textContent = new Date().toLocaleTimeString('en-US', { hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }); };
    tick();
    setInterval(tick, 1000);
  }

  bindControls() {
    const tabs = [...document.querySelectorAll('[role=tab]')];
    tabs.forEach((tab, i) => {
      tab.addEventListener('click', () => this.show(tab.dataset.page));
      tab.addEventListener('keydown', (e) => {
        const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
        if (!step) return;
        const next = tabs[(i + step + tabs.length) % tabs.length];
        next.focus();
        this.show(next.dataset.page);
      });
    });
    addEventListener('resize', () => this.moveThumb(true));

    const paint = () => $('themeBtn').setAttribute('aria-label', `Switch to ${root.dataset.theme === 'dark' ? 'light' : 'dark'} theme`);
    $('themeBtn').addEventListener('click', () => {
      root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
      localStorage.setItem('serena-theme', root.dataset.theme);
      this.chart.getMaplibreMap().setStyle(chartStyle(root.dataset.theme));
      paint();
    });
    paint();

    $('recentreBtn').addEventListener('click', () => this.follow(true));
    $('engineBtn').addEventListener('click', () => this.socket.emit('setEngine', !this.data?.status.engineRunning));
    $('autopilotBtn').addEventListener('click', () => this.socket.emit('setAutopilot', !this.data?.status.autopilot));
    $('emergencyBtn').addEventListener('click', () => {
      this.socket.emit('setSpeed', 0);
      this.socket.emit('setEngine', false);
      this.notify('Emergency stop: engine off');
    });

    const throttle = $('throttle');
    throttle.addEventListener('input', () => { this.dragging = true; this.paintThrottle(Number(throttle.value)); this.socket.emit('setSpeed', Number(throttle.value)); });
    throttle.addEventListener('change', () => { this.dragging = false; });

    document.querySelectorAll('[data-turn]').forEach((b) => b.addEventListener('click', () => {
      if (this.data) this.socket.emit('setHeading', this.data.navigation.heading + Number(b.dataset.turn));
    }));
  }

  moveThumb(now = false) {
    const tab = document.querySelector('[role=tab][aria-selected=true]');
    gsap.to('.views-thumb', { x: tab.offsetLeft, width: tab.offsetWidth, duration: now || reducedMotion ? 0 : 0.45, ease: 'expo.out', overwrite: true });
  }

  show(page) {
    if ($('app').dataset.page === page) return;
    $('app').dataset.page = page;
    document.querySelectorAll('[role=tab]').forEach((t) => {
      const on = t.dataset.page === page;
      t.setAttribute('aria-selected', on);
      t.tabIndex = on ? 0 : -1;
    });
    ['navigation', 'engine', 'temperature', 'battery'].forEach((p) => { $(`${p}Panel`).hidden = p !== page; });
    this.moveThumb();
    this.placeCredit();
    if (!reducedMotion) gsap.fromTo($(`${page}Panel`), { y: 6, opacity: 0 }, { y: 0, opacity: 1, duration: 0.35, ease: 'power3.out', clearProps: 'all' });
  }

  paintThrottle(v) {
    $('throttle').style.setProperty('--at', `${(v / 35) * 100}%`);
    $('throttleOut').textContent = `${v} kt`;
  }

  update(d) {
    this.data = d;
    const { gps, navigation: nav, engine, electrical: el, environment: env, fuel, status } = d;
    const set = (id, v) => { const e = $(id); if (e.textContent !== v) e.textContent = v; };

    // chart
    this.foamEl.style.opacity = Math.min(1, nav.speed / 20);
    const { latitude: lat, longitude: lng } = gps;
    if (!this.boat) this.boat = { lat, lng, heading: nav.heading };
    else this.trail.push([this.boat.lat, this.boat.lng]);
    if (this.trail.length > 600) this.trail.shift();
    gsap.to(this.boat, {
      lat, lng, heading: nearest(this.boat.heading, nav.heading),
      duration: reducedMotion ? 0 : 1, ease: 'none', overwrite: true, onUpdate: () => this.drawBoat(),
    });
    set('latitude', `${Math.abs(lat).toFixed(4)}° ${lat < 0 ? 'S' : 'N'}`);
    set('longitude', `${Math.abs(lng).toFixed(4)}° ${lng < 0 ? 'W' : 'E'}`);
    set('speedDisplay', nav.speed.toFixed(1));
    set('depth', nav.depth.toFixed(1));
    set('course', three(nav.course));
    set('distance', nav.distance.toFixed(2));

    // engine and fuel
    set('engineRPM', String(Math.round(engine.rpm)));
    set('engineHours', String(Math.round(engine.hours)));
    set('oilPressure', String(Math.round(engine.oilPressure)));
    set('fuelFlow', engine.fuelFlow.toFixed(1));
    set('fuelLevel', String(Math.round(fuel.level)));
    set('anchorStatus', status.anchor ? 'Down' : 'Up');

    // temperature
    set('engineTemp', String(Math.round(engine.temperature)));
    set('airTemp', String(Math.round(env.airTemperature)));
    set('waterTemp', String(Math.round(env.waterTemperature)));
    set('humidity', String(Math.round(env.humidity)));
    this.engineLog.push(engine.temperature);
    if (this.engineLog.length > 120) this.engineLog.shift();
    const n = this.engineLog.length;
    const lo = Math.min(...this.engineLog) - 4, hi = Math.max(...this.engineLog) + 4;
    $('engineChart').firstElementChild.setAttribute('points', this.engineLog.map((v, i) => `${(200 - (n - 1 - i) * (200 / 119)).toFixed(1)},${(44 - ((v - lo) / (hi - lo)) * 44).toFixed(1)}`).join(' '));

    // wind
    set('windSpeed', String(Math.round(env.windSpeed)));
    set('windDirection', point(env.windDirection));
    set('pressure', String(Math.round(env.barometricPressure)));
    this.windTurn = nearest(this.windTurn, env.windDirection);
    gsap.to('#windArrow', { rotation: this.windTurn, duration: reducedMotion ? 0 : 0.9, ease: 'power2.out' });

    // battery
    const level = el.batteryLevel;
    set('batteryPercentage', String(Math.round(level)));
    set('batteryVoltage', el.batteryVoltage.toFixed(1));
    set('batteryCurrent', Math.abs(el.current).toFixed(1));
    set('alternator', el.alternatorVoltage.toFixed(1));
    set('chargeState', el.current < 0 ? (level >= 99.5 ? 'full' : 'charging') : 'in use');
    $('tank').dataset.level = level > 20 ? 'good' : 'low';
    $('tank').style.setProperty('--level', `${level}%`);

    // controls mirror the boat, not the last click
    const on = status.engineRunning;
    set('engineBtn', on ? 'Stop engine' : 'Start engine');
    $('engineBtn').setAttribute('aria-pressed', on);
    $('throttle').disabled = !on;
    $('autopilotBtn').disabled = !on;
    $('autopilotBtn').setAttribute('aria-pressed', status.autopilot);
    if (!this.dragging) { $('throttle').value = Math.round(nav.speed); this.paintThrottle(Math.round(nav.speed)); }
  }

  notify(message) {
    const t = $('toast');
    t.textContent = message;
    t.classList.add('is-open');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => t.classList.remove('is-open'), 3000);
  }
}

new Helm();
