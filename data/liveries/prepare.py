"""Turns the livery sheets in `sheets/` into the textures the game loads.

All the sheets use one template, so `islands.png` (white where the car's
bodywork is) works for every team. Everything else on a sheet, such as the
backdrop photos and the maker's marks, is replaced with plain carbon.

Run from the project folder:  python data/liveries/prepare.py
Needs Pillow, numpy and scipy.
"""
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

HERE = Path(__file__).parent
OUT = HERE.parents[1] / "src" / "livery" / "sheets"
TEAMS = ["mercedes", "ferrari", "redbull", "mclaren", "racingbulls", "alpine", "haas", "audi", "williams", "astonmartin", "cadillac"]
CARBON = (18, 19, 21)
# Colour is carried this far past each island, so its edge stays clean when the texture is shrunk.
BLEED = 10
# The outline is a few pixels generous, so trim it before carrying colour outwards.
TRIM = 5
# The template has no artwork for the chassis side between the cockpit and the sidepod. Each entry is a plain square, by its
# corner, filled with the commonest colour of the paint next to it: left, top, right, bottom. `unwrap.ts` uses the squares.
SWATCHES = {
    (280, 1680): (872, 950, 880, 1005),  # car's right, upper half
    (380, 1680): (1168, 950, 1176, 1005),  # car's left, upper half
    (480, 1680): (760, 1115, 840, 1180),  # car's right, lower half
    (580, 1680): (1208, 1115, 1288, 1180),  # car's left, lower half
}
SWATCH_SIZE = 40
# Outer edge of the strip beside the cockpit opening: how far down the page, then how far across. Past it, some sheets have
# smears of colour, so the plain colour of the chassis side carries on instead. `unwrap.ts` has the same table (TUB_OUTER).
STRIP = [(690, 890), (710, 878), (730, 865), (750, 848), (770, 844), (790, 846), (810, 853), (850, 861), (885, 867), (895, 879), (1015, 879), (1030, 880), (1050, 862), (1100, 859)]
STRIP_MARGIN = 14


def commonest(pixels):
    """Average of the pixels in the fullest bin, so a mix of two paints gives one of them and not mud."""
    flat = pixels.reshape(-1, 3).astype(int)
    bins = (flat // 40) @ (1, 10, 100)
    return flat[bins == np.bincount(bins).argmax()].mean(axis=0)


def main():
    island = np.asarray(Image.open(HERE / "islands.png").convert("L")) > 127
    island = ndimage.binary_erosion(island, iterations=TRIM, border_value=1)
    distance, nearest = ndimage.distance_transform_edt(~island, return_indices=True)
    outside = distance > TRIM + BLEED
    OUT.mkdir(parents=True, exist_ok=True)
    for team in TEAMS:
        sheet = np.asarray(Image.open(HERE / "sheets" / f"{team}.webp").convert("RGB"))
        if sheet.shape[:2] != island.shape:
            raise SystemExit(f"{team}: the sheet is {sheet.shape[1]}x{sheet.shape[0]}, but the template is {island.shape[1]}x{island.shape[0]}")
        clean = sheet[tuple(nearest)]
        clean[outside] = CARBON
        for (x, y), (left, top, right, bottom) in SWATCHES.items():
            clean[y : y + SWATCH_SIZE, x : x + SWATCH_SIZE] = commonest(sheet[top:bottom, left:right])
        for y in range(STRIP[0][0], STRIP[-1][0] + 1):
            edge = round(np.interp(y, *zip(*STRIP)))
            if y < 875:
                # Behind the seat the paint can differ from the chassis side, so carry on in the colour that is there.
                near = slice(max(690, y - 20), y + 20)
                right, left = commonest(sheet[near, edge : edge + 16]), commonest(sheet[near, 2032 - edge : 2048 - edge])
            else:
                right, left = clean[1700, 300], clean[1700, 400]
            clean[y, edge - STRIP_MARGIN : edge] = right
            clean[y, 2048 - edge : 2048 - edge + STRIP_MARGIN] = left
        target = OUT / f"{team}.webp"
        Image.fromarray(clean).save(target, quality=90, method=6)
        print(f"{team:12} {target.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
