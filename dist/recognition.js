// Quantized, dilated temporal CNN. All inference is local, including in workers.
const T = 64;
export function network(model) {
  const layers = model.map(([scale, data, bias], i) => {
    const weights = Float32Array.from(atob(data), (c) => ((c.charCodeAt(0) << 24) >> 24) * scale);
    return {
      weights,
      bias,
      dilation: (model.length === 10 ? [1, 1, 2, 4, 1, 2, 4, 8, 1, 0] : [1, 1, 2, 4, 8, 1, 0])[i],
    };
  });
  return (xy) => {
    let signal = features(xy);
    if (!signal) return null;
    for (const { weights, bias, dilation: d } of layers) {
      const out = new Float32Array(T * bias.length);
      for (let j = 0, k = 0; j < bias.length; j++) {
        const y = j * T;
        out.fill(bias[j], y, y + T);
        for (let x = 0; x < signal.length; x += T) {
          if (d) {
            const a = weights[k++],
              b = weights[k++],
              c = weights[k++];
            for (let t = 0; t < T; t++)
              out[y + t] +=
                (t >= d ? signal[x + t - d] * a : 0) +
                signal[x + t] * b +
                (t + d < T ? signal[x + t + d] * c : 0);
          } else {
            const b = weights[k++];
            for (let t = 0; t < T; t++) out[y + t] += signal[x + t] * b;
          }
        }
        if (d) {
          const residual = model.length === 10 && out.length === signal.length;
          for (let t = 0; t < T; t++)
            out[y + t] = Math.max(0, out[y + t] + (residual ? 0.6 * signal[y + t] : 0));
        }
      }
      signal = out;
    }
    return signal;
  };
}

export function features(points) {
  if (points.length < 6) return null;
  const arc = [0],
    a = new Float32Array(8 * T);
  for (let i = 1; i < points.length; i++)
    arc.push(
      arc.at(-1) + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]),
    );
  let sx = 0,
    sy = 0;
  for (let i = 0, j = 1; i < T; i++) {
    const v = (arc.at(-1) * i) / (T - 1);
    while (j < arc.length - 1 && arc[j] < v) j++;
    const f = (v - arc[j - 1]) / (arc[j] - arc[j - 1] || 1);
    a[i] = points[j - 1][0] * (1 - f) + points[j][0] * f;
    a[T + i] = points[j - 1][1] * (1 - f) + points[j][1] * f;
    sx += a[i];
    sy += a[T + i];
  }
  const ys = a.subarray(T, T * 2),
    scale = Math.max(...ys) - Math.min(...ys);
  if (!(scale > 0.0001)) return null;
  for (let i = 0; i < T; i++) {
    a[i] = (0.8 * (a[i] - sx / T)) / scale;
    a[T + i] = (0.8 * (a[T + i] - sy / T)) / scale;
    if (i === 0) continue;
    const dx = (a[i] - a[i - 1]) / 0.8,
      dy = (a[T + i] - a[T + i - 1]) / 0.8;
    const f = 1 / Math.sqrt(dx * dx + dy * dy + 0.00001);
    a[2 * T + i] = dx * 6;
    a[3 * T + i] = dy * 6;
    a[4 * T + i] = dx * f;
    a[5 * T + i] = dy * f;
    a[6 * T + i] = a[4 * T + i] - a[4 * T + i - 1];
    a[7 * T + i] = a[5 * T + i] - a[5 * T + i - 1];
  }
  return a;
}

