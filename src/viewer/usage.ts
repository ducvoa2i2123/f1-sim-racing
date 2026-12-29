import { DEPTH } from '../session/weather';
import type { Lap, Pace } from '../session/pace';
import { COMPOUNDS } from '../tyres/compounds';
import type { Used } from '../tyres/tread';
import { createChart, readLine, type Line } from './chart';
import { STATES } from './states';
import type { Answer, Ask } from './usage.worker';

/** Laps each tyre gets to do. A race at Hanoi would have been 55. */
const LAPS = 45;
/** Laps a second while it plays. */
const PACE = 4;
const TRACKS = [
  { id: 'dry', name: 'Dry', where: 'On a dry track', water: DEPTH.dry },
  { id: 'damp', name: 'Damp', where: 'On a damp track', water: 0.15 },
  { id: 'light', name: 'Light rain', where: 'In light rain', water: DEPTH.light },
  { id: 'heavy', name: 'Heavy rain', where: 'In heavy rain', water: DEPTH.heavy },
];
/** Colour alone does not tell red from green for everyone, so the rain tyres have broken lines. */
const DASH: Record<string, string | undefined> = { intermediate: '9 5', wet: '2 5' };

export const clock = (seconds: number) => {
  const tenths = Math.round(seconds * 10);
  return `${Math.floor(tenths / 600)}:${String(Math.floor(tenths / 10) % 60).padStart(2, '0')}.${tenths % 10}`;
};
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

/**
 * Sends the same car round Hanoi on each of the five tyres, and plays it back lap by lap.
 * `cards` are where each tyre's figures go, and `look` makes the pictures of them match.
 */
