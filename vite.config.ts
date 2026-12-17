import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

const VIRTUAL_ID = 'virtual:character-models';
const RESOLVED_ID = `\0${VIRTUAL_ID}`;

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
      const entries = existsSync(modelsDir) ? readdirSync(modelsDir) : [];
      return `export const availableCharacterModels = ${JSON.stringify(entries)};`;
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
