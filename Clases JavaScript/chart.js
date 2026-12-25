/**
 * SERENA's own chart: free OpenFreeMap vector data drawn with as little ink as
 * possible, so the water, the coast and the boat are what you see.
 */
const PALETTE = {
  dark: { land: '#1b3043', green: '#1d3646', water: '#0b1c2c', shoal: '#17384f', coast: '#5f8ba5', building: '#22394e', road: '#2b455b', major: '#38566e', ferry: '#40657f', text: '#a5bdcd', sea: '#6f98b1', halo: '#13263a' },
  light: { land: '#f3f6f8', green: '#e8efee', water: '#cbdde8', shoal: '#dfebf2', coast: '#8fb0c3', building: '#e6ecf0', road: '#dde5ea', major: '#cdd9e0', ferry: '#9dbccd', text: '#4d6779', sea: '#54809a', halo: '#f6f9fb' },
};

export function chartStyle(theme) {
  const c = PALETTE[theme] || PALETTE.dark;
  const grow = (a, b) => ['interpolate', ['exponential', 1.5], ['zoom'], 11, a, 17, b];
  const kind = (...list) => ['in', ['get', 'class'], ['literal', list]];
  const name = ['coalesce', ['get', 'name:en'], ['get', 'name']];
  const line = (id, source, filter, paint, layout = {}) => ({ id, type: 'line', source: 'omt', 'source-layer': source, filter, paint, layout: { 'line-cap': 'round', 'line-join': 'round', ...layout } });
  const fill = (id, source, color, extra = {}) => ({ id, type: 'fill', source: 'omt', 'source-layer': source, paint: { 'fill-color': color }, ...extra });
  const label = (id, source, filter, size, color, layout = {}) => ({
    id, type: 'symbol', source: 'omt', 'source-layer': source, filter,
    layout: { 'text-field': name, 'text-font': ['Noto Sans Regular'], 'text-size': size, 'text-max-width': 7, 'text-padding': 14, ...layout },
    paint: { 'text-color': color, 'text-halo-color': c.halo, 'text-halo-width': 1.2 },
  });
  return {
    version: 8,
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: { omt: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } },
    layers: [
      { id: 'land', type: 'background', paint: { 'background-color': c.land } },
      fill('green', 'park', c.green),
      fill('grass', 'landcover', c.green),
      fill('water', 'water', c.water),
      // lighter shallows that hug the coast, then the coastline itself
      line('shoal', 'water', ['!=', ['get', 'brunnel'], 'tunnel'], { 'line-color': c.shoal, 'line-width': 9, 'line-offset': 3, 'line-blur': 5, 'line-opacity': 0.8 }),
      line('coast', 'water', ['!=', ['get', 'brunnel'], 'tunnel'], { 'line-color': c.coast, 'line-width': 0.9, 'line-opacity': 0.75 }),
      fill('building', 'building', c.building, { minzoom: 13.5 }),
      line('street', 'transportation', kind('minor', 'service', 'tertiary'), { 'line-color': c.road, 'line-width': grow(0.3, 5) }),
      line('avenue', 'transportation', kind('secondary', 'primary'), { 'line-color': c.road, 'line-width': grow(0.8, 9) }),
      line('highway', 'transportation', kind('trunk', 'motorway'), { 'line-color': c.major, 'line-width': grow(1.1, 11) }),
      line('ferry', 'transportation', kind('ferry'), { 'line-color': c.ferry, 'line-width': 1, 'line-dasharray': [2, 6], 'line-opacity': 0.35 }),
      label('sea-name', 'water_name', ['!=', ['geometry-type'], 'LineString'], 14, c.sea, { 'text-letter-spacing': 0.08 }),
      label('channel-name', 'water_name', ['all', ['==', ['geometry-type'], 'LineString'], ['!=', ['get', 'class'], 'bay']], 13, c.sea, { 'symbol-placement': 'line', 'text-letter-spacing': 0.1 }),
      label('place', 'place', kind('suburb', 'town', 'village', 'island', 'city', 'borough', 'quarter'), ['interpolate', ['linear'], ['zoom'], 11, 12, 16, 16], c.text),
    ],
  };
}
