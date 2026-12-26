// Directed edge cost. A dark line crossing a seam should continue on the next strip.
export function costs(parts) {
  return parts.map(({ right }, i) =>
    parts.map(({ left }, j) => {
      if (i === j) return Infinity;
      let sum = 0;
      for (let k = 0; k < right.length; k++)
        if (k % 4 !== 3) sum += Math.abs(right[k] - left[k]);
      return sum / (right.length * 0.75);
    }),
  );
}
// Minimum cost open Hamiltonian path. State = visited bitset and rightmost strip.
export function solve(cost) {
  const n = cost.length;
  if (n < 2 || n > 15) throw Error("Choose 2–15 pieces.");
  const size = 1 << n,
    dp = new Float64Array(size * n).fill(Infinity),
    prev = new Int8Array(size * n).fill(-1);
  for (let j = 0; j < n; j++) dp[(1 << j) * n + j] = 0;
  for (let mask = 1; mask < size; mask++)
    for (let j = 0; j < n; j++) {
      const pos = mask * n + j;
      if (!Number.isFinite(dp[pos])) continue;
      for (let k = 0; k < n; k++) {
        if (mask & (1 << k)) continue;
        const next = (mask | (1 << k)) * n + k,
          v = dp[pos] + cost[j][k];
        if (v < dp[next]) {
          dp[next] = v;
          prev[next] = j;
        }
      }
    }
  let mask = size - 1,
    j = 0;
  for (let k = 1; k < n; k++) if (dp[mask * n + k] < dp[mask * n + j]) j = k;
  let out = [];
  while (mask) {
    out.unshift(j);
    let last = j;
    j = prev[mask * n + j];
    mask ^= 1 << last;
  }
  return out;
}

// Detect light paper on a dark scanner bed. Require sustained contrast so
// a few dark letters or specks cannot split a strip into multiple pieces.
export function bands(brightness, minimum = 4) {
  const found = [];
  let start = -1;
  for (let x = 0; x <= brightness.length; x++) {
    if (brightness[x] >= 0.42) {
      if (start < 0) start = x;
    } else if (start >= 0) {
      if (x - start >= minimum) found.push([start, x]);
      start = -1;
    }
  }
  return found;
}

export function detectPaper(image) {
  const { width, height, data } = image;
  const scores = new Float32Array(width);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (data[i+3] > 127 && data[i]+data[i+1]+data[i+2] >= 360) scores[x]++;
    }
  }
  return bands(scores.map(v => v / height));
}
