/**
 * Some of the car's code paints on a canvas that it asks the page for, and some of it
 * brings a font. A worker has no page, but it has canvases, so this hands those over and
 * lets everything else pass without doing anything. Import it first.
 */
if (typeof document === 'undefined') {
  const ignore = () => {};
  const quiet = { setAttribute: ignore, insertAdjacentElement: ignore };
  Object.assign(self, {
    document: {
      createElement: (kind: string) => (kind === 'canvas' ? new OffscreenCanvas(1, 1) : { ...quiet }),
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: ignore,
      removeEventListener: ignore,
      head: { appendChild: ignore, removeChild: ignore },
      fonts: { load: async () => [] },
      visibilityState: 'visible',
    },
  });
}
export {};
