"""Shared geometry helpers for the track dataset (numpy + scipy only).

Conventions: a "loop" is an (N,2) float array of an implicitly closed polyline
(first point is NOT repeated at the end), in metres, x = east, y = north.
"""
import json
import math
import re

import numpy as np
from scipy.spatial import cKDTree

A, E2 = 6378137.0, 6.69437999014e-3  # WGS84


def load_json(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


# ---------------------------------------------------------------- projection
def metres_per_degree(lat0):
    """Ellipsoidal metres per degree of longitude and latitude at lat0."""
    s = math.sin(math.radians(lat0))
    w = 1 - E2 * s * s
    m_lat = A * (1 - E2) / w ** 1.5 * math.pi / 180
    m_lon = A / math.sqrt(w) * math.cos(math.radians(lat0)) * math.pi / 180
    return m_lon, m_lat


def to_xy(lonlat, origin):
    """Local tangent-plane projection. Error is under 0.1 % for a 25 km circuit."""
    kx, ky = metres_per_degree(origin[1])
    p = np.asarray(lonlat, float)
    return np.column_stack([(p[:, 0] - origin[0]) * kx, (p[:, 1] - origin[1]) * ky])


def to_lonlat(xy, origin):
    kx, ky = metres_per_degree(origin[1])
    return np.column_stack([xy[:, 0] / kx + origin[0], xy[:, 1] / ky + origin[1]])


# --------------------------------------------------------------- loop basics
def open_loop(p, eps=0.01):
    """Drop consecutive duplicates and a repeated closing point."""
    p = np.asarray(p, float)
    keep = np.r_[True, np.hypot(*np.diff(p, axis=0).T) > eps]
    p = p[keep]
    while len(p) > 1 and np.hypot(*(p[0] - p[-1])) <= eps:
        p = p[:-1]
    return p


def seg_lengths(p):
    return np.hypot(*(np.roll(p, -1, axis=0) - p).T)


def loop_length(p):
    return float(seg_lengths(p).sum())


def signed_area(p):
    q = np.roll(p, -1, axis=0)
    return float((p[:, 0] * q[:, 1] - q[:, 0] * p[:, 1]).sum() / 2)


def turning_number(p):
    """Net number of anticlockwise revolutions of the heading (0 for a figure of eight)."""
    d = np.roll(p, -1, axis=0) - p
    h = np.arctan2(d[:, 1], d[:, 0])
    dh = np.roll(h, -1) - h
    return float(((dh + np.pi) % (2 * np.pi) - np.pi).sum() / (2 * np.pi))


def resample(p, n):
    """n points evenly spaced by arc length, starting at p[0]."""
    q = np.vstack([p, p[:1]])
    s = np.r_[0, np.cumsum(np.hypot(*np.diff(q, axis=0).T))]
    t = np.linspace(0, s[-1], n, endpoint=False)
    return np.column_stack([np.interp(t, s, q[:, 0]), np.interp(t, s, q[:, 1])])


def smooth_through(p, step=1.0):
    """Closed centripetal Catmull-Rom spline through every vertex of p.

    It passes through all source vertices, so it only rounds the facets between
    them. The centripetal form does not overshoot or loop next to long straights.
    """
    n = len(p)
    out = []
    for i in range(n):
        p0, p1, p2, p3 = p[i - 1], p[i], p[(i + 1) % n], p[(i + 2) % n]
        d01, d12, d23 = (max(np.hypot(*(b - a)) ** 0.5, 1e-6) for a, b in ((p0, p1), (p1, p2), (p2, p3)))
        t0, t1 = 0.0, d01
        t2 = t1 + d12
        t3 = t2 + d23
        m = max(2, int(np.hypot(*(p2 - p1)) / step))
        t = np.linspace(t1, t2, m, endpoint=False)[:, None]
        a1 = (t1 - t) / (t1 - t0) * p0 + (t - t0) / (t1 - t0) * p1
        a2 = (t2 - t) / (t2 - t1) * p1 + (t - t1) / (t2 - t1) * p2
        a3 = (t3 - t) / (t3 - t2) * p2 + (t - t2) / (t3 - t2) * p3
        b1 = (t2 - t) / (t2 - t0) * a1 + (t - t0) / (t2 - t0) * a2
        b2 = (t3 - t) / (t3 - t1) * a2 + (t - t1) / (t3 - t1) * a3
        out.append((t2 - t) / (t2 - t1) * b1 + (t - t1) / (t2 - t1) * b2)
    return np.vstack(out)


def trim_small_loops(p, longest=80.0):
    """Cut out places where the line crosses itself within `longest` metres (a corner overshoot)."""
    p = open_loop(p)
    for _ in range(50):  # every pass removes one loop
        n = len(p)
        d = np.roll(p, -1, axis=0) - p
        reach = int(longest / np.hypot(*d.T).mean())
        hit = None
        for k in range(2, reach):  # segment i against segment i + k, all i at once
            e, w = np.roll(d, -k, axis=0), np.roll(p, -k, axis=0) - p
            cr = d[:, 0] * e[:, 1] - d[:, 1] * e[:, 0]
            safe = np.where(np.abs(cr) < 1e-9, np.inf, cr)
            t = (w[:, 0] * e[:, 1] - w[:, 1] * e[:, 0]) / safe
            u = (w[:, 0] * d[:, 1] - w[:, 1] * d[:, 0]) / safe
            i = np.flatnonzero((np.abs(cr) >= 1e-9) & (t > 1e-6) & (t < 1 - 1e-6) & (u > 1e-6) & (u < 1 - 1e-6))
            if len(i):
                hit = int(i[0]), k, t[i[0]]
        if hit is None:
            return p
        i, k, t = hit
        q = np.roll(p, -i, axis=0)  # the largest loop found: replace its points by the crossing point
        p = open_loop(np.vstack([q[:1], q[0] + t * (q[1] - q[0]), q[k + 1:]]))
    raise ValueError("could not remove all small loops")


def soften(p, metres, step=1.0):
    """Gaussian smoothing along the lap, used to give drawn street corners a drivable radius."""
    n = int(loop_length(p) / step)
    q = resample(p, n)
    f = np.exp(-2 * (np.pi * np.fft.fftfreq(n, step) * metres) ** 2)[:, None]
    return np.fft.ifft(np.fft.fft(q, axis=0) * f, axis=0).real


def limit_radius(p, radius, reach=20.0, span=5.0):
    """Round corners that are tighter than `radius`; everything further than `reach` metres stays put.

    Needed where two roads meet at an acute angle: averaging alone leaves a needle there.
    """
    q = resample(p, int(loop_length(p)))
    k = int(span)
    for _ in range(4000):
        d = np.roll(q, -1, axis=0) - q
        h = np.arctan2(d[:, 1], d[:, 0])
        dh = (np.roll(h, -1) - h + np.pi) % (2 * np.pi) - np.pi
        turn = np.abs(np.convolve(np.r_[dh, dh[:k - 1]], np.ones(k), "valid"))
        tight = np.flatnonzero(turn > span / radius)
        if not len(tight):
            break
        near = np.zeros(len(q), bool)
        for i in range(-int(reach), int(reach) + k):
            near[(tight + i) % len(q)] = True
        q[near] += (0.25 * (np.roll(q, 1, axis=0) + np.roll(q, -1, axis=0) - 2 * q))[near]
        if _ % 20 == 19:
            q = resample(q, int(loop_length(q)))
    return q


def roll_to(p, xy):
    """Rotate the loop so that it starts exactly at the point of p nearest to xy."""
    q = np.roll(p, -1, axis=0)
    d = q - p
    t = np.clip(((xy - p) * d).sum(1) / np.maximum((d * d).sum(1), 1e-12), 0, 1)
    foot = p + t[:, None] * d
    i = int(np.argmin(np.hypot(*(foot - xy).T)))
    return open_loop(np.vstack([foot[i], np.roll(p, -(i + 1), axis=0)]))


def dist_to_loop(pts, loop, n=None):
    """Distance from each point to the (densified) loop."""
    dense = resample(loop, n or max(2000, int(loop_length(loop))))
    return cKDTree(dense).query(pts)[0]


# ------------------------------------------------------------------ fitting
def similarity(src, dst, fixed_scale=None):
    """Least-squares rotation + uniform scale + translation (no reflection)."""
    a, b = src - src.mean(0), dst - dst.mean(0)
    ca, cb = a[:, 0] + 1j * a[:, 1], b[:, 0] + 1j * b[:, 1]
    z = (np.conj(ca) * cb).sum() / (abs(ca) ** 2).sum()
    if fixed_scale is not None:
        z = z / abs(z) * fixed_scale
    ms, md = complex(*src.mean(0)), complex(*dst.mean(0))
    return z, md - z * ms


def apply_sim(p, z, w):
    c = (p[:, 0] + 1j * p[:, 1]) * z + w
    return np.column_stack([c.real, c.imag])


def _feat(p, weight):
    """(x, y, w*cos h, w*sin h): nearest neighbours must agree in heading as well."""
    d = np.roll(p, -1, axis=0) - np.roll(p, 1, axis=0)
    h = np.arctan2(d[:, 1], d[:, 0])
    return np.column_stack([p, weight * np.cos(h), weight * np.sin(h)])


def fit_loop(src, dst, n=512, icp=40):
    """Similarity transform (no reflection) that puts loop src on loop dst.

    Start: best cyclic shift for either point order, matched by arc length.
    Refine: two-way ICP on position + heading, so the fit cannot collapse onto a
    neighbouring stretch of track. Distances reported are two-way, in dst units.
    """
    d = resample(dst, n)
    cd = d[:, 0] + 1j * d[:, 1]
    starts = []
    for rev in (False, True):
        s = resample(src[::-1] if rev else src, n)
        cs = s[:, 0] + 1j * s[:, 1]
        corr = abs(np.fft.ifft(np.fft.fft(cd - cd.mean()) * np.conj(np.fft.fft(cs - cs.mean()))))
        for k in np.argsort(-corr)[:60:12]:
            z, w = similarity(s, np.roll(d, -k, axis=0))
            starts.append((np.hypot(*(apply_sim(s, z, w) - np.roll(d, -k, axis=0)).T).mean(), rev, z, w))
    starts.sort(key=lambda t: t[0])
    best = None
    dd = resample(dst, 1500)
    for _, rev, z, w in starts[:4]:
        s = resample(src[::-1] if rev else src, 1500)
        for it in range(icp):
            wt = 60.0 if it < icp // 2 else 25.0
            t = apply_sim(s, z, w)
            ft, fd = _feat(t, wt), _feat(dd, wt)
            e1, j1 = cKDTree(fd).query(ft)
            e2, j2 = cKDTree(ft).query(fd)
            aa, bb, ee = np.vstack([s, s[j2]]), np.vstack([dd[j1], dd]), np.r_[e1, e2]
            ok = ee <= np.percentile(ee, 90)
            z, w = similarity(aa[ok], bb[ok])
        t = apply_sim(s, z, w)
        both = np.r_[dist_to_loop(t, dst, 8000), dist_to_loop(dd, t, 8000)]
        if best is None or both.mean() < best["mean"]:
            best = dict(z=z, w=w, reversed=rev, mean=float(both.mean()), p95=float(np.percentile(both, 95)),
                        max=float(both.max()), rot_deg=math.degrees(np.angle(z)), scale=abs(z))
    return best


# ---------------------------------------------------------------- SVG paths
_TOK = re.compile(r"[A-Za-z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?")
_ARGS = dict(M=2, L=2, H=1, V=1, C=6, S=4, Q=4, T=2, Z=0)


def svg_path_points(d, per_curve=24):
    """Flatten an SVG path (M L H V C S Q T Z, either case) to subpaths of points.

    y is flipped so that up is positive.
    """
    tok = _TOK.findall(d)
    subs, cur, i, cmd = [], [], 0, None
    pos = np.zeros(2)
    start = np.zeros(2)
    ctrl = None
    while i < len(tok):
        if tok[i].isalpha():
            cmd = tok[i]
            i += 1
        up = cmd.upper()
        if up not in _ARGS:
            raise ValueError("unsupported SVG command " + cmd)
        k = _ARGS[up]
        v = [float(x) for x in tok[i:i + k]]
        i += k
        rel = pos if cmd.islower() else np.zeros(2)
        if up == "Z":
            pos = start
            ctrl = None
            continue
        if up == "H":
            new = np.array([v[0] + rel[0], pos[1]]); cur.append(new)
        elif up == "V":
            new = np.array([pos[0], v[0] + rel[1]]); cur.append(new)
        else:
            q = np.array(v).reshape(-1, 2) + rel
            new = q[-1]
            if up == "M":
                if cur:
                    subs.append(np.array(cur))
                cur = [new]
                start = new
                cmd = "l" if cmd == "m" else "L"
            elif up == "L":
                cur.append(new)
            else:
                t = np.linspace(0, 1, per_curve + 1)[1:, None]
                if up in "CS":
                    c1 = q[0] if up == "C" else (2 * pos - ctrl if ctrl is not None else pos)
                    c2 = q[-2]
                    pts = (1 - t) ** 3 * pos + 3 * (1 - t) ** 2 * t * c1 + 3 * (1 - t) * t ** 2 * c2 + t ** 3 * new
                    nxt = c2
                else:
                    c1 = q[0] if up == "Q" else (2 * pos - ctrl if ctrl is not None else pos)
                    pts = (1 - t) ** 2 * pos + 2 * (1 - t) * t * c1 + t ** 2 * new
                    nxt = c1
                cur.extend(pts)
                pos, ctrl = new, nxt
                continue
        pos, ctrl = new, None
    if cur:
        subs.append(np.array(cur))
    return [s * [1, -1] for s in subs]


def join_subpaths(subs):
    """Splice several closed subpaths into one lap.

    Suzuka is drawn as two closed loops that touch at the bridge. The second loop is
    inserted where it touches the first one, in the direction that crosses straight over.
    """
    subs = [open_loop(s, 1e-6) for s in subs]
    a = subs[0]
    for b in subs[1:]:
        d = np.hypot(*(a[:, None] - b[None]).transpose(2, 0, 1))
        i, j = np.unravel_index(np.argmin(d), d.shape)
        b = np.roll(b, -j, axis=0)
        inc = a[i] - a[i - 4]
        if (inc * (b[4] - b[0])).sum() < (inc * (b[-4] - b[0])).sum():
            b = np.roll(b[::-1], 1, axis=0)
        a = np.vstack([a[:i + 1], b, a[i + 1:]])
    return a


def svg_loop(path):
    """The track outline of a julesr0y 'minimal' SVG as a loop, y up, SVG units."""
    subs = [s for d in svg_paths(path) for s in svg_path_points(d)]
    return open_loop(join_subpaths(subs), eps=1e-6)


def svg_paths(path):
    with open(path, encoding="utf-8") as f:
        txt = f.read()
    return re.findall(r'<path[^>]*?\bd="([^"]+)"', txt)
