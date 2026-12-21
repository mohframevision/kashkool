import { build } from 'esbuild'
import { rmSync, copyFileSync, readFileSync, writeFileSync, readdirSync } from 'node:fs'
rmSync('dist', { recursive: true, force: true })
const { metafile } = await build({ metafile: true, entryPoints: ['src/main.js', 'src/style.css'], bundle: true, minify: true, format: 'esm', target: 'chrome120', outdir: 'dist', loader: { '.woff2': 'file', '.woff': 'empty' }, assetNames: '[name]', legalComments: 'linked', logLevel: 'warning' })
// The font package also lists the older .woff files; only woff2 is needed.
writeFileSync('dist/style.css', readFileSync('dist/style.css', 'utf8').replace(/,\s*url\(\)\s*format\([^)]*\)/g, ''))
copyFileSync('src/index.html', 'dist/index.html')

// The licences of everything that goes into the app, to send along with it.
const parts = [...new Set(Object.keys(metafile.inputs).map(f => f.match(/^(node_modules\/(?:@[^/]+\/)?[^/]+)/)?.[1]).filter(Boolean))].sort()
writeFileSync('dist/licenses.txt', parts.map(d => {
  const j = JSON.parse(readFileSync(d + '/package.json', 'utf8')), f = readdirSync(d).find(f => /^licen[cs]e/i.test(f))
  return `${j.name} ${j.version} (${j.license})\n\n${f ? readFileSync(d + '/' + f, 'utf8').trim() : 'See ' + (j.repository?.url ?? j.repository ?? j.homepage)}\n`
}).join('\n' + '-'.repeat(72) + '\n\n'))
