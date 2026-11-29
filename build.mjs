import { build } from 'esbuild'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'

const clientBundleId = '@local/dsh-painter'

await rm('lib', { recursive: true, force: true })
await mkdir('lib', { recursive: true })

await build({
  entryPoints: ['src/host/index.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: 'lib/index.js',
  sourcemap: false,
  logLevel: 'info',
})

await mkdir('.tmp', { recursive: true })
await build({
  entryPoints: ['src/bundle/client-entry.tsx'],
  bundle: true,
  platform: 'browser',
  format: 'cjs',
  target: 'es2022',
  outfile: '.tmp/client.cjs',
  external: ['react'],
  jsx: 'automatic',
  sourcemap: false,
  logLevel: 'info',
})

const cjs = await readFile('.tmp/client.cjs', 'utf8')
const wrapper = `window.__ModuleLoader__.load({
  id: ${JSON.stringify(clientBundleId)},
  factory(require) {
    var module = { exports: {} };
    var exports = module.exports;
    (function(module, exports, require) {
${cjs}
    })(module, exports, require);
    return module.exports;
  }
});
`
await writeFile('lib/client.js', wrapper)
console.log('built lib/index.js and lib/client.js')
