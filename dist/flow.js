import { followBarrel } from "./barrel.js";
import { locate } from "./locate.js";
// Sparse pyramidal Lucas–Kanade flow on the shaft. The robust similarity fit
// allows the apparent length to change when the pen tilts toward the camera.
function pyramid(data, w, h) {
  const levels = [{ data, w, h }];
  for (let k = 0; k < 3; k++) {
    const W = w >> 1,
      H = h >> 1,
      next = new Uint8Array(W * H);
    for (let j = 0; j < H; j++)
      for (let i = 0; i < W; i++) {
        const z = (j * w + i) * 2;
        next[j * W + i] = (data[z] + data[z + 1] + data[z + w] + data[z + w + 1] + 2) >> 2;
      }
    levels.push({ data: next, w: W, h: H });
    w = W;
    h = H;
    data = next;
  }
  return levels;
}
function sample(a, w, x, y) {
  const i = x | 0,
    j = y | 0,
    z = j * w + i,
    s = x - i,
    t = y - j;
  return (1 - t) * ((1 - s) * a[z] + s * a[z + 1]) + t * ((1 - s) * a[z + w] + s * a[z + w + 1]);
}
const patch = new Float32Array(363);
function flow(A, B, x, y, dx, dy) {
  let cost = 0,
    texture = 0;
  for (let l = 3; l >= 0; l--) {
    const scale = 1 << l,
      { w, h, data: a } = A[l],
      b = B[l].data;
    const u = (x + 0.5) / scale - 0.5,
      v = (y + 0.5) / scale - 0.5;
    if (u < 7 || v < 7 || u >= w - 7 || v >= h - 7) {
      if (l) continue;
      return;
    }
    let xx = 0,
      yy = 0,
      xy = 0,
      k = 0;
    for (let j = v - 5; j <= v + 5.01; j++)
      for (let i = u - 5; i <= u + 5.01; i++) {
        const gx = (sample(a, w, i + 1, j) - sample(a, w, i - 1, j)) * 0.5,
          gy = (sample(a, w, i, j + 1) - sample(a, w, i, j - 1)) * 0.5;
        xx += gx * gx;
        xy += gx * gy;
        yy += gy * gy;
        patch[k++] = sample(a, w, i, j);
        patch[k++] = gx;
        patch[k++] = gy;
      }
    const det = xx * yy - xy * xy;
    texture = det / (xx + yy + 1);
    if (texture < 55) {
      if (l) continue;
      return;
    }
    let X = u + dx / scale,
      Y = v + dy / scale;
    for (let s = 0; s < 8; s++) {
      if (X < 6 || Y < 6 || X >= w - 6 || Y >= h - 6) break;
      let rx = 0,
        ry = 0;
      k = 0;
      cost = 0;
      for (let j = Y - 5; j <= Y + 5.01; j++)
        for (let i = X - 5; i <= X + 5.01; i++) {
          const diff = patch[k++] - sample(b, w, i, j);
          rx += diff * patch[k++];
          ry += diff * patch[k++];
          cost += Math.abs(diff);
        }
      const m = (rx * yy - ry * xy) / det,
        n = (ry * xx - rx * xy) / det;
      X += m;
      Y += n;
      if (m * m + n * n < 0.0025) break;
    }
    if (X < 6 || Y < 6 || X >= w - 6 || Y >= h - 6) {
      if (!l) return;
      continue;
    }
    dx = (X - u) * scale;
    dy = (Y - v) * scale;
  }
  if (cost < 121 * 18)
    return { x, y, dx, dy, weight: Math.min(1, texture / 600) / (1 + cost / 600) };
}
function fit(matches, tolerance) {
  if (matches.length < 4) return;
  let best = 0,
    chosen;
  for (let k = 0; k < matches.length; k += 2)
    for (let j = k + 1; j < matches.length; j += 3) {
      const a = matches[k],
        b = matches[j],
        u = b.x - a.x,
        v = b.y - a.y,
        d = u * u + v * v;
      if (d < 256) continue;
      const i = ((b.dx - a.dx) * u + (b.dy - a.dy) * v) / d,
        r = ((b.dy - a.dy) * u - (b.dx - a.dx) * v) / d;
      if (Math.abs(i) > 0.12 || Math.abs(r) > 0.24) continue;
      let score = 0;
      for (const p of matches) {
        const x = p.x - a.x,
          y = p.y - a.y;
        const z = (p.dx - a.dx - i * x + r * y) ** 2 + (p.dy - a.dy - r * x - i * y) ** 2;
        if (z < tolerance) score += p.weight * (1 - z / tolerance);
      }
      if (score > best) {
        best = score;
        chosen = { a, i, r };
      }
    }
  if (!chosen) return;
  const { a, i, r } = chosen;
  let w = 0,
    x = 0,
    y = 0,
    dx = 0,
    dy = 0,
    scale = 0,
    rot = 0,
    norm = 0,
    count = 0;
  for (const p of matches) {
    const u = p.x - a.x,
      v = p.y - a.y;
    const z = (p.dx - a.dx - i * u + r * v) ** 2 + (p.dy - a.dy - r * u - i * v) ** 2;
    if (z > tolerance) continue;
    const q = p.weight * (1 - z / tolerance);
    count++;
    w += q;
    x += p.x * q;
    y += p.y * q;
    dx += p.dx * q;
    dy += p.dy * q;
    scale += q * (p.dx * p.x + p.dy * p.y);
    rot += q * (p.dy * p.x - p.dx * p.y);
    norm += q * (p.x * p.x + p.y * p.y);
  }
  if (count < 4 || w < 0.4) return;
  norm -= (x * x + y * y) / w;
  if (norm < 100) return;
  let alpha = (scale - (dx * x + dy * y) / w) / norm,
    beta = (rot - (dy * x - dx * y) / w) / norm;
  x /= w;
  y /= w;
  dx /= w;
  dy /= w;
  return (p) => ({
    x: p.x + dx + alpha * (p.x - x) - beta * (p.y - y),
    y: p.y + dy + beta * (p.x - x) + alpha * (p.y - y),
  });
}
// Regularize poorly constrained similarity fits on short or smooth barrels.
// The cap is comparatively rigid while fingers can cover the lower end.
function steady(gray, w, h, seed) {
  const len = Math.hypot(seed.b.x - seed.a.x, seed.b.y - seed.a.y);
  const span = Math.min(len, Math.max(28, seed.diameter * 2.4));
  const short = (pose) => {
    const { a, b } = pose,
      scale = span / Math.hypot(b.x - a.x, b.y - a.y);
    return { a, b: { x: a.x + (b.x - a.x) * scale, y: a.y + (b.y - a.y) * scale } };
  };
  const { a, b } = short(seed);
  let match;
  try {
    match = followBarrel(gray, w, h, a, b, seed.diameter);
  } catch {
    return;
  }
  return (gray, prediction) => {
    const { pose, score } = match(gray, short(prediction));
    if (!pose || score < 0.68) return;
    const { a, b } = pose;
    return {
      a,
      b: { x: a.x + ((b.x - a.x) * len) / span, y: a.y + ((b.y - a.y) * len) / span },
      score,
    };
  };
}

