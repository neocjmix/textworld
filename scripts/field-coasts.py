"""Generate two small coastline insets for field-notes.html.
Use ne_50m_admin_0_countries.geojson (Natural Earth 5.1.1, public domain)
with the same reprojection as coasts.py. Requires numpy and shapely 2.x.
"""
import json
from pathlib import Path
import sys
import numpy as np
from shapely import transform, segmentize
from shapely.geometry import shape, box, Polygon
from shapely.ops import unary_union


def chart(coords):
    x, y = coords.T
    return np.array([4096*(x+180)/360, 1024*(1-np.sin(np.deg2rad(y)))]).T


def parts(g):
    if isinstance(g, Polygon):
        if g.area > .20:
            yield g
    elif hasattr(g, 'geoms'):
        for member in g.geoms:
            yield from parts(member)


countries = [transform(shape(f['geometry']),chart).buffer(0)
             for f in json.loads(Path(sys.argv[1]).read_text())['features']]
out = []
for x,y in [(3488,416),(2080,288)]:
    frame = box(x-193,y-175,x+193,y+175)
    land = unary_union([c.intersection(frame) for c in countries if c.intersects(frame)])
    paths = []
    for piece in parts(land.simplify(.54)):
        for ring in [piece.exterior,*piece.interiors]:
            points = np.array(segmentize(ring,4).coords)[:-1]
            paths.append(np.round(points*10).astype(int).flatten().tolist())
    out.append(paths)
Path('public/field-coasts.js').write_text(
    '// Natural Earth 1:50m public domain, scripts/field-coasts.py. Units are tenths of a base tile.\n'
    + 'export const coastlines = ' + json.dumps(out,separators=(',',':')) + ';\n')
