# F1 Sim Racing

The first pieces of the game: the car, rebuilt in 3D from `docs/reference/xray-car.webp`, the five tyres, modelled without branding from `docs/reference/tyres.webp`, the steering wheel, rebuilt from `docs/reference/steering-wheel.webp`, the 11 team liveries, taken from the sheets in `data/liveries/sheets/`, a set of circuit maps, and a race of all 22 cars at any of 23 circuits with a live map in the style of `docs/reference/driver-tracker.webp`.

## Run it

```
npm install
npm run dev
```

Open the address it prints. Drag to turn the car, scroll to zoom, and click a name to isolate that part. **Cockpit view** moves the camera to the driver's seat, where you can look round and zoom in on the wheel. Its screen shows a parked car on the tyres you picked. **Onboard view** shows what the driver sees, in the style of `docs/reference/onboard.webp`. **Open the wings** swings the flaps of both wings to where they are on a straight, and pressing it again shuts them. Painted cars have a driver, and the Driver list picks who it is and which helmet they wear. The row at the bottom picks a livery, or the see-through car, and one of the five tyres. The Teams link (`#teams`) shows all 11 cars; click one to open it in 3D (`#car/ferrari`). The Tyres link at the top (`#tyres`) simulates the five tyres. Pick a dry, damp, or rainy track and press **Run 45 laps**: the same car goes round Hanoi on each of them, and you see the rubber wear, the lap time, the temperature and how much tread is left. The slider goes to any lap, and the charts below compare all five. Drag any tyre to turn them all.

The **Tracks** page lists the 22 circuits of the 2026 season, as announced in March, and Hanoi. Choosing one starts a race there. The address does the same: `#monaco`, `#monaco/ham` for a driver or `#monaco/ferrari` for a team. The **Race** link goes back to the last one. Changing circuit reloads the page, which frees the graphics card's memory.

The race works the same everywhere. All 22 cars line up in qualifying order, the lights go out, and they race by themselves until you press **Restart**. The race uses the 2026 rules. Every car opens both wings on the marked straights (straight mode) and shuts them to brake. A car less than a second behind another at the yellow detection line, just before the last corner, has more electric power above 290 km/h for the next lap (overtake mode). The buttons at the top left change the camera. In the Cockpit and Onboard views, the steering wheel's screen shows the car's live speed, gear and tyres. Tyres wear out and make the car slower, so every few laps a car comes in for new ones. **Tyres** opens the weather and the tyres of the whole field: how much water is on the road, which tyre is quickest on it, how many cars are on each, and how worn and warm yours are. Press **Light rain** or **Heavy rain** to make it rain, and **Dry** to stop it; the road fills and dries over a lap or two, and the teams change tyres to suit. Choose a tyre in the list to call in the driver you follow for it. In the rain the 2026 rules for low grip hold: only the front wing opens, and nobody has overtake mode. **Pit stops** opens a live list of all 11 teams: who is coming in, each wheel, and the time. Choose a team to watch its box, or press **Bring ... in** to call in the driver you follow. **Map** makes the live map large and the 3D view small. On the map, drag to move, scroll to zoom, and click a car, or a name in the list of positions, to follow that car. On the map and in the times, purple is the fastest of the whole grid so far in the race, green is the driver's own best, and yellow is slower than that.

The race has sound, which browsers only allow once you have clicked the page or pressed a key. You hear the engines from where the camera is: from inside the car in the Cockpit and Onboard views, and flying past from the side of the road. Each of the five engine makers sounds a little different. The race engineer of the driver you follow comes on the radio when it is time for a stop. They say when to box and why, which tyres are going on, when to go, and what position the car came out in. The same words show at the top of the picture. The loudspeaker button opens the volumes for the engines and the engineer, and **M** turns all sound on or off.

## Where things are

