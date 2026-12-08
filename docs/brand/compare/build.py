"""Build the comparison page: JPEGs and crops from the screenshots, content into the template."""
import json, os, re, sys
from PIL import Image
D = os.path.dirname(os.path.abspath(__file__))
OUT = D + '/page'
os.makedirs(OUT + '/img', exist_ok=True)
ch = json.load(open(D + '/choice.json'))
tiles = json.load(open(D + '/tiles.json')) if os.path.exists(D + '/tiles.json') else None

def jpg(name, q=82):
    src = f'{D}/{name}.png'
    if not os.path.exists(src): return None
    Image.open(src).convert('RGB').save(f'{OUT}/img/{name}.jpg', quality=q, optimize=True, progressive=True)
    return f'img/{name}.jpg'

def crop(name, box, out):
    src = f'{D}/{name}.png'
    if not os.path.exists(src): return None
    Image.open(src).convert('RGB').crop(box).save(f'{OUT}/img/{out}.png', optimize=True)
    return f'img/{out}.png'

for n in ['prod-overview', 'prod-ac', 'prod-unrest', 'prod-cable', 'same-overview', 'same-ac', 'same-unrest', 'same-cable', 'bb-overview', 'bb-ac', 'bb-unrest', 'bb-cable']:
    jpg(n)
have = lambda n: os.path.exists(f'{OUT}/img/{n}.jpg')
P = lambda v: f'img/same-{v}.jpg' if have('same-' + v) else f'img/prod-{v}.jpg'
cap = json.load(open(D + '/captions.json'))

VIEWS = [
    {'name': 'Whole Earth', 'p': P('overview'), 'b': 'img/bb-overview.jpg', **cap['overview']},
    {'name': 'Military aircraft', 'p': P('ac'), 'b': 'img/bb-ac.jpg', **cap['ac']},
    {'name': 'Clash card', 'p': P('unrest'), 'b': 'img/bb-unrest.jpg', **cap['unrest']},
    {'name': 'Cable', 'p': P('cable'), 'b': 'img/bb-cable.jpg', **cap['cable']},
    {'name': 'Production as it opens', 'p': 'img/prod-overview.jpg', 'b': 'img/bb-overview.jpg', **cap['asopens']},
]
CLOSE = [
    {'k': 'p', 't': 'Production', 'src': crop('same-ac' if os.path.exists(D + '/same-ac.png') else 'prod-ac', tuple(cap['crop_p']), 'close-prod'), 'alt': 'Production right column with the aircraft card', 'txt': cap['close_p']},
    {'k': 'b', 't': 'Backbone, solid graphite', 'src': crop('bb-ac', tuple(cap['crop_b']), 'close-bb'), 'alt': 'Backbone right column with the aircraft card', 'txt': cap['close_b']},
]
html = open(OUT + '/template.html').read()
for k, v in {'VIEWS': VIEWS, 'DIFF': cap['diff'], 'CLOSE': CLOSE, 'COST': cap['cost'], 'QS': cap['qs'], 'FOOT': cap['foot']}.items():
    html = html.replace(f'__{k}__', json.dumps(v, ensure_ascii=False))
open(OUT + '/index.html', 'w').write(html)
print('ok', sum(os.path.getsize(f'{OUT}/img/{f}') for f in os.listdir(OUT + '/img')) // 1024, 'KB of pictures')
