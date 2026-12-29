"""Rijgt losse stukken (wegen uit een OSM-relatie) aan tot één doorlopende lijn."""
from geo import haversine

GAP_M = 30.0


class StitchError(Exception):
    pass


def _append(path, seg):
    """Plakt seg achter path. Dubbel aansluitpunt wordt overgeslagen."""
    if path and haversine(path[-1], seg[0]) < 0.5:
        path.extend(seg[1:])
    else:
        path.extend(seg)


def stitch_ordered(segments, gap_m=GAP_M):
    """Rijgt de stukken in de gegeven volgorde. Elk stuk mag omgekeerd worden."""
    segs = [list(s) for s in segments if len(s) >= 2]
    if not segs:
        raise StitchError("geen stukken")
    if len(segs) == 1:
        return segs[0]
    first, second = segs[0], segs[1]
    # Kies de richting van het eerste stuk zo dat het einde aansluit op het tweede.
    d_end = min(haversine(first[-1], second[0]), haversine(first[-1], second[-1]))
    d_start = min(haversine(first[0], second[0]), haversine(first[0], second[-1]))
    path = list(first if d_end <= d_start else reversed(first))
    for seg in segs[1:]:
        d_a = haversine(path[-1], seg[0])
        d_b = haversine(path[-1], seg[-1])
        if min(d_a, d_b) > gap_m:
            raise StitchError(f"gat van {min(d_a, d_b):.0f} m")
        _append(path, seg if d_a <= d_b else list(reversed(seg)))
    return path


def stitch_greedy(segments, gap_m=GAP_M):
    """Rijgt de stukken zonder op de volgorde te vertrouwen: steeds het dichtstbijzijnde vrije stuk."""
    segs = [list(s) for s in segments if len(s) >= 2]
    if not segs:
        raise StitchError("geen stukken")
    path = list(segs[0])
    free = segs[1:]
    while free:
        best = None
        for i, seg in enumerate(free):
            for at_end, flip, d in (
                (True, False, haversine(path[-1], seg[0])),
                (True, True, haversine(path[-1], seg[-1])),
                (False, True, haversine(path[0], seg[0])),
                (False, False, haversine(path[0], seg[-1])),
            ):
                if best is None or d < best[0]:
                    best = (d, i, at_end, flip)
        d, i, at_end, flip = best
        if d > gap_m:
            raise StitchError(f"gat van {d:.0f} m, {len(free)} stukken over")
        seg = free.pop(i)
        if flip:
            seg = list(reversed(seg))
        if at_end:
            _append(path, seg)
        else:
            head = list(seg)
            _append(head, path)
            path = head
    return path


def stitch(segments, gap_m=GAP_M):
    """Eerst op volgorde, anders op nabijheid. Gooit StitchError als het niet sluitend te krijgen is."""
    try:
        return stitch_ordered(segments, gap_m)
    except StitchError:
        return stitch_greedy(segments, gap_m)
