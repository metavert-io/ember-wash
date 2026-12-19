// The sun and the stars over the camp, for a latitude, a day of the year and a local solar time (plain JavaScript).
//   sunAt(lat, day, hours) -> { alt, az (radians; az clockwise from north), dir: [x, y, z] (world, +x east, +z south) }
//   altAz(ra, dec, lat, lst) -> { alt, az } (radians; ra and lst in hours, dec in degrees)
//   lstAt(day, hours, lon) -> local sidereal time (hours) at a local solar time
//   worldDir(alt, az) -> [x, y, z]
const D = Math.PI / 180;
export const worldDir = (alt, az) => [Math.sin(az) * Math.cos(alt), Math.sin(alt), -Math.cos(az) * Math.cos(alt)];
export function declination(day) { return 23.44 * Math.sin(2 * Math.PI * (284 + day) / 365); }
export function sunAt(lat, day, hours) {
  const dec = declination(day) * D, H = (hours - 12) * 15 * D, phi = lat * D;
  const alt = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H));
  const azS = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi));   // from south, westward
  const az = azS + Math.PI;
  return { alt, az, dir: worldDir(alt, az) };
}
// Local sidereal time: at the September equinox (day 264) the sun is at RA 12 h, so at local solar noon LST = 12 h; it gains
// 3.94 minutes a day. (The equation of time is left out: a few minutes, a degree on the sky.)
export function lstAt(day, hours) {
  return ((12 + (day - 264) * 24 / 365.2422 + (hours - 12) * 1.0027379) % 24 + 24) % 24;
}
export function altAz(ra, dec, lat, lst) {
  const H = (lst - ra) * 15 * D, d = dec * D, phi = lat * D;
  const alt = Math.asin(Math.sin(phi) * Math.sin(d) + Math.cos(phi) * Math.cos(d) * Math.cos(H));
  const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(d) * Math.cos(phi)) + Math.PI;
  return { alt, az };
}
