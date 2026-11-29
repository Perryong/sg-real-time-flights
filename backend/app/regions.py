"""Fixed regional queries backed by the same airport catalogue as the map."""
import json
from pathlib import Path


_catalogue = Path(__file__).resolve().parents[2] / 'data/malaysia/airports.json'
MALAYSIA_AIRPORTS = {
    'my-' + airport['id']: airport for airport in json.loads(_catalogue.read_text())
}
REGIONS = {
    'singapore': (1.3644, 103.9915, 500),
    'tokyo': (35.5494, 139.7798, 200),
    **{key: (airport['lat'], airport['lon'], 200) for key, airport in MALAYSIA_AIRPORTS.items()},
}
