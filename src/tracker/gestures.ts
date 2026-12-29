import type { CircuitMap } from './map';

/** Drag to slide the map, pinch or scroll to zoom, double-click to zoom in, and the same from the keyboard. A click on a car follows it. `circuit` goes in the address. */
export function listen(map: CircuitMap, circuit: string) {
  const { host } = map;
  const fingers = new Map<number, { x: number; y: number }>();
  let corner = { x: 0, y: 0 };
  let dragging = false;
  /** The press that has just ended moved the map, so it was not a click on a car. */
  let dragged = false;
  const place = (e: MouseEvent) => ({ x: e.clientX - corner.x, y: e.clientY - corner.y });
  const middle = () => {
    const all = [...fingers.values()];
    const [x, y] = [all.reduce((a, p) => a + p.x, 0) / all.length, all.reduce((a, p) => a + p.y, 0) / all.length];
    return { x, y, spread: Math.hypot(all[0].x - x, all[0].y - y) };
  };

  host.addEventListener('pointerdown', (e) => {
    if (e.button || host.tabIndex < 0) return;
    const box = host.getBoundingClientRect();
    corner = { x: box.left, y: box.top };
    fingers.set(e.pointerId, place(e));
    host.setPointerCapture(e.pointerId);
  });
  host.addEventListener('pointermove', (e) => {
    const last = fingers.get(e.pointerId);
    if (!last) {
      const box = host.getBoundingClientRect();
      host.classList.toggle('over', host.tabIndex >= 0 && map.carAt({ x: e.clientX - box.left, y: e.clientY - box.top }) !== null);
      return;
    }
    const next = place(e);
    // A click that wobbles is not a drag.
    if (!dragging && fingers.size === 1 && Math.hypot(next.x - last.x, next.y - last.y) < 4) return;
    dragging = true;
    host.classList.add('held');
    const before = middle();
    fingers.set(e.pointerId, next);
    const after = middle();
    if (fingers.size > 1 && before.spread > 0) map.zoom(after.spread / before.spread, false, before);
    // Two fingers may drift a little while zooming, which should not let go of the car.
    if (fingers.size === 1 || map.follow === 'off') map.pan(after.x - before.x, after.y - before.y);
  });
  const lift = (e: PointerEvent) => {
    // Letting go is reported twice: once for the finger, and once for the end of its hold on the map.
    if (!fingers.delete(e.pointerId) || fingers.size) return;
    dragged = dragging;
    dragging = false;
    host.classList.remove('held');
  };
  for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) host.addEventListener(end, lift);

  host.addEventListener(
    'wheel',
    (e) => {
      if (host.tabIndex < 0) return;
      e.preventDefault();
      const box = host.getBoundingClientRect();
      corner = { x: box.left, y: box.top };
      // Some mice count lines instead of pixels, and a pinch on a trackpad arrives as a small scroll with Ctrl held.
      const pixels = e.deltaY * (e.deltaMode ? 33 : 1);
      map.zoom(Math.exp(-Math.max(-240, Math.min(240, pixels)) * (e.ctrlKey ? 0.01 : 0.0022)), true, place(e));
    },
    { passive: false },
  );
  host.addEventListener('click', (e) => {
    const id = host.tabIndex >= 0 && !dragged && map.carAt(place(e));
    if (id) location.hash = `${circuit}/${id}`;
  });
  host.addEventListener('dblclick', (e) => {
    if (host.tabIndex >= 0) map.zoom(1.8, true, place(e));
  });

  const keys: Record<string, () => void> = {
    ArrowLeft: () => map.pan(90, 0, true),
    ArrowRight: () => map.pan(-90, 0, true),
    ArrowUp: () => map.pan(0, 90, true),
    ArrowDown: () => map.pan(0, -90, true),
    '+': () => map.zoom(1.5, true),
    '=': () => map.zoom(1.5, true),
    '-': () => map.zoom(1 / 1.5, true),
    '0': () => map.reset(),
  };
  host.addEventListener('keydown', (e) => {
    const act = keys[e.key];
    if (!act || e.ctrlKey || e.metaKey || e.altKey || host.tabIndex < 0) return;
    e.preventDefault();
    act();
  });
}
