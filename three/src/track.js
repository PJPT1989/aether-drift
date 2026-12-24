// The racing line of a track and the questions cars ask about it every frame. A port of the
// Godot game's scripts/track.gd, fed with the same layout, so a lap drives the same here.
import data from './track1.json';

export const SPACING = 2;
export const HW = 7.5;             // half the road width
export const CURB = 1.3;
export const LIMIT = HW + CURB + 2;  // the rails

export class Track {
  constructor() {
    const dense = [[0, 0, 0]];
    let x = 0, z = 0, head = 0;
    for (const c of data.layout) {
      if (c[0] === 'S') {
        const k = Math.max(1, Math.ceil(c[1]));
        for (let q = 0; q < k; q++) {
          x += Math.cos(head) * c[1] / k;
          z -= Math.sin(head) * c[1] / k;
          dense.push([x, 0, z]);
        }
      } else {
        const ang = c[2] * Math.PI / 180 * (c[0] === 'L' ? 1 : -1);
        const arc = c[1] * Math.abs(ang);
        const k = Math.max(1, Math.ceil(arc));
        for (let q = 0; q < k; q++) {
          head += ang / k / 2;
          x += Math.cos(head) * arc / k;
          z -= Math.sin(head) * arc / k;
          head += ang / k / 2;
          dense.push([x, 0, z]);
        }
      }
    }
    // spread the small gap at the end over the lap, then add the hills
    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    const cum = [0];
    for (let i = 1; i < dense.length; i++) cum.push(cum[i - 1] + dist(dense[i - 1], dense[i]));
    const gap = dense.pop(), lap = cum[cum.length - 1];
    dense.forEach((p, i) => {
      const f = cum[i] / lap;
      p[0] -= gap[0] * f;
      p[2] -= gap[2] * f;
      p[1] = this.heightAt(f);
    });
    const m = dense.length;
    let total = 0;
    for (let i = 0; i < m; i++) total += dist(dense[i], dense[(i + 1) % m]);
    const n = this.n = Math.floor(total / SPACING);
    this.length = total;
    const step = total / n;
    this.P = new Float32Array(n * 3);
    this.T = new Float32Array(n * 3);
    this.R = new Float32Array(n * 2);   // right vector, x and z (always level)
    let seg = 0, start = 0, len = dist(dense[0], dense[1]);
    for (let i = 0; i < n; i++) {
      const want = i * step;
      while (want > start + len) {
        start += len;
        seg++;
        len = dist(dense[seg % m], dense[(seg + 1) % m]);
      }
      const f = (want - start) / Math.max(len, 1e-4), a = dense[seg % m], b = dense[(seg + 1) % m];
      for (let c = 0; c < 3; c++) this.P[i * 3 + c] = a[c] + (b[c] - a[c]) * f;
    }
    for (let i = 0; i < n; i++) {
      const a = (i - 1 + n) % n, b = (i + 1) % n;
      const t = [0, 1, 2].map((c) => this.P[b * 3 + c] - this.P[a * 3 + c]);
      const l = Math.hypot(...t), h = Math.hypot(t[0], t[2]);
      for (let c = 0; c < 3; c++) this.T[i * 3 + c] = t[c] / l;
      this.R[i * 2] = -t[2] / h;
      this.R[i * 2 + 1] = t[0] / h;
    }
    this.grid = new Map();
    for (let i = 0; i < n; i += 2) {
      const k = Math.floor(this.P[i * 3] / 40) + ',' + Math.floor(this.P[i * 3 + 2] / 40);
      if (!this.grid.has(k)) this.grid.set(k, []);
      this.grid.get(k).push(i);
    }
    this.indoor = data.indoor.map(([kind, a, b]) => ({ kind, i0: this.idxAt(a * total), i1: this.idxAt(b * total) }));
    // 0 outdoors .. 1 under a roof, eased over the tunnel mouths
    this.inside = new Float32Array(n);
    this.insideOf = new Int8Array(n).fill(-1);
    const ss = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
    this.indoor.forEach((st, q) => {
      for (let k = st.i0 - 12; k <= st.i1 + 12; k++) {
        const i = (k + n) % n;
        this.inside[i] = ss(st.i0 - 12, st.i0 + 8, k) * (1 - ss(st.i1 - 8, st.i1 + 12, k));
        this.insideOf[i] = q;
      }
    });
  }

