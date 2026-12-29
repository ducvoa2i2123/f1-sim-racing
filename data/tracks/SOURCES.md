# Track data: sources, licences and known gaps

79 circuits: all 78 that have hosted a Formula 1 World Championship Grand Prix up to the end of 2026, plus the Hanoi
Street Circuit, which never held a race. 70 are marked `geographic` and 9 `scaled_outline`. No circuit is missing.
One layout is included per circuit, normally the last one Formula 1 used.

This is not legal advice. Have the licence points checked before a commercial release.

## What a game release has to do

1. **Show this credit** in the credits screen or on a page linked from it:

   > Track data © OpenStreetMap contributors, available under the Open Database License (openstreetmap.org/copyright).
   > Track outlines from f1-circuits-svg by julesr0y, CC BY 4.0 (github.com/julesr0y/f1-circuits-svg), modified.
   > Track centrelines from f1-circuits, © 2019-2025 Tomislav Bacinger, MIT License.
   > Track widths from racetrack-database, TUM Institute of Automotive Technology, LGPL-3.0 (github.com/TUMFTM/racetrack-database).

2. **Ship the MIT licence text** (below) with the game.
3. **Keep the OpenStreetMap-based files open.** ODbL is share-alike for databases: if the game is released with these
   circuit files, or with improved versions of them, those files must be offered to the public under ODbL. This applies to
   the track data, not to the game's code, art or physics.
4. **Widths are LGPL-3.0**, a licence written for software, so its effect on data is unclear. They sit in their own
   `widths` block. `build_tracks.py --no-widths` leaves them out.
5. **Names are not covered.** "Formula 1", "F1", "Grand Prix" event names, circuit names and logos may be trademarks.
   None of these licences gives permission to use them.

## Sources

