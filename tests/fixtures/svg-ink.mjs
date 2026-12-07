// The ink of a stroked SVG path, worked out from its geometry (no browser): the box its line covers and the length of
// that line. Samples every segment (lines, cubic curves and elliptical arcs, absolute and relative), so a test can
// compare glyphs by what they draw rather than by their viewBox. Handles the path commands Wizard's icons use.
const NUM = /-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi;
function arcPoints(x1, y1, rx, ry, phi, fa, fs, x2, y2, n = 48) {
  if (!rx || !ry) return [[x2, y2]];
  rx = Math.abs(rx); ry = Math.abs(ry);
  const c = Math.cos(phi * Math.PI / 180), s = Math.sin(phi * Math.PI / 180);
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2, xp = c * dx + s * dy, yp = -s * dx + c * dy;
  const lam = xp * xp / (rx * rx) + yp * yp / (ry * ry); if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
  const num = rx * rx * ry * ry - rx * rx * yp * yp - ry * ry * xp * xp, den = rx * rx * yp * yp + ry * ry * xp * xp;
  const f = (fa === fs ? -1 : 1) * Math.sqrt(Math.max(0, num / den)), cxp = f * rx * yp / ry, cyp = -f * ry * xp / rx;
  const cx = c * cxp - s * cyp + (x1 + x2) / 2, cy = s * cxp + c * cyp + (y1 + y2) / 2;
  const ang = (ux, uy, vx, vy) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const t1 = ang(1, 0, (xp - cxp) / rx, (yp - cyp) / ry); let dt = ang((xp - cxp) / rx, (yp - cyp) / ry, (-xp - cxp) / rx, (-yp - cyp) / ry);
  if (!fs && dt > 0) dt -= 2 * Math.PI; if (fs && dt < 0) dt += 2 * Math.PI;
  const out = [];
  for (let i = 1; i <= n; i++) { const t = t1 + dt * i / n; out.push([cx + rx * Math.cos(t) * c - ry * Math.sin(t) * s, cy + rx * Math.cos(t) * s + ry * Math.sin(t) * c]); }
  return out;
}
// Polylines (one per subpath) in path units.
export function pathLines(d) {
  const lines = []; let cur = null, x = 0, y = 0, sx = 0, sy = 0;
  for (const [, cmd, args] of d.matchAll(/([MmLlHhVvCcAaZz])([^MmLlHhVvCcAaZz]*)/g)) {
    const v = (args.match(NUM) || []).map(Number), rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase();
    const to = (nx, ny) => { x = nx; y = ny; cur.push([x, y]); };
    if (C === 'Z') { if (cur) cur.push([sx, sy]); x = sx; y = sy; cur = null; continue; }
    const step = { M: 2, L: 2, H: 1, V: 1, C: 6, A: 7 }[C];
    for (let i = 0; i + step <= v.length; i += step) {
      const a = v.slice(i, i + step), ox = rel ? x : 0, oy = rel ? y : 0;
      if (C === 'M' && i === 0) { x = a[0] + ox; y = a[1] + oy; sx = x; sy = y; cur = [[x, y]]; lines.push(cur); continue; }
      if (!cur) { cur = [[x, y]]; lines.push(cur); }
      if (C === 'M' || C === 'L') to(a[0] + ox, a[1] + oy);
      else if (C === 'H') to(a[0] + (rel ? x : 0), y);
      else if (C === 'V') to(x, a[0] + (rel ? y : 0));
      else if (C === 'C') { const [x0, y0] = [x, y], p = [[a[0] + ox, a[1] + oy], [a[2] + ox, a[3] + oy], [a[4] + ox, a[5] + oy]];
        for (let k = 1; k <= 24; k++) { const t = k / 24, u = 1 - t; cur.push([u ** 3 * x0 + 3 * u * u * t * p[0][0] + 3 * u * t * t * p[1][0] + t ** 3 * p[2][0], u ** 3 * y0 + 3 * u * u * t * p[0][1] + 3 * u * t * t * p[1][1] + t ** 3 * p[2][1]]); }
        x = p[2][0]; y = p[2][1]; }
      else if (C === 'A') { const nx = a[5] + ox, ny = a[6] + oy; cur.push(...arcPoints(x, y, a[0], a[1], a[2], a[3], a[4], nx, ny)); x = nx; y = ny; }
    }
  }
  return lines;
}
// { w, h, length } of the line at `line` width (units), scaled by k about the centre of a 24 grid.
export function ink(d, { k = 1, line = 1.8 } = {}) {
  const pts = pathLines(d).flat(); let length = 0;
  for (const l of pathLines(d)) for (let i = 1; i < l.length; i++) length += Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]);
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  return { w: (Math.max(...xs) - Math.min(...xs)) * k + line, h: (Math.max(...ys) - Math.min(...ys)) * k + line, length: length * k };
}