export function createUsage(bar: HTMLElement, cards: HTMLElement[], charts: HTMLElement, look: (used: Used[], lap: number) => void) {
  bar.innerHTML = `
    <fieldset><legend>Track</legend>${TRACKS.map((t, i) => `<label><input type="radio" name="track" value="${t.id}"${i ? '' : ' checked'} />${t.name}</label>`).join('')}</fieldset>
    <div class="laps"><button type="button">Run ${LAPS} laps</button><label>Lap <input type="range" min="0" max="${LAPS}" step="1" value="0" /><output>0</output></label></div>
    <p class="verdict" role="status">Driving the laps…</p>`;
  const play = bar.querySelector('button')!;
  const slider = bar.querySelector<HTMLInputElement>('[type=range]')!;
  const output = bar.querySelector('output')!;
  const verdict = bar.querySelector<HTMLElement>('.verdict')!;
  charts.innerHTML = `
    <figure><figcaption><h2>Lap time as the tyres wear</h2><p>The same car on each tyre, from new until the rubber is gone.</p></figcaption></figure>
    <figure><figcaption><h2>The right tyre for the water</h2><p>Lap time on new, warm tyres, by how much water is on the road.</p></figcaption></figure>`;
  const [wearing, watering] = charts.querySelectorAll('figure');

  let track = TRACKS[0];
  let lap = 0;
  let playing = false;
  const stints = new Map<string, Lap[][]>();
  const wearChart = createChart(wearing, 'Lap time by lap for each tyre', (x) => {
    setPlaying(false);
    go(x);
  });
  const waterChart = createChart(watering, 'Lap time by depth of water for each tyre');

  const live = cards.map((card) => {
    card.className = 'live';
    card.innerHTML = '<p class="state"></p><p class="time"></p><div class="left"><span>Tread left</span><b></b><i><i></i></i></div><div><span>Rubber</span><b></b></div><div><span>Tread lasts</span><b></b></div>';
    const [left, heat, life] = card.querySelectorAll('b');
    return { state: card.querySelector<HTMLElement>('.state')!, time: card.querySelector<HTMLElement>('.time')!, left, bar: card.querySelector<HTMLElement>('i i')!, heat, life };
  });

  /** Everything that changes with the lap. */
  const show = () => {
    const all = stints.get(track.id);
    const whole = Math.round(lap);
    slider.value = output.value = String(whole);
    if (!all) return;
    // Between two laps the rubber is somewhere between, so that it wears smoothly.
    look(all.map((laps) => {
      const at = Math.min(lap, laps.length);
      const [a, b] = [laps[Math.floor(at) - 1], laps[Math.min(laps.length, Math.ceil(at)) - 1]];
      const read = (key: 'worn' | 'grained' | 'blistered') => mix(a?.[key] ?? 0, b?.[key] ?? 0, at % 1);
      return { worn: read('worn'), grained: read('grained'), blistered: read('blistered') };
    }), lap);
    const best = Math.min(...all.map((laps) => laps[whole - 1]?.time ?? Infinity));
    all.forEach((laps, i) => {
      const { state, time, left, bar: fill, heat, life } = live[i];
      const now = laps[whole - 1];
      const gone = whole > laps.length;
      const last = laps[Math.min(whole, laps.length) - 1];
      const { words, mood } = gone ? { words: `Worn through after ${laps.length} laps`, mood: 'bad' } : now ? STATES[now.state] : { words: 'New', mood: 'good' };
      state.textContent = words;
      state.dataset.mood = mood;
      const gap = now ? now.time - best : 0;
      time.textContent = now ? clock(now.time) : '–';
      const note = document.createElement('span');
      note.textContent = !now ? '' : gap < 0.05 ? 'Quickest' : `+${gap.toFixed(1)} s`;
      time.append(note);
      const share = 1 - (last?.worn ?? 0);
      left.textContent = `${Math.round(share * 100)}%`;
      fill.style.transform = `scaleX(${share})`;
      heat.textContent = last ? `${Math.round(last.core)} °C` : '–';
      const good = laps.findIndex((l) => l.worn > 0.66);
      life.textContent = good < 0 ? `over ${LAPS} laps` : `${good} laps`;
    });
    wearChart.mark(whole || null);
  };
  const go = (to: number) => {
    lap = to;
    show();
  };

  /** Says in words which tyre to be on. */
  const judge = (all: Lap[][]) => {
    const name = (i: number) => COMPOUNDS[i].name.toLowerCase();
    const second = all.map((laps, i) => ({ i, time: laps[1].time })).sort((a, b) => a.time - b.time);
    const [first, next] = second;
    if (COMPOUNDS[first.i].tread !== 'slick') return `${track.where}, the ${name(first.i)} is the quickest, ${(next.time - first.time).toFixed(1)} s a lap ahead of the ${name(next.i)}.`;
    const runs: { i: number; to: number }[] = [];
    for (let n = 0; n < LAPS; n++) {
      const times = all.map((laps) => laps[n]?.time ?? Infinity);
      const i = times.indexOf(Math.min(...times));
      if (runs.at(-1)?.i === i) runs.at(-1)!.to = n + 1;
      else runs.push({ i, to: n + 1 });
    }
    return `${track.where}, the ${runs.map(({ i, to }, k) => (k === runs.length - 1 ? `${name(i)} after that` : `${name(i)} ${k ? '' : 'is quickest '}up to lap ${to}`)).join(', then the ')}.`;
  };

  const drawWear = (all: Lap[][]) => {
    const least = Math.min(...all.flatMap((laps) => laps.map((l) => l.time)));
    const from = Math.floor(least / 2) * 2;
    const to = from + 16;
    wearChart.set({
      lines: all.map((laps, i): Line => ({ name: COMPOUNDS[i].name, colour: COMPOUNDS[i].colour, dash: DASH[COMPOUNDS[i].id], points: laps.map((l, k) => [k + 1, l.time]), ends: true })),
      x: [1, LAPS], y: [from, to], xTicks: [1, 10, 20, 30, 40], yTicks: [0, 4, 8, 12, 16].map((d) => from + d), steps: Array.from({ length: LAPS }, (_, k) => k + 1),
      xName: 'Lap', showX: (x) => (x === 1 ? 'Lap 1' : String(x)), showY: clock, title: (x) => `Lap ${x}`,
    });
  };
  const drawWater = (pace: Pace, depths: number[]) => {
    const lines = COMPOUNDS.map((c, i): Line => ({ name: c.name, colour: c.colour, dash: DASH[c.id], points: depths.map((d, k) => [d, pace[i][k]]) }));
    const DEEPEST = 2.5;
    const steps = Array.from({ length: 51 }, (_, k) => k / 20);
    // Where each kind of tyre is the best one, read from the lines themselves.
    const strip: { from: number; to: number; colour: string; name: string }[] = [];
    for (let d = 0; d <= DEEPEST + 1e-9; d += 0.01) {
      const times = lines.map((l) => readLine(l, Math.min(d, DEEPEST))!);
      const c = COMPOUNDS[times.indexOf(Math.min(...times))];
      const name = c.tread === 'slick' ? 'Dry' : c.name;
      if (strip.at(-1)?.name === name) strip.at(-1)!.to = Math.min(d, DEEPEST);
      else {
        if (strip.length) strip.at(-1)!.to = d;
        strip.push({ from: d, to: d, colour: c.colour, name });
      }
    }
    waterChart.set({
      lines, strip, steps, x: [0, DEEPEST], y: [100, 132], xTicks: [0, 0.5, 1, 1.5, 2, 2.5], yTicks: [100, 108, 116, 124, 132],
      xName: 'Water', showX: (x) => `${+x.toFixed(2)} mm`, showY: clock, title: (x) => (x ? `${+x.toFixed(2)} mm of water` : 'Dry road'),
    });
  };

  const asked = new Set<string>();
  const ask = (t: (typeof TRACKS)[number]) => {
    if (asked.has(t.id)) return;
    asked.add(t.id);
    const worker = new Worker(new URL('./usage.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<Answer>) => {
      worker.terminate();
      stints.set(t.id, data.stints);
      if (data.pace) drawWater(data.pace, data.depths);
      if (t === track) choose(t);
      // The others can come in their own time, once there is something to look at.
      for (const other of TRACKS) ask(other);
    };
    worker.onerror = () => {
      worker.terminate();
      verdict.textContent = 'The laps did not run. Reload the page to try again.';
    };
    worker.postMessage({ water: t.water, laps: LAPS, pace: t === TRACKS[0] } satisfies Ask);
  };
  const choose = (t: (typeof TRACKS)[number]) => {
    track = t;
    waterChart.mark(t.water);
    const all = stints.get(t.id);
    if (!all) {
      verdict.textContent = 'Driving the laps…';
      return;
    }
    drawWear(all);
    verdict.textContent = judge(all);
    show();
  };
  for (const input of bar.querySelectorAll<HTMLInputElement>('[name=track]')) input.addEventListener('change', () => choose(TRACKS.find((t) => t.id === input.value)!));

  let before = 0;
  const step = (now: number) => {
    if (!playing) return;
    const seconds = Math.min(0.1, (now - before) / 1000);
    before = now;
    go(Math.min(LAPS, lap + seconds * PACE));
    if (lap >= LAPS) setPlaying(false);
    else requestAnimationFrame(step);
  };
  const setPlaying = (on: boolean) => {
    if (on === playing) return;
    playing = on;
    play.textContent = on ? 'Pause' : lap >= LAPS ? 'Run again' : lap ? 'Carry on' : `Run ${LAPS} laps`;
    if (!on) return;
    if (lap >= LAPS) lap = 0;
    before = performance.now();
    requestAnimationFrame(step);
  };
  play.addEventListener('click', () => setPlaying(!playing));
  slider.addEventListener('input', () => {
    setPlaying(false);
    go(Number(slider.value));
  });
  ask(TRACKS[0]);
  show();
}
