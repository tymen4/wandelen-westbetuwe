from network_build import build, classify, encode, meters, simplify


def way(tags, pts):
    return ({"highway": "path", **tags}, pts)


def test_classify_drops_private_and_keeps_public_paths():
    assert classify({"highway": "path"}) == 0
    assert classify({"highway": "path", "surface": "asphalt"}) == 1
    assert classify({"highway": "track", "tracktype": "grade1"}) == 1
    assert classify({"highway": "residential"}) == 2
    assert classify({"highway": "tertiary"}) == 3
    assert classify({"highway": "path", "access": "private"}) is None
    assert classify({"highway": "path", "access": "private", "foot": "yes"}) == 0
    assert classify({"highway": "cycleway", "foot": "no"}) is None
    assert classify({"highway": "service", "service": "driveway"}) is None
    assert classify({"highway": "secondary"}) is None
    assert classify({"highway": "secondary", "sidewalk": "both"}) == 3
    assert classify({"highway": "motorway"}) is None


def test_build_splits_at_junctions_and_drops_islands():
    a, b, c, d = (51.88, 5.28), (51.881, 5.28), (51.882, 5.28), (51.881, 5.281)
    far1, far2 = (51.95, 5.4), (51.9501, 5.4)
    nodes, edges = build([way({}, [a, b, c]), way({}, [b, d]), way({}, [far1, far2])])
    assert far1 not in nodes and far2 not in nodes
    assert set(nodes) == {a, b, c, d}
    assert len(edges) == 3


def test_build_splits_long_edges():
    a, b = (51.88, 5.28), (51.89, 5.28)   # c. 1,1 km recht
    nodes, edges = build([way({}, [a, b])])
    assert len(edges) >= 6
    for _, _, _, pts in edges:
        assert sum(meters(p, q) for p, q in zip(pts, pts[1:])) <= 200


def test_build_ignores_ways_you_may_not_walk():
    a, b, c = (51.88, 5.28), (51.881, 5.28), (51.882, 5.28)
    nodes, edges = build([way({}, [a, b]), way({"access": "private"}, [b, c])])
    assert c not in nodes


def test_simplify_keeps_corners():
    pts = [(51.88, 5.28), (51.8805, 5.28), (51.881, 5.28), (51.881, 5.281)]
    assert simplify(pts, 4) == [pts[0], pts[2], pts[3]]


def test_encode_roundtrip():
    a, m, b = (51.88, 5.28), (51.8805, 5.2803), (51.881, 5.28)
    nodes, edges = build([way({}, [a, m, b])])
    flat_nodes, flat_edges = encode(nodes, edges)
    assert flat_nodes[:2] == [5188000, 528000]
    assert flat_edges[:4] == [0, 1, 0, 1]
    assert flat_edges[4:6] == [50, 30]
