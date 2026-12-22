import { existsSync, readdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

const VIRTUAL_ID = 'virtual:character-models';
const RESOLVED_ID = `\0${VIRTUAL_ID}`;

/** Top-level files only: a bare `neo` directory entry would request a missing `neo.glb`. */
function listModelFiles(modelsDir: string): string[] {
  const filesIn = (dir: string): string[] =>
    existsSync(dir)
      ? readdirSync(dir).filter((name) =>
          statSync(resolve(dir, name), { throwIfNoEntry: false })?.isFile(),
        )
      : [];
  const clips = filesIn(resolve(modelsDir, 'neo/anims'));
  return [...filesIn(modelsDir), ...clips.map((name) => `neo/anims/${name}`)];
}

function characterModelsPlugin(): Plugin {
  let modelsDir = '';
  return {
    name: 'character-models',
    configResolved(config) {
      modelsDir = resolve(config.root, 'public/models');
    },
    resolveId(id) {
      return id === VIRTUAL_ID ? RESOLVED_ID : undefined;
    },
    load(id) {
      if (id !== RESOLVED_ID) return undefined;
      return `export const availableCharacterModels = ${JSON.stringify(listModelFiles(modelsDir))};`;
    },
    configureServer(server) {
      server.watcher.add(modelsDir);
      const reload = (file: string): void => {
        if (!file.startsWith(modelsDir)) return;
        const mod = server.moduleGraph.getModuleById(RESOLVED_ID);
        if (mod) server.moduleGraph.invalidateModule(mod);
        server.ws.send({ type: 'full-reload' });
      };
      server.watcher.on('add', reload).on('unlink', reload);
    },
  };
}

export default defineConfig({
  plugins: [characterModelsPlugin()],
  build: {
    target: 'es2022',
  },
});