function flowTracker(gray, w, h, seed) {
  let prev = pyramid(gray, w, h),
    pose = seed;
  const d = seed.diameter,
    len = Math.hypot(seed.a.x - seed.b.x, seed.a.y - seed.b.y);
  const direct = len < 4 * d ? steady(gray, w, h, seed) : null;
  return (gray, reset) => {
    if (reset) {
      prev = pyramid(gray, w, h);
      pose = reset;
      return;
    }
    const next = pyramid(gray, w, h),
      { a, b } = pose;
    const dist = Math.hypot(b.x - a.x, b.y - a.y),
      u = (b.x - a.x) / dist,
      v = (b.y - a.y) / dist;
    const matches = [];
    for (let j = -1; j <= 11; j++)
      for (let i = -2; i <= 2; i++) {
        const x = a.x + (u * dist * j) / 10 - v * i * d * 0.26,
          y = a.y + (v * dist * j) / 10 + u * i * d * 0.26;
        const p = flow(prev, next, x, y, 0, 0);
        if (p) matches.push(p);
      }
    const apply = fit(matches, 6.25);
    if (!apply && !direct) return { pose: null, reason: "missing" };
    let A = apply ? apply(a) : a,
      B = apply ? apply(b) : b;
    if (direct) {
      const cap = direct(gray, pose) || direct(gray, { a: A, b: B });
      if (!cap && (!apply || Math.hypot(A.x - a.x, A.y - a.y) > d * 0.85))
        return { pose: null, reason: "missing" };
      if (cap) {
        const blend = (p, q, k) => ({ x: p.x * (1 - k) + q.x * k, y: p.y * (1 - k) + q.y * k });
        const gain = apply ? Math.min(0.86, 0.25 + (cap.score - 0.72) * 2.2) : 1;
        A = blend(A, cap.a, gain);
        B = blend(B, cap.b, gain * Math.min(1, (2.4 * d) / len));
      }
      const delta = (len / Math.hypot(A.x - B.x, A.y - B.y) - 1) * 0.13;
      B.x += (B.x - A.x) * delta;
      B.y += (B.y - A.y) * delta;
    }
    const length = Math.hypot(A.x - B.x, A.y - B.y);
    if (length < 0.5 * len || length > 1.6 * len) return { pose: null, reason: "missing" };
    prev = next;
    pose = { a: A, b: B };
    return { pose, reason: "tracked", score: Math.min(1, matches.length / 30) };
  };
}

// Use incremental flow to handle out-of-plane tilt and the original template
// to recover after blur. Avoid propagating a stationary background feature.
export function followMotion(gray, w, h, seed) {
  const motion = flowTracker(gray, w, h, seed);
  const reference = followBarrel(gray, w, h, seed.a, seed.b, seed.diameter);
  const distance = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
  let last = seed,
    lost = 0,
    previous;
  return (gray, rgba) => {
    const optical = motion(gray);
    if (optical.pose) {
      const p = optical.pose;
      if (
        distance(last.a, p.a) < Math.max(w, h) * 0.19 &&
        distance(last.b, p.b) < Math.max(w, h) * 0.19
      ) {
        lost = 0;
        last = p;
        return optical;
      }
    }
    const match = reference(gray, last);
    if (match.pose && match.score > 0.68) {
      motion(gray, match.pose);
      last = match.pose;
      lost = 0;
      return match;
    }
    lost++;
    if (rgba && lost % 4 === 1) previous = rgba;
    if (previous && rgba && lost % 4 === 0) {
      const next = locate([rgba, previous], w, h);
      if (next && distance(next.a, last.a) < Math.min(w, h) * 0.18) {
        const length = distance(next.a, next.b),
          base = distance(seed.a, seed.b);
        const cos =
          ((next.a.x - next.b.x) * (last.a.x - last.b.x) +
            (next.a.y - next.b.y) * (last.a.y - last.b.y)) /
          (length * distance(last.a, last.b));
        if (
          cos > 0.72 &&
          length > base * 0.44 &&
          length < base * 1.85 &&
          distance(next.a, last.a) < Math.hypot(w, h) * 0.32
        ) {
          motion(gray, next);
          last = next;
          lost = 0;
          return { pose: next, reason: "tracked", score: 0.68 };
        }
      }
    }
    return { pose: null, reason: "missing", score: match.score || 0 };
  };
}
