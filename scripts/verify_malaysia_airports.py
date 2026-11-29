"""Check the Malaysia airport catalogue against the audited November 2026 inventory."""

import json
import re
from pathlib import Path

CATALOGUE = Path(__file__).resolve().parents[1] / "data" / "malaysia" / "airports.json"

# CAAM AD 1.3, AD 4.1, and GEN 2.4 in AIP AMDT 04/26.
# See data/malaysia/SOURCES.md for exclusions and the code for Jeroco.
REGIONS = {
    "Peninsular Malaysia": (
        """
        WMAB WMAE WMAH WMAJ WMAN WMAP WMAU WMAV WMAZ WMBA WMBF WMBI WMBT
        WMGK WMKA WMKB WMKC WMKD WMKE WMKI WMKJ WMKK WMKL WMKM WMKN WMKP WMPA WMPR WMSA
        """,
        (1.2, 6.8, 99, 105),
    ),
    "Sarawak": (
        """
        WBGA WBGB WBGC WBGD WBGF WBGG WBGI WBGJ WBGK WBGL WBGM
        WBGP WBGQ WBGR WBGS WBGW WBGZ WBMU WBTM
        """,
        (0.8, 5, 109, 116),
    ),
    "Sabah": (
        "MY-0016 WBKA WBKD WBKE WBKG WBKK WBKM WBKN WBKP WBKS WBKT WBKU WBKW",
        (4, 7.5, 115, 119.5),
    ),
    "Labuan": ("WBKL", (5.2, 5.4, 115.1, 115.4)),
}


def main():
    airports = json.loads(CATALOGUE.read_text(encoding="utf-8"))
    expected = {
        code.lower(): (region, bounds)
        for region, (codes, bounds) in REGIONS.items()
        for code in codes.split()
    }
    ids = [airport["id"] for airport in airports]
    missing = expected.keys() - set(ids)
    extra = set(ids) - expected.keys()
    assert not missing and not extra, f"Missing {sorted(missing)}, unexpected {sorted(extra)}"
    assert ids == sorted(set(ids)), "Airport IDs must be unique and sorted"

    for airport in airports:
        assert set(airport) == {"id", "name", "icao", "iata", "lat", "lon"}, airport
        airport_id = airport["id"]
        icao = airport["icao"]
        iata = airport["iata"]
        assert re.fullmatch(r"[a-z][a-z0-9]*(?:-[a-z0-9]+)*", airport_id), airport_id
        assert icao == (None if airport_id == "my-0016" else airport_id.upper()), airport
        assert iata is None or re.fullmatch(r"[A-Z]{3}", iata), airport
        assert isinstance(airport["name"], str) and airport["name"].strip(), airport
        assert type(airport["lat"]) in (float, int) and type(airport["lon"]) in (float, int), airport
        region, (south, north, west, east) = expected[airport_id]
        assert south < airport["lat"] < north and west < airport["lon"] < east, (region, airport)

    for field in ("icao", "iata"):
        codes = [airport[field] for airport in airports if airport[field] is not None]
        assert len(codes) == len(set(codes)), f"Duplicate {field.upper()} code"

    points = {(airport["lat"], airport["lon"]) for airport in airports}
    assert len(points) == len(airports), "Duplicate coordinates"
    by_id = {airport["id"]: airport for airport in airports}
    assert by_id["wmkk"]["iata"] == "KUL"
    assert (by_id["wbga"]["iata"], by_id["wbgl"]["iata"]) == ("LKH", "LBP")
    assert by_id["wbga"]["lon"] < 115 < by_id["wbgl"]["lon"]
    print(f"Verified {len(airports)} airports against the reconciled CAAM inventory")


if __name__ == "__main__":
    main()