  heightAt(f) {
    const keys = data.heights, m = keys.length;
    for (let q = 0; q < m; q++) {
      const a = keys[q], b = keys[(q + 1) % m];
      const fb = b[0] + (q === m - 1 ? 1 : 0), ff = f >= a[0] ? f : f + 1;
      if (ff >= a[0] && ff <= fb) {
        const t = (ff - a[0]) / Math.max(fb - a[0], 1e-4);
        return a[1] + (b[1] - a[1]) * (1 - Math.cos(t * Math.PI)) / 2;
      }
    }
    return keys[0][1];
  }

  /** World position `lat` metres right of the centre line at sample i, `up` metres above it. */
  at(i, lat = 0, up = 0, out = { x: 0, y: 0, z: 0 }) {
    i = ((i % this.n) + this.n) % this.n;
    out.x = this.P[i * 3] + this.R[i * 2] * lat;
    out.y = this.P[i * 3 + 1] + up;
    out.z = this.P[i * 3 + 2] + this.R[i * 2 + 1] * lat;
    return out;
  }

  /** Nearest sample to a ground point within `reach` metres: [distance, index]; index -1 if none. */
  nearest(x, z, reach = 120) {
    let best = 1e18, bi = -1;
    const cr = Math.ceil(reach / 40), cx = Math.floor(x / 40), cz = Math.floor(z / 40);
    for (let gx = cx - cr; gx <= cx + cr; gx++) {
      for (let gz = cz - cr; gz <= cz + cr; gz++) {
        const g = this.grid.get(gx + ',' + gz);
        if (!g) continue;
        for (const i of g) {
          const d = (this.P[i * 3] - x) ** 2 + (this.P[i * 3 + 2] - z) ** 2;
          if (d < best) { best = d; bi = i; }
        }
      }
    }
    return [Math.sqrt(best), bi];
  }

  locate(p, hint) {
    let best = 1e18, bi = hint;
    for (let k = -24; k <= 24; k++) {
      const i = (hint + k + this.n) % this.n;
      const dx = this.P[i * 3] - p.x, dy = this.P[i * 3 + 1] - p.y, dz = this.P[i * 3 + 2] - p.z;
      const d = dx * dx + dz * dz + dy * dy * 4;
      if (d < best) { best = d; bi = i; }
    }
    return bi;
  }

  ahead(p, i) {
    return (p.x - this.P[i * 3]) * this.T[i * 3] + (p.y - this.P[i * 3 + 1]) * this.T[i * 3 + 1] + (p.z - this.P[i * 3 + 2]) * this.T[i * 3 + 2];
  }

  along(p, i) { return i * this.length / this.n + this.ahead(p, i); }

  lateral(p, i) { return (p.x - this.P[i * 3]) * this.R[i * 2] + (p.z - this.P[i * 3 + 2]) * this.R[i * 2 + 1]; }

  roadY(p, i) {
    const d = this.ahead(p, i), j = (i + (d >= 0 ? 1 : -1) + this.n) % this.n;
    const f = Math.min(1, Math.abs(d) / SPACING);
    return this.P[i * 3 + 1] * (1 - f) + this.P[j * 3 + 1] * f;
  }

  slopeAt(i) {
    i = (i + this.n) % this.n;
    return this.T[i * 3 + 1] / Math.max(Math.hypot(this.T[i * 3], this.T[i * 3 + 2]), 0.01);
  }

  crestAt(i) { return (this.slopeAt(i - 2) - this.slopeAt(i + 2)) / (4 * SPACING); }

  idxAt(d) { return Math.floor((((d % this.length) + this.length) % this.length) / this.length * this.n) % this.n; }

  isIndoor(i, margin = 0) { return this.indoor.some((s) => i >= s.i0 - margin && i <= s.i1 + margin); }

  yawAt(i) { return Math.atan2(-this.T[i * 3], -this.T[i * 3 + 2]); }
}
