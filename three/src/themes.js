// How each of the six stages looks: light, haze, sky, road and ground. The layouts, props and words
// come from tracks.json. Tracks 0 and 5 are cities at night, the others are out in the daylight.
const deg = Math.PI / 180;
const dir = (el, az) => [Math.cos(el * deg) * Math.sin(az * deg), Math.sin(el * deg), Math.cos(el * deg) * Math.cos(az * deg)];

// tunnels: the wall's land tile and tint, the trim, the lamps
export const INDOOR = {
  foundry: { wall: [0.16, 0.10, 0.075], trim: [0.42, 0.18, 0.08], lamp: [1.0, 0.36, 0.08], fog: [0.10, 0.035, 0.012] },
  conduit: { wall: [0.055, 0.06, 0.09], trim: [0.42, 0.27, 0.10], lamp: [0.16, 0.72, 1.0], fog: [0.012, 0.05, 0.085] },
  cave: { tile: 2, size: 7, wall: [0.36, 0.31, 0.27], trim: [0.26, 0.17, 0.10], lamp: [1.0, 0.56, 0.22], outside: 'rock', rough: 0.17 },
  temple: { tile: 8, size: 7, wall: [0.62, 0.48, 0.30], trim: [0.75, 0.50, 0.16], lamp: [1.0, 0.62, 0.26], outside: 'block' },
  hollow: { tile: 7, size: 8, wall: [0.24, 0.18, 0.14], trim: [0.24, 0.17, 0.10], lamp: [0.42, 1.0, 0.62], outside: 'log', rough: 0.12 },
  tomb: { tile: 8, size: 7, wall: [0.44, 0.33, 0.22], trim: [0.85, 0.56, 0.18], lamp: [1.0, 0.50, 0.16], outside: 'block' },
};

