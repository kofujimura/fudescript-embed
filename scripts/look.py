#!/usr/bin/env python3
"""python3 look.py photo.png picture.png [x y size] -> look.png
The same square of the photo (left) and the painting (right), enlarged, with rulers in
canvas pixels. The photo is scaled to the painting's size first."""
import sys
from PIL import Image, ImageDraw
photo, pic = sys.argv[1], sys.argv[2]
b = Image.open(pic).convert('RGB')
a = Image.open(photo).convert('RGB').resize(b.size, Image.LANCZOS)
x, y, s = map(int, sys.argv[3:6]) if len(sys.argv) > 5 else (0, 0, max(b.size))
out = Image.new('RGB', (1620, 830), 'white'); d = ImageDraw.Draw(out)
for i, im in enumerate((a, b)):
    left = i * 810 + 10
    out.paste(im.crop((x, y, x + s, y + s)).resize((800, 800), Image.LANCZOS), (left, 25))
    for k in range(9):
        d.text((left + k * 100 - (20 if k == 8 else 0), 2), str(round(x + s * k / 8)), fill='black')
        d.text((left + 3, 27 + k * 100 - (14 if k == 8 else 0)), str(round(y + s * k / 8)), fill='white', stroke_width=1, stroke_fill='black')
out.save('look.png')
print('look.png')
