"""Rekenfuncties op coördinaten. Punten zijn (lat, lng) in graden."""
import math

R = 6371000.0


def haversine(a, b):
    """Afstand in meters tussen twee punten."""
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 2 * R * math.asin(math.sqrt(h))


def line_length(line):
    return sum(haversine(line[i], line[i + 1]) for i in range(len(line) - 1))


def to_xy(p, lat0):
    """Lokale projectie in meters rond breedtegraad lat0."""
    return (math.radians(p[1]) * R * math.cos(math.radians(lat0)), math.radians(p[0]) * R)


def point_segment_distance(p, a, b):
    """Afstand in meters van punt p tot lijnstuk a-b."""
    lat0 = p[0]
    px, py = to_xy(p, lat0)
    ax, ay = to_xy(a, lat0)
    bx, by = to_xy(b, lat0)
    dx, dy = bx - ax, by - ay
    d2 = dx * dx + dy * dy
    t = 0.0 if d2 == 0 else max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / d2))
    return math.hypot(px - (ax + t * dx), py - (ay + t * dy))


def nearest_on_line(p, line):
    """Geeft (afstand in m, index van het lijnstuk, afstand langs de lijn in m)."""
    best = (float("inf"), 0, 0.0)
    along = 0.0
    lat0 = p[0]
    px, py = to_xy(p, lat0)
    for i in range(len(line) - 1):
        ax, ay = to_xy(line[i], lat0)
        bx, by = to_xy(line[i + 1], lat0)
        dx, dy = bx - ax, by - ay
        d2 = dx * dx + dy * dy
        t = 0.0 if d2 == 0 else max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / d2))
        d = math.hypot(px - (ax + t * dx), py - (ay + t * dy))
        seg = math.sqrt(d2)
        if d < best[0]:
            best = (d, i, along + t * seg)
        along += seg
    return best


def simplify(line, tolerance_m):
    """Douglas-Peucker, tolerantie in meters."""
    if len(line) < 3:
        return list(line)
    keep = [False] * len(line)
    keep[0] = keep[-1] = True
    stack = [(0, len(line) - 1)]
    while stack:
        i, j = stack.pop()
        worst, idx = 0.0, None
        for k in range(i + 1, j):
            d = point_segment_distance(line[k], line[i], line[j])
            if d > worst:
                worst, idx = d, k
        if idx is not None and worst > tolerance_m:
            keep[idx] = True
            stack.append((i, idx))
            stack.append((idx, j))
    return [p for p, k in zip(line, keep) if k]


def point_in_ring(p, ring):
    """Ray casting. ring is een gesloten lijst van (lat, lng)."""
    y, x = p
    inside = False
    for i in range(len(ring) - 1):
        y1, x1 = ring[i]
        y2, x2 = ring[i + 1]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            inside = not inside
    return inside