export const THEMES = [
  {
    night: true, fog: [0.030, 0.026, 0.066], fogD: 0.0026, amb: [0.055, 0.058, 0.125], env: 0.85, moon: [0.55, 0.65, 1.0], exp: 1.12,
    sky: { west: [0.62, 0.20, 0.11], hor: [0.050, 0.040, 0.115], blush: [0.30, 0.06, 0.10], rib: [0.03, 0.42, 0.62], rib2: [0.18, 0.14, 0.75] },
    line: [0.78, 0.40, 0.17], glow: [1.0, 0.42, 0.10], curb: [[0.50, 0.20, 0.075], [0.045, 0.055, 0.20]], rail: [1.0, 0.45, 0.12],
  },
  {
    fog: [0.80, 0.60, 0.46], fogSun: [1.35, 0.80, 0.42], fogD: 0.00105, sun: dir(17, 62), sunCol: [1.0, 0.74, 0.46], sunK: 4.6, env: 0.72, exp: 0.78,
    sky: { top: [0.10, 0.23, 0.50], hor: [0.86, 0.56, 0.38], cloud: [1.0, 0.72, 0.55], shade: [0.42, 0.36, 0.46], cover: 0.50, ground: [0.20, 0.17, 0.10], far: 'hills' },
    road: { tile: 4, size: 4.2, tint: [0.36, 0.29, 0.25], line: [0.80, 0.74, 0.60], grime: [0.30, 0.25, 0.12], grimeTile: 0, dirt: 0.55 },
    land: { a: 0, sa: 5, ta: [0.27, 0.33, 0.10], b: 0, sb: 7, tb: [0.50, 0.46, 0.16], c: 2, sc: 9, tc: [0.42, 0.34, 0.27], fields: 1 }, amp: 22,
    rail: 'copper', glow: [0.25, 0.85, 1.0], motes: [1.0, 0.85, 0.45], leaf: [1.0, 0.92, 0.62], spill: 0,
  },
  {
    fog: [0.62, 0.72, 0.80], fogSun: [0.95, 0.88, 0.72], fogD: 0.0008, sun: dir(44, 205), sunCol: [1.0, 0.93, 0.80], sunK: 4.6, env: 0.80, exp: 0.72,
    sky: { top: [0.055, 0.19, 0.52], hor: [0.60, 0.72, 0.82], cloud: [1.0, 0.98, 0.94], shade: [0.55, 0.60, 0.70], cover: 0.56, ground: [0.30, 0.25, 0.15], far: 'desert' },
    road: { tile: 5, size: 6, tint: [0.50, 0.41, 0.29], line: [0.05, 0.12, 0.42], grime: [0.62, 0.46, 0.27], grimeTile: 1, dirt: 0.6 },
    land: { a: 1, sa: 6, ta: [0.58, 0.44, 0.26], b: 0, sb: 5, tb: [0.20, 0.31, 0.07], c: 2, sc: 9, tc: [0.52, 0.39, 0.25], river: 1 }, amp: 10,
    rail: 'stone', glow: [1.0, 0.75, 0.3], motes: [1.0, 0.95, 0.7], leaf: [0.95, 1.0, 0.75], spill: 1,
  },
  {
    fog: [0.40, 0.50, 0.30], fogSun: [1.0, 0.92, 0.55], fogD: 0.0021, sun: dir(33, 250), sunCol: [1.0, 0.91, 0.72], sunK: 4.4, env: 0.80, exp: 0.86,
    sky: { top: [0.09, 0.23, 0.26], hor: [0.62, 0.68, 0.42], cloud: [1.0, 0.95, 0.76], shade: [0.34, 0.42, 0.32], cover: 0.50, ground: [0.10, 0.14, 0.05], far: 'jungle', shattered: 1 },
    road: { tile: 6, size: 4, tint: [0.215, 0.20, 0.17], line: [0.20, 0.75, 0.22], grime: [0.10, 0.17, 0.04], grimeTile: 3, dirt: 0.35, ley: 1 },
    land: { a: 3, sa: 7, ta: [0.20, 0.17, 0.08], b: 0, sb: 6, tb: [0.13, 0.24, 0.05], c: 2, sc: 9, tc: [0.26, 0.25, 0.18] }, amp: 9,
    rail: 'ley', glow: [0.40, 1.0, 0.42], motes: [0.6, 1.0, 0.5], leaf: [0.82, 1.0, 0.62], spill: 0,
  },
  {
    fog: [0.80, 0.54, 0.32], fogSun: [1.55, 0.92, 0.45], fogD: 0.00115, sun: dir(20, 292), sunCol: [1.0, 0.80, 0.58], sunK: 4.8, env: 0.70, exp: 0.72,
    sky: { top: [0.16, 0.24, 0.42], hor: [0.95, 0.58, 0.31], cloud: [1.0, 0.74, 0.50], shade: [0.55, 0.40, 0.38], cover: 0.62, ground: [0.42, 0.27, 0.14], far: 'dunes' },
    road: { tile: 5, size: 6, tint: [0.42, 0.345, 0.27], line: [0.86, 0.74, 0.48], grime: [0.68, 0.49, 0.31], grimeTile: 1, dirt: 1.0 },
    land: { a: 1, sa: 7, ta: [0.68, 0.48, 0.30], b: 1, sb: 11, tb: [0.76, 0.55, 0.36], c: 2, sc: 10, tc: [0.55, 0.30, 0.16] }, amp: 30, dunes: 1,
    rail: '', glow: [1.0, 0.7, 0.3], motes: [1.0, 0.8, 0.5], leaf: [1, 1, 1], spill: 1,
  },
  {
    night: true, fog: [0.058, 0.024, 0.074], fogD: 0.0024, amb: [0.080, 0.050, 0.120], env: 0.95, moon: [0.75, 0.58, 1.0], exp: 1.12, finale: true,
    sky: { west: [0.70, 0.14, 0.30], hor: [0.12, 0.035, 0.13], blush: [0.40, 0.05, 0.24], rib: [0.62, 0.16, 0.50], rib2: [0.20, 0.22, 0.80] },
    line: [0.92, 0.30, 0.62], glow: [1.0, 0.18, 0.55], curb: [[0.62, 0.05, 0.22], [0.62, 0.46, 0.20]], rail: [1.0, 0.22, 0.60],
  },
];
