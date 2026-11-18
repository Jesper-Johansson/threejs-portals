// Packages the game as a single HTML page: the game code inline, three.js loaded from jsDelivr via an import map.
// Usage: node scripts/build-artifact.mjs <out.html>
import { build } from 'vite';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = process.argv[2] || path.join(root, 'dist', 'gravity-portals.html');
const THREE_VERSION = JSON.parse(readFileSync(path.join(root, 'node_modules/three/package.json'), 'utf8')).version;
const cdn = `https://cdn.jsdelivr.net/npm/three@${THREE_VERSION}/build`;

const result = await build({
  root,
  logLevel: 'warn',
  configFile: false,
  build: {
    write: false,
    target: 'esnext',
    minify: true,
    lib: { entry: path.join(root, 'src/main.js'), formats: ['es'], fileName: 'game' },
    rollupOptions: { external: ['three', 'three/webgpu', 'three/tsl'] },
  },
});
const outputs = (Array.isArray(result) ? result : [result]).flatMap((r) => r.output);
const code = outputs.find((o) => o.type === 'chunk').code.replace(/<\/script/gi, '<\\/script');

const html = readFileSync(path.join(root, 'index.html'), 'utf8');
const title = html.match(/<title>[\s\S]*?<\/title>/)[0];
const head = html.match(/<head>([\s\S]*?)<\/head>/)[1];
const links = (head.match(/<link[^>]+>/g) || []).join('\n');
const style = html.match(/<style>[\s\S]*?<\/style>/)[0];
const body = html.match(/<body>([\s\S]*?)<\/body>/)[1].replace(/<script type="module" src="[^"]+"><\/script>/, '');

const importMap = {
  imports: {
    three: `${cdn}/three.module.js`,
    'three/webgpu': `${cdn}/three.webgpu.js`,
    'three/tsl': `${cdn}/three.tsl.js`,
  },
};

const page = `${title}
${links}
${style}
${body.trim()}
<script type="importmap">${JSON.stringify(importMap)}</script>
<script type="module">
${code}
</script>
`;
writeFileSync(out, page);
console.log(`wrote ${out} (${(page.length / 1024).toFixed(0)} KB, three@${THREE_VERSION} from jsDelivr)`);
