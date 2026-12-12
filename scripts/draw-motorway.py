#!/usr/bin/env python3
"""draw-motorway.py - data/signs/motorway.png (0.22.3): the motorway entry, drawn after the user's picture (green, 11.12.2026)
in the frame of the user's other signs (110 px, white outline, rounded corners).

  python scripts/draw-motorway.py data/signs/motorway.png data/signs/crossing.png <comparison.png>
"""
import sys
from PIL import Image, ImageDraw
S = 4; N = 110 * S
im = Image.new('RGBA', (N, N), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
s = lambda v: int(round(v * S))
WHITE = (245, 247, 251, 255); GREEN = (18, 105, 45, 255)
d.rounded_rectangle([s(2), s(2), s(108), s(108)], radius=s(11), fill=WHITE)          # the white outline (as the user's signs)
d.rounded_rectangle([s(5.5), s(5.5), s(104.5), s(104.5)], radius=s(8), fill=GREEN)
# the user's picture (1250 px, the sign 70-1190) mapped onto 110 px
P = lambda x, y: (s(2 + (x - 70) * 106 / 1120), s(2 + (y - 70) * 106 / 1120))
poly = lambda pts: d.polygon([P(x, y) for x, y in pts], fill=WHITE)
poly([(540, 147), (607, 147), (600, 485), (458, 485)])            # the carriageways beyond the bridge
poly([(648, 147), (715, 147), (806, 485), (665, 485)])
poly([(177, 512), (1078, 512), (1078, 578), (177, 578)])          # the bridge deck
poly([(266, 578), (330, 578), (330, 685), (266, 685)])            # its legs
poly([(923, 578), (987, 578), (987, 685), (923, 685)])
poly([(425, 605), (583, 605), (555, 1108), (300, 1108)])          # the carriageways in front
poly([(670, 605), (830, 605), (950, 1108), (700, 1108)])
out = im.resize((110, 110), Image.LANCZOS)
# the transparency from the outer edge only: inside the sign every pixel is opaque (the user's picture had see-through blotches)
m = Image.new('L', (N, N), 0); ImageDraw.Draw(m).rounded_rectangle([s(2), s(2), s(108), s(108)], radius=s(11), fill=255)
m = m.resize((110, 110), Image.LANCZOS)
m = m.point(lambda v: 255 if v >= 250 else v)
out.putalpha(m)
out.save(sys.argv[1])
big = Image.new('RGB', (480, 240), (40, 40, 40))
ref = Image.open(sys.argv[2]).convert('RGBA')
for i, x in enumerate([out, ref]):
    b = x.resize((220, 220), Image.LANCZOS); big.paste(b, (10 + i * 240, 10), b)
big.save(sys.argv[3])
