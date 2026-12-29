// Het padennetwerk van de routegenerator: inlezen, dichtstbijzijnde knoop, kortste pad. Zonder DOM.

const M_LAT = 111320;
const CELL = 0.004;   // rastercel van c. 450 bij 275 m voor het zoeken van de dichtstbijzijnde knoop

// Zet het compacte bestand (zie build-data/network_build.py) om naar arrays waar snel in te rekenen is.
export function decodeNetwork(data) {
  if (!data || !Array.isArray(data.nodes) || !Array.isArray(data.edges) || data.nodes.length < 4) throw new Error('netwerk');
  const n = data.nodes.length / 2;
  const lat = new Float64Array(n), lng = new Float64Array(n);
  for (let i = 0; i < n; i++) { lat[i] = data.nodes[2 * i] / 1e5; lng[i] = data.nodes[2 * i + 1] / 1e5; }
  const ea = [], eb = [], cls = [], geomAt = [], geom = [], len = [];
  const raw = data.edges;
  const k = Math.cos((lat[0] * Math.PI) / 180);
  for (let i = 0; i < raw.length;) {
    const a = raw[i], b = raw[i + 1], c = raw[i + 2], mids = raw[i + 3];
    i += 4;
    if (!(a >= 0 && a < n && b >= 0 && b < n) || !(mids >= 0) || i + 2 * mids > raw.length) throw new Error('netwerk');
    geomAt.push(geom.length);
    let pLat = Math.round(lat[a] * 1e5), pLng = Math.round(lng[a] * 1e5);
    let prevLat = lat[a], prevLng = lng[a], meters = 0;
    for (let j = 0; j < mids; j++) {
      pLat += raw[i++]; pLng += raw[i++];
      const la = pLat / 1e5, lo = pLng / 1e5;
      geom.push(la, lo);
      meters += Math.hypot((la - prevLat) * M_LAT, (lo - prevLng) * M_LAT * k);
      prevLat = la; prevLng = lo;
    }
    meters += Math.hypot((lat[b] - prevLat) * M_LAT, (lng[b] - prevLng) * M_LAT * k);
    ea.push(a); eb.push(b); cls.push(c); len.push(Math.max(1, meters));
  }
  geomAt.push(geom.length);
  const m = ea.length;
  // Buren per knoop, als één lange lijst met een beginpositie per knoop
  const adjStart = new Int32Array(n + 1);
  for (let e = 0; e < m; e++) { adjStart[ea[e] + 1]++; adjStart[eb[e] + 1]++; }
  for (let i = 0; i < n; i++) adjStart[i + 1] += adjStart[i];
  const fill = adjStart.slice(0, n);
  const adjEdge = new Int32Array(2 * m);
  for (let e = 0; e < m; e++) { adjEdge[fill[ea[e]]++] = e; adjEdge[fill[eb[e]]++] = e; }
  const grid = new Map();
  for (let i = 0; i < n; i++) {
    const key = `${Math.floor(lat[i] / CELL)},${Math.floor(lng[i] / CELL)}`;
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push(i);
  }
  return {
    n, m, lat, lng, k, grid, adjStart, adjEdge,
    ea: Int32Array.from(ea), eb: Int32Array.from(eb), cls: Uint8Array.from(cls), len: Float32Array.from(len),
    geomAt: Int32Array.from(geomAt), geom: Float64Array.from(geom),
    // Werkgeheugen voor de zoeker, één keer aangemaakt
    dist: new Float64Array(n), prev: new Int32Array(n), stamp: new Int32Array(n), round: 0,
  };
}

// Dichtstbijzijnde knoop binnen maxM meter, of null.
export function nearestNode(net, pos, maxM = 400) {
  const rings = Math.ceil(maxM / 270) + 1;
  const ci = Math.floor(pos[0] / CELL), cj = Math.floor(pos[1] / CELL);
  let best = -1, bestD = maxM;
  for (let i = ci - rings; i <= ci + rings; i++) {
    for (let j = cj - rings; j <= cj + rings; j++) {
      const cell = net.grid.get(`${i},${j}`);
      if (!cell) continue;
      for (const node of cell) {
        const d = Math.hypot((net.lat[node] - pos[0]) * M_LAT, (net.lng[node] - pos[1]) * M_LAT * net.k);
        if (d <= bestD) { bestD = d; best = node; }
      }
    }
  }
  return best < 0 ? null : { node: best, dist: bestD };
}

// Kortste pad van src naar dst. `cost` is de prijs per stuk; stukken in `used` (Uint8Array, mag ontbreken)
// kosten `penalty` keer zoveel. Geeft de lijst stukken, of null als dst niet binnen maxCost ligt.
export function shortestPath(net, src, dst, cost, { used = null, penalty = 1, maxCost = Infinity } = {}) {
  if (src === dst) return [];
  const { dist, prev, stamp, adjStart, adjEdge, ea, eb } = net;
  const round = ++net.round;
  // Binaire hoop van [kosten, knoop]; verouderde regels worden bij het uitnemen overgeslagen
  const hc = [0], hn = [src];
  dist[src] = 0; prev[src] = -1; stamp[src] = round;
  while (hn.length) {
    const c = hc[0], u = hn[0];
    const lc = hc.pop(), ln = hn.pop();
    if (hn.length) {
      let i = 0;
      for (;;) {
        let s = 2 * i + 1;
        if (s >= hn.length) break;
        if (s + 1 < hn.length && hc[s + 1] < hc[s]) s++;
        if (hc[s] >= lc) break;
        hc[i] = hc[s]; hn[i] = hn[s]; i = s;
      }
      hc[i] = lc; hn[i] = ln;
    }
    if (c > dist[u]) continue;
    if (u === dst) break;
    if (c > maxCost) return null;
    for (let x = adjStart[u]; x < adjStart[u + 1]; x++) {
      const e = adjEdge[x];
      const v = ea[e] === u ? eb[e] : ea[e];
      const nc = c + cost[e] * (used && used[e] ? penalty : 1);
      if (stamp[v] !== round || nc < dist[v]) {
        dist[v] = nc; prev[v] = e; stamp[v] = round;
        let i = hn.length;
        hc.push(nc); hn.push(v);
        while (i > 0) {
          const p = (i - 1) >> 1;
          if (hc[p] <= nc) break;
          hc[i] = hc[p]; hn[i] = hn[p]; i = p;
        }
        hc[i] = nc; hn[i] = v;
      }
    }
  }
  if (stamp[dst] !== round) return null;
  const path = [];
  for (let u = dst; u !== src;) {
    const e = prev[u];
    path.push(e);
    u = ea[e] === u ? eb[e] : ea[e];
  }
  return path.reverse();
}

// De lijn (lat, lng) van een pad dat bij knoop `from` begint.
export function lineOf(net, from, path) {
  const line = [[net.lat[from], net.lng[from]]];
  let u = from;
  for (const e of path) {
    const forward = net.ea[e] === u;
    const s = net.geomAt[e], t = net.geomAt[e + 1];
    if (forward) for (let i = s; i < t; i += 2) line.push([net.geom[i], net.geom[i + 1]]);
    else for (let i = t - 2; i >= s; i -= 2) line.push([net.geom[i], net.geom[i + 1]]);
    u = forward ? net.eb[e] : net.ea[e];
    line.push([net.lat[u], net.lng[u]]);
  }
  return line;
}
