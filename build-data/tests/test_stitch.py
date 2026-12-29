import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))

from geo import haversine, line_length, nearest_on_line, point_in_ring, simplify  # noqa: E402
from stitch import StitchError, stitch, stitch_greedy, stitch_ordered  # noqa: E402

A, B, C, D = (51.90, 5.20), (51.90, 5.21), (51.91, 5.21), (51.91, 5.20)


def test_haversine_one_degree_latitude():
    assert abs(haversine((51.0, 5.0), (52.0, 5.0)) - 111195) < 50


def test_ordered_flips_segments():
    line = stitch_ordered([[B, A], [B, C], [D, C]])
    assert line == [A, B, C, D]


def test_ordered_fails_on_gap():
    with pytest.raises(StitchError):
        stitch_ordered([[A, B], [C, D], [B, C]])


def test_greedy_ignores_member_order():
    line = stitch_greedy([[A, B], [C, D], [B, C]])
    assert line == [A, B, C, D]


def test_greedy_extends_at_start():
    line = stitch_greedy([[B, C], [C, D], [A, B]])
    assert line == [A, B, C, D]


def test_stitch_falls_back_to_greedy():
    assert stitch([[A, B], [C, D], [B, C]]) == [A, B, C, D]


def test_stitch_rejects_real_gap():
    far = [(52.5, 5.0), (52.6, 5.0)]
    with pytest.raises(StitchError):
        stitch([[A, B], far])


def test_loop_closes():
    line = stitch([[A, B], [B, C], [C, D], [D, A]])
    assert line[0] == line[-1] == A
    assert len(line) == 5


def test_way_walked_twice_stays_in_order():
    # Steeltje heen en terug, daarna verder
    line = stitch_ordered([[A, B], [B, C], [C, B], [B, A]])
    assert line == [A, B, C, B, A]


def test_nearest_on_line_gives_distance_along():
    line = [A, B, C]
    d, idx, along = nearest_on_line((51.905, 5.2101), line)
    assert idx == 1
    assert d < 10
    assert abs(along - (haversine(A, B) + haversine(B, (51.905, 5.21)))) < 5


def test_simplify_drops_collinear_point():
    mid = (51.90, 5.205)
    assert simplify([A, mid, B], 2) == [A, B]


def test_simplify_keeps_corner():
    assert simplify([A, B, C], 2) == [A, B, C]


def test_point_in_ring():
    ring = [A, B, C, D, A]
    assert point_in_ring((51.905, 5.205), ring)
    assert not point_in_ring((51.95, 5.205), ring)


def test_line_length_adds_up():
    assert abs(line_length([A, B, C]) - (haversine(A, B) + haversine(B, C))) < 0.01


def test_close_stem_walks_stem_back():
    from build import close_stem
    # Steel van S naar J, daarna een lus die weer bij J uitkomt
    stem = [(51.900 + i * 0.0005, 5.200) for i in range(6)]            # S .. J
    j = stem[-1]
    loop = [(j[0] + 0.001, 5.200), (j[0] + 0.001, 5.202), (j[0], 5.202),
            (j[0], 5.2015), (j[0], 5.201), (j[0], 5.2005), j]
    line = stem + loop
    closed = close_stem(line)
    assert closed[0] == closed[-1] == stem[0]
    assert len(closed) == len(line) + len(stem) - 1 or len(closed) == len(line) + len(stem)


def test_close_stem_leaves_real_line_alone():
    from build import close_stem
    line = [(51.90 + i * 0.001, 5.20) for i in range(12)]
    assert close_stem(line) == line
