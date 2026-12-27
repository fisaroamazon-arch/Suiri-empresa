// O cache contém somente a interface estática, sem respostas da API.
const escopo = new URL(self.registration.scope);
const versao = new URL(self.location.href).searchParams.get('v') || 'fonte';
const prefixo = 'suiri-empresa:' + escopo.pathname + ':';
const cacheNome = prefixo + versao + ':internacional-1';
function semRede() {
    return new Response(`<!doctype html><html lang="pt-BR"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Suíri Empresa • Sem conexão</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#eef6f2;color:#123f36;font:17px/1.5 system-ui}main{max-width:24rem;padding:32px}h1{line-height:1.15}button{background:#09614f;color:white;border:none;border-radius:14px;padding:16px 22px;min-height:48px;font:inherit}</style>
<main><strong>Suíri Empresa</strong><h1>Você está sem conexão</h1>
<p>Esta tela ainda não está disponível neste aparelho. Reconecte-se para continuar.</p>
<button onclick="location.reload()">Tentar novamente</button></main></html>`,
        {headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}});
}
const arquivos = [
    'index.html', 'manifest.json', 'marca-suiri.png', 'icon-192x192.png', 'icon-512x512.png',
    'tema/fundo-claro.webp', 'tema/fundo-escuro.webp',
    'fonts/fonts.css', 'fonts/bricolage-grotesque-latin-ext.woff2', 'fonts/bricolage-grotesque-latin.woff2',
    'fonts/inter-latin-ext.woff2', 'fonts/inter-latin.woff2'
];
const index = new URL('index.html', escopo);

self.addEventListener('install', event => event.waitUntil((async () => {
    const cache = await caches.open(cacheNome);
    const resposta = await fetch(index, {cache: 'reload'});
    if (!resposta.ok) throw new Error('Não foi possível baixar a página.');
    const html = await resposta.clone().text();
    const referencias = [...html.matchAll(/(?:src|href)="([a-zA-Z0-9_./-]+\.(?:js|css)(?:\?[^"]*)?)"/g)]
        .map(item => item[1]);
    await cache.addAll([...new Set([...arquivos.slice(1), ...referencias])]
        .map(item => new Request(new URL(item, escopo), {cache: 'reload'})));
    await cache.put(index, resposta);
})()));

self.addEventListener('activate', event => event.waitUntil((async () => {
    const nomes = await caches.keys();
    await Promise.all(nomes
        .filter(nome => nome !== cacheNome &&
            (nome.startsWith(prefixo) || /^suiri-empresa-v[^/]+-/.test(nome) && nome.slice(nome.indexOf('/')) === escopo.pathname))
        .map(nome => caches.delete(nome)));
    await self.clients.claim();
})()));

self.addEventListener('fetch', event => {
    const {request} = event;
    const url = new URL(request.url);
    if (request.method !== 'GET' || !url.href.startsWith(escopo.href)) return;
    if (request.mode === 'navigate' && (url.pathname === escopo.pathname || url.pathname === index.pathname)) {
        event.respondWith(fetch(request).catch(async () => {
            try { return await (await caches.open(cacheNome)).match(index) || semRede(); }
            catch { return semRede(); }
        }));
        return;
    }
    const caminho = url.pathname.slice(escopo.pathname.length);
    if (!arquivos.includes(caminho) && !/\.(js|css)$/.test(caminho)) return;
    event.respondWith((async () => {
        const cache = await caches.open(cacheNome);
        return (await cache.match(request)) || fetch(request);
    })());
});
