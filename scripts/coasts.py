"""Generate the torus sample grid from Natural Earth 1:50m, release 5.1.1.
Input is ne_50m_admin_0_countries.geojson (EPSG:4326) from natural-earth-vector.
Run with Python 3, numpy and Pillow. Only the union of all land is used.
"""
from pathlib import Path
import base64
import json
import math
import sys
from PIL import Image, ImageDraw
import numpy as np

width, height, scale = 512, 256, 8
land = Image.new('L', (width*scale,height*scale))
pen = ImageDraw.Draw(land)
def project(coord):
    return ((coord[0]+180)/360 * width*scale, (1-math.sin(math.radians(coord[1]))) / 2 * height*scale)
for f in json.loads(Path(sys.argv[1]).read_text())['features']:
    shape = f['geometry']
    for poly in ([shape['coordinates']] if shape['type']=='Polygon' else shape['coordinates']):
        pen.polygon([project(xy) for xy in poly[0]], fill=1)
mask = np.asarray(land).reshape(height,scale,width,scale).mean(axis=(1,3)) >= .4
payload = base64.b64encode(np.packbits(mask,bitorder='little').tobytes()).decode()
Path('public/overview-land.js').write_text(f"""// Natural Earth 1:50m 5.1.1 land union, public domain. See scripts/coasts.py.
// Equal-area chart, row major with the low bit first in each byte.
export const LAND_WIDTH = {width}, LAND_HEIGHT = {height};
export const LAND_BITS = '{payload}';
""")
