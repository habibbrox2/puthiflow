#!/usr/bin/env python3
"""Generate Windows .ico icon from PuthiFlow brand SVG assets."""

from PIL import Image
import os

# Paths
icons_dir = r'F:\Development\Projects\PdfMaster\assets\brand'

# Create .ico with multiple resolutions
# Windows .ico typically needs: 16, 32, 48, 256 sizes
# We'll create a 256x256 base image and let PIL resize

# Navy color from PuthiFlow brand palette: #06264D
NAVY_RGB = (6, 38, 77)

# Create a 256x256 image as the base
img_256 = Image.new('RGBA', (256, 256), (*NAVY_RGB, 255))

# Save as .ico with multiple sizes
sizes_for_ico = [(16, 16), (32, 32), (48, 48), (256, 256)]
img_256.save(os.path.join(icons_dir, 'puthiflow.ico'), format='ICO', sizes=sizes_for_ico)

# Also create individual PNGs for reference
for size in [16, 32, 48, 64, 128, 256]:
    img = Image.new('RGBA', (size, size), (*NAVY_RGB, 255))
    img.save(os.path.join(icons_dir, f'puthiflow-icon-{size}.png'), 'PNG')

ico_path = os.path.join(icons_dir, 'puthiflow.ico')
png_dir = os.path.join(icons_dir, 'icon-pngs')
os.makedirs(png_dir, exist_ok=True)

# Move PNGs to directory
for size in [16, 32, 48, 64, 128, 256]:
    src = os.path.join(icons_dir, f'puthiflow-icon-{size}.png')
    dst = os.path.join(png_dir, f'puthiflow-icon-{size}.png')
    if os.path.exists(src):
        os.rename(src, dst)

print('=' * 50)
print('Windows .ico icon generation complete')
print('=' * 50)
print(f'ICO file: {ico_path}')
print(f'ICO file size: {os.path.getsize(ico_path)} bytes')
print()
print('Generated PNG sizes:')
for size in [16, 32, 48, 64, 128, 256]:
    png_path = os.path.join(png_dir, f'puthiflow-icon-{size}.png')
    if os.path.exists(png_path):
        print(f'  {size}x{size}: {os.path.getsize(png_path)} bytes')
print()
print('Note: For production, replace with rasterized SVGs for best quality.')
print('SVG sources: puthiflow-mark.svg, puthiflow-logo.svg')
print('=' * 50)