| Path | What it holds |
|---|---|
| `src/car/` | The car. `buildCar()` in `index.ts` returns a three.js group with one named child per part. |
| `src/car/parts/` | The shapes, grouped as chassis, aero, sidepod, powertrain and wheels. |
| `src/steering/wheel.ts` | The steering wheel: its outlines and parts. `buildCar()` fits it and returns it as `steering`. Set `steering.wheel.rotation.z` to turn it; positive is left. |
| `src/steering/prints.ts` | The wheel's labels and dials. |
| `src/steering/screen.ts` | The wheel's screen: speed, gear, tyres, lap, position and the gap ahead. `steering.show(figures)` changes what it shows. |
| `src/steering/shapes.ts` | The tools that turn traced outlines into solid shapes. |
| `src/driver/` | The driver. `buildDriver(car)` in `index.ts` puts one in the car: helmet, HANS device, belts, overalls and gloves. `fit.ts` holds the seating position that all of them share. |
| `src/driver/helmets/` | The helmet textures the game loads, made by `data/helmets/prepare.py`. Do not edit them by hand. |
| `src/cockpit/` | The inside of the cockpit, the camera at the driver's eye (`onboard.ts`) and the look of its picture (`lens.ts`). |
| `data/helmets/` | The original helmet sheets, and the scripts that make the textures. `designs.py` paints the ten helmets that had no sheet, using the badges in `marks.py` and the tools in `paint.py`. After changing a helmet, run `prepare.py` with its name and then `grid.py`, which makes the small copies that the rival cars wear (`src/hanoi/rivals/helmets.webp`). |
| `src/car/parts/aero.ts` | The wings and floor. `setFlaps(car.parts, 0 to 1)` swings the flaps of both wings, whose hinges and travel are set here for every car. Pieces that move are made with `part.piece()`. |
| `src/car/frame.ts` | The reference picture's camera. `trace(px, py, x)` turns a pixel into metres. |
| `src/car/materials.ts` | The see-through look, the metals and the drawn lines. |
| `src/tyres/compounds.ts` | The five tyres: colours, descriptions and their 0 to 5 levels. The levels are game settings, not measurements. |
| `src/tyres/` | The tyre model, colour bands and tread patterns. `tread.ts` is the rubber, and how it looks as it wears: `wearTyre()` in `tyre.ts` sets how used a tyre is. |
| `src/viewer/usage.ts` | The simulation on the Tyres page. `usage.worker.ts` drives the laps away from the page, and `chart.ts` draws the charts. |
| `src/livery/teams.ts` | The 11 teams: drivers, card colours and paint finish. |
| `src/livery/unwrap.ts` | Where each piece of the car sits on a livery sheet. One mapping serves every team. |
| `src/livery/sheets/` | The textures the game loads, made by `data/liveries/prepare.py`. Do not edit them by hand. |
| `data/liveries/` | The original sheets, the mask of bodywork shapes (`islands.png`) and the script that cleans them. |
| `src/viewer/` | The page: camera, lighting, labels, and the Tyres view. `main.ts` opens the right page for each address. |
| `src/track/track.ts` | A circuit file turned into a smooth road, with its racing line. |
| `src/track/circuit.ts` | Every circuit: its width, the side its pits are on, its turn numbers, and what the land round it looks like (`SETTINGS`). `loadCircuit(id)` puts one together. |
| `src/track/derive.ts` | Works out what the maps do not say, from the shape of the road: straight mode zones, overtake lines, sectors, the speed trap and a pit lane that fits. Hanoi does not use it. |
| `src/viewer/tracks.ts` | The Tracks page. It reads `data/tracks/calendar.json`. |
| `src/track/hanoi.ts` | Hanoi's turns, sectors, straight mode zones, overtake lines and speed trap. All but the turns are our own choices, and so is the 12 m width. |
| `src/session/lap.ts` | How fast the car can go round, and how long that takes. The motor's power follows the formulas in the 2026 rules. |
| `src/session/grid.ts` | How quick each of the 22 drivers is, and qualifying. Their order of pace follows the 2026 championship table; the gaps are our own guess. |
| `src/session/race.ts` | How cars deal with each other: the start, following, the tow, overtaking and side by side. |
| `src/session/tyres.ts` | How the five tyres behave: heat, wear, grip, and water getting under them. The table at the top sets them apart, and says which figures come from Pirelli. In a race they wear `HURRY` (5.2) times faster than real ones, so that stops come every few laps. The Tyres page shows them at their real pace. |
| `src/session/pace.ts` | Drives one car by itself: a whole stint, or a table of lap times for every tyre and depth of water. Teams choose tyres from the table. |
| `src/session/weather.ts` | The rain, and the water it leaves on the road. |
| `src/session/pits.ts` | The pit lane, and the plan of each stop: when every nut, wheel and jack moves. The race, the crews and the list all read their timing from it. |
| `src/session/session.ts` | The running race: every car's position and times (`field`), and full telemetry for the one being followed (`car`). |
| `src/session/driver.ts` | The 22 drivers and their teams. |
| `src/session/gearbox.ts` | Which gear a car is in and how fast its engine turns, also on the grid and in the box. |
| `src/sound/engine.ts` | The sound of one engine, made from its revs and load with no recordings. `MAKERS` sets the five makers apart. |
| `src/sound/ears.ts` | Which eight engines you hear, and how loud, from which side and at what pitch, for each camera. |
| `src/sound/engineer.ts` | When the race engineer speaks, and what they say. `radio.ts` plays it through the sound of a car radio. |
| `src/sound/sound.ts` | Puts the sound together, and holds the volumes and the words on the page. |
| `data/radio/` | The engineers' lines (`lines.json`) and the script that records them. After changing a line, run `python data/radio/record.py`. It fills `src/sound/radio/`; do not edit that by hand. |
| `src/hanoi/` | The race page, for every circuit. It began with Hanoi, hence the name. `layout.ts` decides where walls, grass, gravel, stands and pits go. `distance.ts` holds the hills and the made-up town past the edge of the map, `bridge.ts` Suzuka's bridge and `boats.ts` the yachts. `page.ts` runs it, `world.ts` builds the 3D view and `cameras.ts` holds the five cameras. `brands.ts` draws the adverts and `adverts.ts` hangs them round the track. |
| `src/hanoi/rivals.ts` | The 21 cars that are not being followed, and the start lights. Two workers in `src/hanoi/rivals/` build lighter copies of the full car while the page loads. |
| `src/hanoi/pits/` | The boxes, the gear and the crews. `jobs.ts` says what each of the 20 people in a crew does at each moment. `human/` holds the person: `sculpt.ts` is the body, `person.ts` how it moves and `look.ts` what it wears. |
| `src/hanoi/stops.ts`, `src/hanoi/usage.ts` | The live lists: pit stops, and tyres with the weather. |
| `src/hanoi/rain.ts` | Falling rain and spray. `wet.ts` holds how wet everything is, for the road, the sky and the kerbs to show. |
| `src/tracker/` | The live map and telemetry panel. |
| `vite.config.ts` | Keeps styles out of the workers. Without it, the rival cars are missing from the built page. |
| `data/tracks/` | Circuit maps, and what stands round 23 of them in `surroundings/`. The scripts that made them are in `scripts/`. Sources and licences are in `SOURCES.md`. |

