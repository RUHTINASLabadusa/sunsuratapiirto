import type { Point } from '../geo/affine';
import type { RgbaImage } from '../recognize/overprint';

/** Pieni rasterointityökalu synteettisille ratapainatuksille (IOF-violetti valkoisella pohjalla). */
export function canvas(w: number, h: number) {
  const data = new Uint8ClampedArray(w * h * 4).fill(255);
  const plot = (x: number, y: number, rgb = [166, 44, 145]) => {
    const xi = Math.round(x), yi = Math.round(y);
    if (xi < 0 || yi < 0 || xi >= w || yi >= h) return;
    const i = (yi * w + xi) * 4;
    data[i] = rgb[0];
    data[i + 1] = rgb[1];
    data[i + 2] = rgb[2];
  };
  const dot = (x: number, y: number, lw: number) => {
    for (let dy = -lw / 2; dy <= lw / 2; dy += 0.5) for (let dx = -lw / 2; dx <= lw / 2; dx += 0.5) plot(x + dx, y + dy);
  };
  const api = {
    img: { width: w, height: h, data } as RgbaImage,
    circle(c: Point, r: number, lw = 1.6) {
      for (let a = 0; a < Math.PI * 2; a += 0.5 / r) dot(c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r, lw);
    },
    line(a: Point, b: Point, lw = 1.6) {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (let t = 0; t <= len; t += 0.5) dot(a[0] + ((b[0] - a[0]) * t) / len, a[1] + ((b[1] - a[1]) * t) / len, lw);
    },
    /** Rastiväli kahden kohteen välillä, päistä katkaistuna kuten IOF-ratapainatuksessa. */
    leg(a: Point, b: Point, ra: number, rb: number) {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len;
      api.line([a[0] + ux * (ra + 4), a[1] + uy * (ra + 4)], [b[0] - ux * (rb + 4), b[1] - uy * (rb + 4)]);
    },
    triangle(c: Point, R: number, angle = -Math.PI / 2) {
      const v = [0, 1, 2].map((k) => [c[0] + Math.cos(angle + (k * 2 * Math.PI) / 3) * R, c[1] + Math.sin(angle + (k * 2 * Math.PI) / 3) * R] as Point);
      for (let k = 0; k < 3; k++) api.line(v[k], v[(k + 1) % 3]);
    },
    hatch(x0: number, y0: number, x1: number, y1: number) {
      for (let x = x0; x <= x1; x += 6) api.line([x, y0], [x, y1], 1.6);
      api.line([x0, y0], [x1, y0], 1.6);
      api.line([x0, y1], [x1, y1], 1.6);
    },
  };
  return api;
}