// CTC prefix search. Keep separate paths that end on a blank or a
// character, so doubled letters need a separating time step.
export function lexicon(words) {
  const prefixes = new Map(),
    rank = new Map();
  for (const [index, word] of words.entries()) {
    if (!/^[a-z]{2,10}$/.test(word) || /^(?:x{0,3}(?:ix|iv|v?i{1,3}|v)|x{2,3})$/.test(word))
      continue;
    rank.set(word, index);
    for (let i = 0; i < word.length; i++) {
      const s = word.slice(0, i);
      if (!prefixes.has(s)) prefixes.set(s, new Set());
      prefixes.get(s).add(word.charCodeAt(i) - 96);
    }
  }
  return { prefixes, rank };
}
export function candidates(scores, dict, width = 60) {
  if (!scores) return [];
  let live = [{ s: "", b: 1, c: 0, total: 1 }],
    scale = 0;
  const p = new Float64Array(27);
  for (let t = 0; t < T; t++) {
    let peak = -Infinity,
      sum = 0;
    for (let k = 0; k < 27; k++) peak = Math.max(peak, scores[k * T + t]);
    for (let k = 0; k < 27; k++) sum += p[k] = Math.exp((scores[k * T + t] - peak) / 1.15);
    for (let k = 0; k < 27; k++) p[k] /= sum;
    if (p[0] > 0.9995) continue;
    const next = new Map();
    function add(s, b, c) {
      let e = next.get(s);
      if (!e) next.set(s, (e = { s, b: 0, c: 0, total: 0 }));
      e.b += b;
      e.c += c;
      e.total += b + c;
    }
    for (const { s, b, c, total } of live) {
      const last = s ? s.charCodeAt(s.length - 1) - 96 : 0;
      add(s, total * p[0], last ? c * p[last] : 0);
      const letters = dict.prefixes.get(s);
      if (!letters) continue;
      for (const k of letters)
        if (p[k] > 1e-8) add(s + String.fromCharCode(96 + k), 0, (last === k ? b : total) * p[k]);
    }
    live = Array.from(next.values())
      .sort((a, b) => b.total - a.total)
      .slice(0, width);
    const max = live[0].total;
    if (!max) return [];
    scale += Math.log(max);
    for (const e of live) {
      e.b /= max;
      e.c /= max;
      e.total /= max;
    }
  }
  return live
    .filter((e) => dict.rank.has(e.s))
    .map((e) => ({
      word: e.s,
      score: scale + Math.log(e.total) - 0.14 * Math.log(5 + dict.rank.get(e.s)),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 12);
}

// Recover a left-to-right axis from robust temporal chords. Test several
// possible page foreshortenings without referencing any expected phrase.
function smooth(a) {
  return a.map((p, i) => {
    const left = a[i - 1] || p,
      right = a[i + 1] || p;
    return p.map((x, k) => (left[k] + 2 * x + right[k]) / 4);
  });
}
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const quantile = (a, p) => a.slice().sort((a, b) => a - b)[Math.floor((a.length - 1) * p)];
function normalize(input) {
  let points = smooth(input);
  const extent = (xy) =>
    Math.hypot(
      ...[0, 1].map(
        (k) =>
          quantile(
            xy.map((p) => p[k]),
            0.95,
          ) -
          quantile(
            xy.map((p) => p[k]),
            0.05,
          ),
      ),
    );
  const size = extent(points);
  if (size < 6) return;
  const first = points.findIndex((p) => distance(p, points[0]) > 0.022 * size);
  const last = points.findLastIndex((p) => distance(p, points.at(-1)) > 0.022 * size);
  points = points.slice(Math.max(0, first - 1), last + 2);
  if (points.length < 12) return;
  const n = points.length,
    chords = [];
  for (let i = 0; i < n * 0.5; i += Math.max(1, n >> 5))
    for (let j = Math.ceil(i + 0.4 * n); j < n; j += Math.max(1, n >> 5)) {
      const d = distance(points[i], points[j]);
      if (d > size * 0.26)
        chords.push([(points[j][0] - points[i][0]) / d, (points[j][1] - points[i][1]) / d]);
    }
  if (!chords.length) return;
  const c = quantile(
      chords.map((p) => p[0]),
      0.5,
    ),
    s = quantile(
      chords.map((p) => p[1]),
      0.5,
    );
  const roll = Math.atan2(s, c);
  const turn = (angle) =>
    points.map(([x, y]) => [
      x * Math.cos(angle) + y * Math.sin(angle),
      y * Math.cos(angle) - x * Math.sin(angle),
    ]);
  const xy = turn(roll);
  const xs = xy.map((p) => p[0]),
    ys = xy.map((p) => p[1]);
  const aspect =
    (quantile(xs, 0.96) - quantile(xs, 0.04)) / (quantile(ys, 0.96) - quantile(ys, 0.04));
  if (!Number.isFinite(aspect) || aspect > 18 || aspect < 0.68) return;
  return { xy, roll, aspect };
}
// Estimate writing complexity in units of character height. A long path
// with many direction changes is unlikely to be a two-letter word.
function complexity(points) {
  const f = features(points);
  if (!f) return 0;
  let arc = 0;
  for (let i = 1; i < T; i++) arc += Math.hypot(f[i] - f[i - 1], f[i + T] - f[i + T - 1]);
  return arc / 0.8;
}
function release(points) {
  const { xy } = normalize(points) || {};
  if (!xy || xy.length < 36) return 0;
  const k = Math.max(2, Math.min(6, Math.round(xy.length * 0.025)));
  const velocity = points.slice(k).map((p, i) => distance(p, points[i]));
  const speed = quantile(velocity, 0.5);
  let cut = 0,
    peak = Math.max(5, speed * 2.25);
  for (let i = Math.floor(points.length * 0.78); i < velocity.length; i++) {
    if (velocity[i] > peak) {
      peak = velocity[i];
      cut = i;
    }
  }
  if (!cut) return 0;
  const head = points.slice(0, cut),
    axis = normalize(head);
  if (!axis) return 0;
  const ys = axis.xy.map((p) => p[1]);
  const baseline = quantile(ys, 0.5),
    height = quantile(ys, 0.93) - quantile(ys, 0.07);
  const tail = points
    .slice(cut + k)
    .map(([x, y]) => Math.abs(y * Math.cos(axis.roll) - x * Math.sin(axis.roll) - baseline));
  return tail.length && quantile(tail, 0.15) > height * 0.9 ? cut : 0;
}
// Average predictions from each view and its reflection. The first
// head estimates inversion. The other nine predict two to ten letters.
export function geometry(model, xy) {
  const evidence = new Float64Array(10);
  for (const sign of [1, -1]) {
    const out = model(xy.map(([x, y]) => [x, y * sign]));
    if (!out) return;
    for (let j = 0; j < 10; j++)
      for (let i = 0; i < T; i++) evidence[j] += (out[j * T + i] * (j ? 1 : sign)) / (2 * T);
  }
  const peak = Math.max(...evidence.subarray(1));
  return { inversion: evidence[0], length: Array.from(evidence.subarray(1), (v) => v - peak) };
}
export function readWord(models, dict, input) {
  const trim = release(input);
  const state = normalize(trim ? input.slice(0, trim) : input);
  if (!state) return [];
  const { xy } = state;
  const all = new Map();
  const prior = models.geometry ? geometry(models.geometry, xy) : null;
  const raw = new Map();
  const variants = [1, -1].flatMap((sign) =>
    [0, -0.14, 0.14].flatMap((a) => [0.72, 1, 1.32].map((h) => [a, sign * h])),
  );
  for (const [angle, stretch] of variants) {
    const flipped = Math.sign(stretch) * (prior?.inversion || 0);

    const projected = xy.map(([x, y]) => [x + y * angle, (y - x * angle) * stretch]);
    const arc = complexity(projected);
    for (const infer of models) {
      const scores = infer(projected);
      if (!scores) continue;
      let greedy = "",
        prev = 0;
      for (let t = 0; t < T; t++) {
        let k = 0;
        for (let c = 1; c < 27; c++) if (scores[c * T + t] > scores[k * T + t]) k = c;
        if (k && k !== prev) greedy += String.fromCharCode(k + 96);
        prev = k;
      }
      const hits = candidates(scores, dict, 54);
      // Keep a second ranking without the learned orientation. The
      // geometry model can mistake long descenders for travel.
      const scoreBoth = (usePrior) =>
        hits
          .map((hit) => {
            const ratio = arc / hit.word.length;
            return {
              ...hit,
              score:
                hit.score +
                (usePrior && prior
                  ? 1.35 * Math.max(-6, prior.length[hit.word.length - 2]) - Math.max(0, flipped)
                  : 0) -
                (usePrior ? 2 : 3) * Math.max(0, ratio - (usePrior ? 2.9 : 2.75)) ** 1.3,
            };
          })
          .sort((a, b) => b.score - a.score);
      for (const pool of [all, raw])
        for (const [k, { word, score }] of scoreBoth(pool === all).entries()) {
          let v = pool.get(word);
          if (!v) pool.set(word, (v = { word, votes: 0, best: -Infinity, mass: 0, first: 0 }));
          const quality = score / Math.max(2, word.length);
          v.best = Math.max(v.best, quality);
          v.votes++;
          if (word === greedy) v.free = (v.free || 0) + 1;
          if (!k) v.support = (v.support || 0) | (1 << models.indexOf(infer));
          if (!k) v.first++;
          v.mass += Math.exp(Math.max(-24, quality * 3.4)) * (k === 0 ? 1 : 0.4);
        }
    }
  }
  const ranked = (map) => [...map.values()].sort((a, b) => b.mass - a.mass).slice(0, 4);
  const plain = ranked(raw),
    best = plain[0];
  if (best && best.support === (1 << models.length) - 1 && best.mass > 3 * (plain[1]?.mass || 0))
    return plain;
  return ranked(all);
}

// Split only at sustained travel between words or a pause followed by travel.
// Never bridge a loss of tracking that spans more than a few frames.
export function readMotion(infer, dict, path, fps) {
  const valid = path.filter(Boolean);
  if (valid.length < 14 || valid.length < path.length * 0.72) return [];
  const result = [],
    limit = Math.max(3, Math.round(0.16 * fps));
  let start = path.findIndex(Boolean),
    end = start;
  const segment = (a, b) => {
    const xy = path.slice(a, b + 1).filter(Boolean);
    if (xy.length < 14) return;
    if (xy.length > fps * 8.5) return;
    const top = readWord(infer, dict, xy);
    const best = top[0];
    // Abstain when only one network supports the reading, a competing
    // spelling is nearly as strong, or short fragments explain the motion.
    if (!best) return;
    // Cutting through a single letter can create a plausible short word.
    // For inferred boundaries require a dictionary-free reading plus
    // first-place votes from a supermajority of the spelling models.
    if ((a > start || b < path.findLastIndex(Boolean)) && infer.length > 1) {
      const support = infer.filter((_, i) => best.support & (1 << i)).length;
      if (!best.free || support <= infer.length / 2) return;
    }
    if (
      (b - a < fps * 4.5 || best.word.length >= 4 || best.support === (1 << infer.length) - 1) &&
      (best.support & (best.support - 1)) !== 0 &&
      best.first >= 4 &&
      best.best > -1.65 &&
      best.mass > 0.014 &&
      (best.word.length > 2 || (best.first >= 9 && best.best > -0.45)) &&
      best.mass > 1.55 * (top[1]?.mass || 0)
    ) {
      result.push({
        a,
        b,
        free: best.free || 0,
        support: best.support,
        words: top
          .filter(
            (t) =>
              t.mass > top[0].mass * 0.23 && t.first > 0 && (t.support & (t.support - 1)) !== 0,
          )
          .slice(0, 3)
          .map((t) => t.word),
      });
    }
  };
  const split = (a, b) => {
    // A fast movement may be a crossbar or a return stroke within
    // a letter. Require persistent space between the two stroke groups.
    const points = path.slice(a, b + 1).filter(Boolean);
    const state = normalize(points);
    if (!state) return segment(a, b);
    const { roll } = state;
    const horizontal = path.map((p) => (p ? p[0] * Math.cos(roll) + p[1] * Math.sin(roll) : null));
    const range = (i, j) => horizontal.slice(i, j).filter((x) => x !== null);
    const height = state.xy.map((p) => p[1]);
    const span = quantile(height, 0.9) - quantile(height, 0.1);
    const k = Math.max(3, Math.round(fps * 0.18)),
      context = Math.round(0.85 * fps);
    // Wide letters can also leave space. Require faster travel than
    // ordinary writing, measured along the path so bends count too.
    const travel = [0], windows = [];
    for (let i = a + 1; i <= b; i++) {
      const step = path[i] && path[i - 1] ? distance(path[i], path[i - 1]) : 0;
      travel.push(travel.at(-1) + step);
      if (i >= a + k) windows.push(travel[i - a] - travel[i - a - k]);
    }
    const typical = quantile(windows, 0.5);
    const jumps = [];
    for (let i = a + context; i < b - context - k; i++) {
      if (!path[i] || !path[i + k]) continue;
      const dx = horizontal[i + k] - horizontal[i];
      if (dx < Math.max(7, span * 0.65, typical * 2.5)) continue;
      const before = range(i - context, i + 1),
        after = range(i + k, i + k + context);
      const gap = quantile(after, 0.1) - quantile(before, 0.9);
      if (gap > Math.max(6, span * 0.5)) jumps.push({ i, gap });
    }
    const cuts = [];
    for (const j of jumps.sort((u, v) => v.gap - u.gap)) {
      if (cuts.every((c) => Math.abs(c - j.i) > context + k)) cuts.push(j.i);
    }
    let last = a;
    for (const cut of cuts.sort((x, y) => x - y)) {
      segment(last, cut);
      last = cut + k;
    }
    segment(last, b);
  };
  for (let i = start + 1; i < path.length; i++)
    if (path[i]) {
      if (i - end > limit) {
        split(start, end);
        start = i;
      }
      end = i;
    }
  split(start, end);
  return result;
}
