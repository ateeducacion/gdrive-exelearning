// The static app imports this source directly. Other hosts can vendor the ES module.
import { readFile, writeFile } from 'node:fs/promises';
import { build } from 'vite';

const license = await readFile('node_modules/fflate/LICENSE', 'utf8');
await build({
  configFile: false,
  publicDir: false,
  build: {
    outDir: 'dist/reader',
    target: 'esnext',
    lib: {
      entry: 'src/elpx/render-package.ts',
      formats: ['es'],
      fileName: () => 'package-reader.js',
    },
    rolldownOptions: { output: { minify: true } },
  },
});

const file = 'dist/reader/package-reader.js';
const source = await readFile(file, 'utf8');
await writeFile(
  file,
  `/*! eXeLearning browser reader, AGPL-3.0. Includes fflate.\n${license.trimEnd()}\n*/\n${source}`,
);
