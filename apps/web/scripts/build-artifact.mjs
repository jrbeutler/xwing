// Bundle the client into one self-contained HTML fragment for publishing as a
// claude.ai artifact (the host wraps it in <html>/<head>/<body>; only CDN
// scripts are allowed, so all JS/CSS is inlined).
import { readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'vite';

const web = new URL('../', import.meta.url).pathname;
const dist = join(web, 'dist');
// The page build splits lazily loaded screens (the command ship) into their own chunks, which can't simply be
// concatenated into one script; build once more as a single chunk for the artifact.
const tmp = join(dist, '.artifact');
await build({ root: web, logLevel: 'warn', build: { outDir: tmp, emptyOutDir: true, rollupOptions: { output: { inlineDynamicImports: true } } } });
const assets = join(tmp, 'assets');
const files = readdirSync(assets);
const css = files.filter((f) => f.endsWith('.css')).map((f) => readFileSync(join(assets, f), 'utf8')).join('\n');
const js = files.filter((f) => f.endsWith('.js')).map((f) => readFileSync(join(assets, f), 'utf8')).join('\n')
  .replace(/<\/script/gi, '<\\/script');

const html = `<title>Squadron Tactics</title>
<style>
:root { color-scheme: dark; }
${css}
</style>
<div id="viewport"></div>
<header id="hud"><span id="rp"><span id="round"></span><span id="phase"></span></span></header>
<aside id="panel"></aside>
<section id="log"></section>
<script type="module">
${js}
</script>
`;
const out = join(dist, 'artifact.html');
writeFileSync(out, html);
rmSync(tmp, { recursive: true, force: true });
console.log(`wrote ${out} (${(html.length / 1024).toFixed(0)} KB)`);