| Source | Used for | Licence |
|---|---|---|
| [bacinger/f1-circuits](https://github.com/bacinger/f1-circuits), commit `fda4a2f` | 37 centrelines | MIT |
| [OpenStreetMap](https://www.openstreetmap.org/copyright), Overpass extracts of December 2026; Hanoi as of March 2020 | Hanoi, 34 other centrelines, position checks | ODbL 1.0 |
| [julesr0y/f1-circuits-svg](https://github.com/julesr0y/f1-circuits-svg), commit `0996346` | which roads old circuits used, 5 outlines, 26 start lines | CC BY 4.0 |
| [TUMFTM/racetrack-database](https://github.com/TUMFTM/racetrack-database), commit `e59595d` | widths of 20 circuits | LGPL-3.0 |
| USGS topographic map, Riverside East, 1967 | Riverside | Public domain |
| [USGS aerial photo, 19 June 1983](https://commons.wikimedia.org/wiki/File:Caesars_Palace_Grand_Prix_circuit_aerial_photo_1983-06-19.jpg) | Caesars Palace | Public domain |
| [Phoenix route map](https://commons.wikimedia.org/wiki/File:Phoenix_Grand_Prix_Route_-_1991.svg) and [Monsanto map](https://commons.wikimedia.org/wiki/File:Circuit_Monsanto.png), Wikimedia Commons | street names, start line; shape used to find the Monsanto roads | Public domain |
| Wikipedia, [List of Formula One circuits](https://en.wikipedia.org/w/index.php?title=List_of_Formula_One_circuits&oldid=1390260464) and circuit articles | facts only: years, lengths, turns, direction | CC BY-SA 4.0 (no text copied) |

Each circuit file names its own source, object ids and method.

Two provenance points to know about:

- The bacinger README says its first data came from a public Google My Maps map. The author licenses it as MIT, but whether
  the original map allowed that could not be checked. If this matters, those 37 circuits could be redrawn from OpenStreetMap.
- julesr0y lists OpenStreetMap among its sources, so treat its outlines as needing the OpenStreetMap credit too.

Formula 1's own Hanoi map was used only to check the result. Nothing from it is in this folder.

## Hanoi

The lap is OpenStreetMap way 761985295, version 2, drawn on 16 March 2020 just after construction. Length 5,613 m, against
5,607 m from Formula 1 and 5,613 m from Wikipedia.

- Laid over Formula 1's published 23-turn map, the line is 7 m away on average and 31 m at most. That map is a drawing, so
  part of the difference is the map's.
- The curves give 20 separate arcs in exactly the order of the map's 23 turns; T2-T3, T7-T8 and T11-T12 are one arc each.
  They are listed under `corners`.
- The long run from T9 to T11, through the T10 kink, is 1.5 km.
- 95 % of the lap lies within 15 m of a street on today's OpenStreetMap.

Not confirmed: the start line (read off the map's arrows, about ±60 m), and the exact shape at T4, T8, T11-T12 and T13, where
no street exists today. Those four places rest on the 2020 mapping and the Formula 1 map. No width data was found.

### Around the circuit

`surroundings/hanoi.json` holds the buildings, lakes, parks and roads near the circuit, from OpenStreetMap on 29 December 2026
(ODbL 1.0, so point 3 above covers it too). It shows the city as mapped today, not in 2020. 26 small buildings within 13 m of
the track are listed separately under `on_track`. `scripts/hanoi_surroundings.py` holds the query and makes the file.

The game does not use this folder's T11 to T12 hairpin as it stands. `src/track/hanoi.ts` replaces it with the shape on
Formula 1's official map, which runs about 22 m further out.

## Around the 22 circuits of 2026

`surroundings/<id>.json` holds the same for the 22 circuits on the calendar as it was announced in March 2026, and also woods,
sand, car parks, grandstands, link roads and the sea. All of it is from OpenStreetMap in December 2026 (ODbL 1.0, so point 3
above covers these files too). `scripts/fetch_surroundings.py` asks for it and `scripts/build_surroundings.py` makes the files.

- They reach 500 m past the circuit. Water that reaches the edge is stretched to the horizon, which is not its real shape.
- Buildings closer than 8.5 m to the middle of a street circuit's road are left out (13 m on other circuits).
- Grandstands were turned into a front and a back edge, so that the seats can face the road.
- Pit lanes in `src/track/circuit.ts` (side, entry and exit) were read from the same download. Melbourne, Shanghai and Las Vegas
  have none on the map; there the side comes from where the pit building stands.
- Sepang, which joined the season later in the year, is not among them.

`calendar.json` is a summary of the circuit files for the game's Tracks page, made by `scripts/build_calendar.py`. Turn counts for
Melbourne (14) and Spa (19) follow Formula 1 there, and not the article the other facts come from. Turn numbers in the game
were matched to Formula 1's by hand for 19 circuits. At Miami, Madrid and Baku they are counted from the shape of the road, and
some may be one off.

The game does not use Monaco's hairpin as it stands in this folder. The map draws it as a point, and `src/track/circuit.ts` puts a
loop there instead.

## Outside 3 % of the official length

| Circuit | Error | Likely reason |
|---|---|---|
| Riverside | -4.9 % | Digitised from a 1967 map that supports about 5.0 km. Turn 9 was rebuilt in 1969 and is uncertain. |
| Zolder | -3.4 % | Not established. The outline matches today's track to about 1 m where both exist. |
| Dallas | -3.4 % | Park roads rebuilt after 1984; corners may be cut. |

AVUS, Caesars Palace, Sebring and Zeltweg were scaled or cut to the official length, so their small error proves nothing.

## Weaker circuits

**Not the layout Formula 1 raced** (`is_last_f1_layout: false`): Brands Hatch, Bugatti (Le Mans) and Mont-Tremblant use
today's track, because the older version was only found as a stylised drawing.

**`scaled_outline`**, partly or wholly from a published outline placed on the real map:

| Circuit | Why |
|---|---|
| Sebring, Zeltweg | Airfield courses. Most of Sebring's 1959 roads are gone (31 % still match); Zeltweg was marked out on a runway. |
| Dallas, Nivelles, Long Beach | Roads rebuilt or track demolished; 75-80 % of the lap still has a road under it. |
| Estoril, Indianapolis, Jarama, Kyalami | Track exists, but some corners of the Formula 1 layout were rebuilt. |

**`geographic`, with an inferred part:**

- AVUS: the south hairpin is a plain half circle placed where the lap reaches 8,300 m. The banked north curve is gone.
- Caesars Palace: read off an aerial photo; parked cars hide part of the southern leg. Position good to about 100 m.
- Phoenix: pinned to real streets, but the loop at turns 5 to 8 no longer exists and follows an outline.
- Riverside: reading error about 10 m.
- Jacarepaguá: demolished for the 2016 Olympic Park, so its published line could not be checked against today's map.
- Old road circuits (Reims, Rouen, Pescara, Bremgarten, Charade, Porto and others) follow today's roads, which may have been
  widened or realigned since.

**North-up** was checked against OpenStreetMap for all circuits except Jacarepaguá (published coordinates, not checkable) and
Riverside (taken from the map sheet). The match is weakest for Sebring, Zeltweg and Dallas, where little of the original
surface is left.

**Start line** is known for 28 circuits. It is `null` for the other 51; there the first point is arbitrary.
**Elevation and banking** are not included for any circuit. **Turn counts** differ between sources for several circuits; the
Wikipedia list value is used and differences are noted in `turns_note`.

## File format

`circuits/<id>.json`: `centerline_m` is a closed loop of [x, y] in metres, x east, y north, about 5 m apart (10 m for
Pescara). The first point is not repeated, and the order is the driving direction. `origin_lonlat` is the position of [0, 0].
Corners tighter than 6.5 m radius were rounded, because map data often draws a street corner as a single point.

## Rebuilding

Needs Python 3.12 with numpy and scipy. With `DL` as an empty download folder:

    git clone https://github.com/bacinger/f1-circuits            DL/bacinger/repo   (checkout fda4a2f)
    git clone https://github.com/julesr0y/f1-circuits-svg        DL/julesr0y/repo   (checkout 0996346)
    git clone https://github.com/TUMFTM/racetrack-database       DL/tumftm/repo     (checkout e59595d)
    python -I scripts/fetch_wikipedia.py DL/wiki
    python -I scripts/fetch_osm.py DL/julesr0y/repo/circuits.json DL/osm/area
    python -I scripts/fetch_hanoi.py DL/osm/hist/attic_2020-03-20.json
    python -I scripts/build_tracks.py DL
    python -I scripts/preview.py
    python -I scripts/verify_tracks.py DL

`fetch_osm.py` and `fetch_wikipedia.py` get the current data, so a rebuild can differ slightly. `register_outlines.py` finds
where each outline lies on the map; its result is stored in `placements.json` and only needs repeating for new circuits.

## MIT licence (bacinger/f1-circuits)

    Copyright (c) 2019-2025 Tomislav Bacinger

    Permission is hereby granted, free of charge, to any person obtaining a copy
    of this software and associated documentation files (the "Software"), to deal
    in the Software without restriction, including without limitation the rights
    to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
    copies of the Software, and to permit persons to whom the Software is
    furnished to do so, subject to the following conditions:

    The above copyright notice and this permission notice shall be included in all
    copies or substantial portions of the Software.

    THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
    IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
    FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
    AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
    LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
    OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
    SOFTWARE.
