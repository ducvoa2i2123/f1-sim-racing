import { defineConfig, type Plugin } from 'vite';

/**
 * A built worker adds the styles of everything it imports before any of its own code
 * runs, and stops there, because a worker has no page to add them to. The rival cars
 * are made by workers that share code with the page, some of which brings fonts.
 */
const noStyles: Plugin = {
  name: 'no-styles-in-workers',
  enforce: 'pre',
  resolveId: (id) => (id.endsWith('.css') ? '\0no-styles' : null),
  load: (id) => (id === '\0no-styles' ? 'export {}' : null),
};

export default defineConfig({ worker: { plugins: () => [noStyles] } });
