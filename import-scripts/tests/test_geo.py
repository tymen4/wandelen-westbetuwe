import sys
import os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from geo import haversine_km

GELDERMALSEN_STATION = (51.8826, 5.2715)
UTRECHT_CS = (52.0894, 5.1100)
AMSTERDAM_CS = (52.3791, 4.9003)


def test_haversine_known_distance_geldermalsen_utrecht():
    # Geldermalsen station to Utrecht CS is ~25 km as the crow flies
    d = haversine_km(GELDERMALSEN_STATION, UTRECHT_CS)
    assert 23.0 < d < 27.0, f"expected ~25 km, got {d}"


def test_haversine_known_distance_geldermalsen_amsterdam():
    # Geldermalsen station to Amsterdam CS is ~60 km as the crow flies
    d = haversine_km(GELDERMALSEN_STATION, AMSTERDAM_CS)
    assert 57.0 < d < 63.0, f"expected ~60 km, got {d}"


def test_haversine_zero_distance():
    assert haversine_km(GELDERMALSEN_STATION, GELDERMALSEN_STATION) < 0.001
