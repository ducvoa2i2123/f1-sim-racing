"""Find a known layout inside OpenStreetMap ways and return the real geometry.

1. register(): place the outline (template) on the OSM network. Rotation, scale and
   position are searched globally by FFT correlation, so nothing depends on the
   outline being north-up or on the exact coordinates of the circuit.
2. trace(): follow the network along the placed outline. The result consists of OSM
   vertices only. Where the network has no road close to the outline (demolished
   track), the outline itself fills the gap and the points are flagged.
"""
import numpy as np
from scipy.ndimage import gaussian_filter
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import dijkstra
from scipy.spatial import cKDTree

from tracklib import apply_sim, loop_length, resample, similarity, to_xy

MINOR = {"footway", "path", "cycleway", "track", "service", "construction"}


class Network:
    """OSM ways as a graph whose edges are at most `step` metres long."""

    def __init__(self, osm, origin, step=8.0, keep=lambda tags: True, radius=None):
        self.ways = [e for e in osm["elements"] if e["type"] == "way" and e.get("geometry") and keep(e.get("tags", {}))]
        pts, real, idx, edges = [], [], {}, []
        for w in self.ways:
            g = [(p["lon"], p["lat"]) for p in w["geometry"] if p]
            if len(g) != len(w["nodes"]) or len(g) < 2:
                continue
            xy = to_xy(g, origin)
            if radius and np.hypot(*xy.T).min() > radius:
                continue
            prev = None
            for nid, p in zip(w["nodes"], xy):
                if nid not in idx:
                    idx[nid] = len(pts)
                    pts.append(p)
                    real.append(True)
                cur = idx[nid]
                if prev is not None and prev != cur:
                    a, b = pts[prev], pts[cur]
                    m = int(np.hypot(*(b - a)) // step)
                    last = prev
                    for k in range(1, m + 1):
                        pts.append(a + (b - a) * k / (m + 1))
                        real.append(False)
                        edges.append((last, len(pts) - 1, w["id"]))
                        last = len(pts) - 1
                    edges.append((last, cur, w["id"]))
                prev = cur
        self.pts = np.array(pts)
        self.real = np.array(real)
        self.edges = np.array(edges, dtype=np.int64)
        d = self.pts[self.edges[:, 1]] - self.pts[self.edges[:, 0]]
        self.elen = np.hypot(*d.T)
        self.mid = (self.pts[self.edges[:, 0]] + self.pts[self.edges[:, 1]]) / 2
        self.ang = np.arctan2(d[:, 1], d[:, 0])
        self.way_tags = {w["id"]: w.get("tags", {}) for w in self.ways}


def _axis(ang, w):
    return np.column_stack([w * np.cos(2 * ang), w * np.sin(2 * ang)])


def _headings(p):
    d = np.roll(p, -1, axis=0) - np.roll(p, 1, axis=0)
    return np.arctan2(d[:, 1], d[:, 0])


def register(tpl, net, length, rots=None, scales=(0.97, 1.0, 1.03), cell=12.0, sigma=18.0, keep=4, near=2500.0):
    """Best similarity transforms (z, w, mean distance) of outline `tpl` onto the network.

    `near` limits how far (m) the outline centre may lie from the network origin,
    which is the published coordinate of the circuit.
    """
    base = resample(tpl - tpl.mean(0), 900) * (length / loop_length(tpl))
    lo, hi = net.mid.min(0), net.mid.max(0)
    shape = ((hi - lo) / cell).astype(int) + 2
    n = [int(2 ** np.ceil(np.log2(s))) for s in shape]
    # One orientation-selective layer per 45 degrees, so dense street grids do not match everything.
    nb = 4
    layer = np.round((net.ang % np.pi) / (np.pi / nb)).astype(int) % nb
    grids = []
    for b in range(nb):
        g = np.zeros(n)
        ij = ((net.mid[layer == b] - lo) / cell).astype(int)
        g[ij[:, 0], ij[:, 1]] = 1
        g = gaussian_filter(g, sigma / cell, mode="constant")
        grids.append(np.fft.rfft2(np.minimum(g / (g[g > 0].mean() + 1e-9), 1.0) if g.any() else g))
    cands = []
    for rot in (np.arange(0, 360, 3) if rots is None else rots):
        for sc in scales:
            z = sc * np.exp(1j * np.radians(rot))
            q = apply_sim(base, z, 0)
            lb = np.round((_headings(q) % np.pi) / (np.pi / nb)).astype(int) % nb
            off = q.min(0)
            score = 0
            ij = ((q - off) / cell).astype(int)
            if (ij.max(0) >= n).any():
                continue
            for b in range(nb):
                t = np.zeros(n)
                np.add.at(t, (ij[lb == b, 0], ij[lb == b, 1]), 1)
                score = score + grids[b] * np.conj(np.fft.rfft2(t))
            s = np.fft.irfft2(score, n)
            half = (q.max(0) - off) / 2
            cx = lo[0] + np.arange(n[0]) * cell + half[0]
            cy = lo[1] + np.arange(n[1]) * cell + half[1]
            s[np.hypot(cx[:, None], cy[None, :]) > near] = -1
            k = np.unravel_index(np.argmax(s), s.shape)
            cands.append((s[k] / len(q), z, complex(*(lo + np.array(k) * cell - off))))
    cands.sort(key=lambda c: -c[0])
    out = []
    for c in cands[:keep * 12]:
        r = refine(base, net, c[1], c[2])
        if all(abs(r[1] - o[1]) > 25 or abs(r[0] - o[0]) > 0.01 for o in out):
            out.append(r)
    out.sort(key=lambda r: r[2])
    return base, out[:keep]


def refine(base, net, z, w, it=40):
    """One-way ICP (outline to network) on position + undirected heading, trimmed."""
    for i in range(it):
        wt = 40.0 if i < it // 2 else 20.0
        q = apply_sim(base, z, w)
        tree = _tree(net, wt)
        d, j = tree.query(np.column_stack([q, _axis(_headings(q), wt)]))
        ok = d <= max(np.percentile(d, 80), 1e-6)
        # slide along the edge: use the foot of the perpendicular, not the edge midpoint
        m, a = net.mid[j], net.ang[j]
        u = np.column_stack([np.cos(a), np.sin(a)])
        t = np.clip(((q - m) * u).sum(1), -net.elen[j] / 2, net.elen[j] / 2)
        foot = m + u * t[:, None]
        z, w = similarity(base[ok], foot[ok])
    # Score = distance plus heading disagreement (40 m per ~29 degrees), capped at 40 m,
    # so that a street grid that merely lies close by does not win.
    q = apply_sim(base, z, w)
    d = _tree(net, 40.0).query(np.column_stack([q, _axis(_headings(q), 40.0)]))[0]
    return z, w, float(np.minimum(d, 40).mean()), float((d < 15).mean())


def _tree(net, wt):
    cache = net.__dict__.setdefault("_trees", {})
    if wt not in cache:
        cache[wt] = cKDTree(np.column_stack([net.mid, _axis(net.ang, wt)]))
    return cache[wt]


def trace(tpl_xy, net, every=150.0, tol=30.0, soft=9.0, minor_cost=1.6):
    """Follow the network along the placed outline tpl_xy (loop, in racing order).

    Returns (points, from_osm flags, way ids used in order).
    """
    L = loop_length(tpl_xy)
    dense = resample(tpl_xy, int(L / 3))
    tree = cKDTree(dense)
    dn = tree.query(net.pts)[0]
    a, b, wid = net.edges.T
    dm = (dn[a] + dn[b]) / 2
    # heading agreement between the edge and the nearest piece of outline
    hd = _headings(dense)[tree.query(net.mid)[1]]
    mis = np.abs(np.sin(net.ang - hd))
    minor = np.array([net.way_tags[w].get("highway") in MINOR for w in wid])
    cost = net.elen * (1 + (dm / soft) ** 2 + 3 * mis ** 2) * np.where(minor, minor_cost, 1.0)
    use = dm < tol * 1.6
    N = len(net.pts)
    G = coo_matrix((np.r_[cost[use], cost[use]], (np.r_[a[use], b[use]], np.r_[b[use], a[use]])), shape=(N, N)).tocsr()
    # duplicates would be summed by tocsr; two ways never share the same split edge, so that is harmless
    edge_way = {}
    for i in np.flatnonzero(use):
        edge_way[(a[i], b[i])] = edge_way[(b[i], a[i])] = wid[i]
    # One waypoint per `every` metres: the sample in each window that sits best on the
    # network (distance + heading). Windows without any good sample get none.
    m = max(8, int(L / every))
    sub = 12
    cand = resample(tpl_xy, m * sub)
    hc = _headings(cand)
    ui = np.flatnonzero(use)
    snaps, at = [], []
    e_tree = cKDTree(net.mid[ui]) if len(ui) else None
    for i in range(m):
        best = (tol, -1, i * sub)
        for t in range(i * sub, i * sub + sub):
            near = ui[e_tree.query_ball_point(cand[t], tol)] if e_tree is not None else []
            if len(near):
                sc = np.hypot(*(net.mid[near] - cand[t]).T) + 40 * np.abs(np.sin(net.ang[near] - hc[t])) + 6 * minor[near]
                k = int(np.argmin(sc))
                if sc[k] < best[0]:
                    best = (sc[k], int(a[near[k]]), t)
        snaps.append(best[1])
        at.append(best[2] / sub)
    pts, flags, ways = [], [], []
    good = [i for i in range(m) if snaps[i] >= 0]
    if len(good) < 2:
        return tpl_xy, np.zeros(len(tpl_xy), bool), []
    s_step = L / m
    for gi, i in enumerate(good):
        j = good[(gi + 1) % len(good)]
        gap = ((at[j] - at[i]) % m) or m
        dist, pred = dijkstra(G, indices=snaps[i], return_predecessors=True, limit=gap * s_step * 12)
        ok = np.isfinite(dist[snaps[j]])
        path = []
        if ok:
            k = snaps[j]
            while k != snaps[i]:
                path.append(k)
                k = pred[k]
            path = path[::-1]
            pl = np.hypot(*np.diff(net.pts[[snaps[i]] + path], axis=0).T).sum()
            ok = pl < gap * s_step * 1.45 + 60
        if ok:
            prev = snaps[i]
            pts.append(net.pts[prev]); flags.append(bool(net.real[prev]) * 2 + 1)
            for k in path[:-1]:
                pts.append(net.pts[k]); flags.append(bool(net.real[k]) * 2 + 1)
                w = edge_way.get((prev, k))
                if w is not None and (not ways or ways[-1] != w):
                    ways.append(int(w))
                prev = k
        else:
            pts.append(net.pts[snaps[i]]); flags.append(1)
            n0 = int(round(at[i] * len(dense) / m)); n1 = n0 + int(round(gap * len(dense) / m))
            for k in range(n0 + 8, n1 - 7, 5):
                pts.append(dense[k % len(dense)]); flags.append(0)
    pts, flags = np.array(pts), np.array(flags)
    # remove out-and-back spurs created where a waypoint snapped onto a side branch
    keep = list(range(len(pts)))
    changed = True
    while changed:
        changed = False
        for t in range(len(keep)):
            p0, p2 = keep[t - 1], keep[(t + 1) % len(keep)]
            if np.hypot(*(pts[p0] - pts[p2])) < 0.05:
                for x in sorted({t, (t + 1) % len(keep)}, reverse=True):
                    keep.pop(x)
                changed = True
                break
    pts, flags = pts[keep], flags[keep]
    # OSM share by length, then keep only true OSM vertices (plus outline fill)
    seg = np.hypot(*(np.roll(pts, -1, axis=0) - pts).T)
    share = float(seg[flags > 0].sum() / seg.sum())
    k = (flags == 3) | (flags == 0)
    return despike(pts[k]), share, ways


def despike(p, angle=100.0, near=45.0):
    """Drop vertices where the line doubles back over a short distance.

    These are artefacts of hopping between parallel carriageways or onto a side road.
    Real hairpins survive because OSM draws them with several vertices.
    """
    p = np.asarray(p)
    while len(p) > 8:
        d0, d1 = p - np.roll(p, 1, axis=0), np.roll(p, -1, axis=0) - p
        l0, l1 = np.hypot(*d0.T), np.hypot(*d1.T)
        turn = np.degrees(np.arccos(np.clip((d0 * d1).sum(1) / np.maximum(l0 * l1, 1e-9), -1, 1)))
        bad = (turn > angle) & (np.minimum(l0, l1) < near)
        if not bad.any():
            return p
        p = np.delete(p, int(np.argmax(np.where(bad, turn, 0))), axis=0)
    return p


def chain_ways(osm, ids, origin):
    """Join OSM ways that share end nodes into one closed loop.

    The order of `ids` does not matter. The loop starts along the first way in its
    drawn direction, which for oneway=yes raceways is the racing direction.
    """
    ways = {e["id"]: e for e in osm["elements"] if e["type"] == "way" and e["id"] in set(ids)}
    missing = [i for i in ids if i not in ways]
    if missing:
        raise ValueError(f"ways not in OSM extract: {missing}")
    todo = list(ids)
    first = ways[todo.pop(0)]
    nodes, geo = list(first["nodes"]), list(first["geometry"])
    while todo:
        for i in todo:
            n, g = ways[i]["nodes"], ways[i]["geometry"]
            if n[0] == nodes[-1]:
                nodes += n[1:]; geo += g[1:]
                break
            if n[-1] == nodes[-1]:
                nodes += n[::-1][1:]; geo += g[::-1][1:]
                break
        else:
            raise ValueError(f"chain breaks at node {nodes[-1]}; unused ways {todo}")
        todo.remove(i)
    if nodes[0] != nodes[-1]:
        raise ValueError(f"loop is open: {nodes[0]} .. {nodes[-1]}")
    return to_xy([(p["lon"], p["lat"]) for p in geo], origin)


def snap(tpl_xy, net, tol=22.0, rounds=6):
    """Slide a registered outline sideways onto the OSM road centreline.

    At every 4 m the sideways offset to the nearest road with the same heading is
    measured. The offsets are smoothed along the lap before they are applied, so the
    result keeps the clean corner shapes of the outline and cannot pick up kinks
    from junctions. Stretches without a matching road keep the neighbouring offset.

    Returns (loop, share of the lap that lies on a matching road, mean residual there).
    """
    p = resample(tpl_xy, max(200, int(loop_length(tpl_xy) / 4)))
    tree = _tree(net, 40.0)

    def match(p, limit):
        h = _headings(p)
        d, j = tree.query(np.column_stack([p, _axis(h, 40.0)]), k=6)
        nrm = np.column_stack([-np.sin(h), np.cos(h)])
        # signed sideways offset to the best of the six nearest candidates
        off = np.einsum("nki,ni->nk", net.mid[j] - p[:, None], nrm)
        mis = np.abs(np.sin(net.ang[j] - h[:, None]))
        bad = (np.hypot(*np.moveaxis(net.mid[j] - p[:, None], 2, 0)) > limit) | (mis > 0.35)
        cost = np.where(bad, np.inf, np.abs(off) + 20 * mis)
        k = cost.argmin(1)
        r = np.arange(len(p))
        return nrm, off[r, k], np.isfinite(cost[r, k])

    for i in range(rounds):
        limit = tol if i < rounds // 2 else tol * 0.6
        sig = (90 if i < 2 else 45 if i < 4 else 25) / 4.0
        nrm, off, ok = match(p, limit)
        w = gaussian_filter(ok.astype(float), sig, mode="wrap")
        s = gaussian_filter(np.where(ok, off, 0.0), sig, mode="wrap") / np.maximum(w, 0.15)
        p = resample(p + nrm * s[:, None], len(p))
    nrm, off, ok = match(p, 12.0)
    return p, float(ok.mean()), float(np.abs(off[ok]).mean()) if ok.any() else float("nan")