## Conventions

Units are metres. +X is the car's left, +Y is up, +Z is forward. The origin is on the ground midway between the axles.

On a circuit, east is +X and north is -Z. Distances along the lap start at the start line and follow the middle of the road. The 3D view and the map both read each car's place from the session, so they always agree. Do not work it out anywhere else.

## What is real about the circuits

Real, from maps: the shape of every road, the buildings and their heights where the map has them, streets, lakes, coasts, woods, gravel traps, car parks, most grandstands, and the side and ends of nearly every pit lane. 15 of the 22 have measured road widths; the other 7 use a usual width for that kind of circuit. Six of the measured ones are only 9 to 10 m wide (Suzuka, Montreal, Spa, Budapest, Zandvoort and Monza), and were widened to 10.5 m so that two cars fit side by side.

Worked out or made up: straight mode zones, overtake lines, sectors, the speed trap, the look of the pit buildings, the stands on circuits that only build them for the race, paint colours, yachts, and everything past the edge of the map. The ground is flat, because the maps have no heights: Eau Rouge does not climb and Zandvoort has no banking. The one exception is the bridge at Suzuka. It is always daytime, also at Singapore, Las Vegas, Lusail and Abu Dhabi.

To add a circuit, give it an entry in `SETTINGS` in `src/track/circuit.ts` and in the list below it, add its id to `ROUNDS` in `build_calendar.py` and to `CALENDAR` in `fetch_surroundings.py`, then run in `data/tracks/scripts/`:

```
python -I fetch_surroundings.py <folder for the downloads> <id>
python build_surroundings.py <the same folder> <id>
python -I build_calendar.py
```

## Changing a livery

Replace a sheet in `data/liveries/sheets/` with another 2048 x 2048 one that uses the same template, then run:

```
pip install pillow numpy scipy
python data/liveries/prepare.py
```

The Red Bull sheet in use is car 6. `redbull-no-number.webp` is the same livery with the number left blank. To use it, save it over `redbull.webp`.

The large Y shape at the bottom left of the template is not used, because this car has no matching part.

## Team names and sponsors

The liveries and the adverts round the track use real team names, driver names and sponsor marks. They were added for a private, non-commercial project. Remove or replace them before sharing or publishing the game. The adverts are in `src/hanoi/brands.ts`.

The livery sheets are other people's work. The marks on them read JT.26 / HouseOfCreations and MOVEMINT / MVPS. Ask the makers before sharing anything that contains them.

The 13 helmet designs in `data/helmets/sheets/` are other people's work too, and some carry conditions:

- Verstappen, Alonso and both Hamilton designs say "DO NOT USE EDIT OR SHARE IN FX RACER WITHOUT MY PERMISSION."
- Bottas says "Utzhui Warns. Don't edit or share in FX Racer without due permission".
- Other names on the sheets: TOKYO TANAKA, PHOENIX EDITORIAL, SF POWERED BY ZIO, MONOPOSTO CREATION FERRARI and BRANDON SEABER MOTORSPORT DESIGN.

Ten more, in `data/helmets/designs.py`, were painted for this project from photos of the real 2026 helmets: Piastri, Hadjar, Lindblad, Colapinto, Camara, Hulkenberg, Sainz, Albon, Stroll and Perez. No photo is stored or copied here, but the designs belong to the drivers and their artists, and the badges on them to the sponsors, so treat them like the rest before sharing. The photos show the left side and the front, so the backs and crowns are partly guesses. Camara's is his Formula 2 helmet, because his Haas one was not out yet.

The 11 plain helmets were drawn for this project, for any driver who has none of their own.

## The voices

The three race engineers were made on this computer with the [Kokoro](https://github.com/hexgrad/kokoro) speech model, which is free to use under the Apache 2.0 licence. They are nobody's real voice, and no real team radio was copied.

## Checking a change

In development, add `?ref=0.5` to the address to lay the reference picture over the model.
In the browser console, `audit()` reports size, triangle count, bad geometry and time per frame.
On the race page, `race.jump(3400)` moves the whole field along until the car you follow is 3,400 m into the lap, `race.run(20)` plays 20 seconds at once, `race.world.see('cockpit')` picks a camera and `race.world.cost()` reports time per frame.
