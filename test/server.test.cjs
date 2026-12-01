'use strict';
const {test, before, after} = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const {createServer} = require('../server.cjs');
const API = '/api/v1/remessas/pix';
const KEY = 'server-only-test-key-4a9f';
const ID = '12345678-1234-1234-1234-123456789012';
let upstream, portal, base, apiUrl;
const requests = [];
function listen(server) { return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}`))); }
function close(server) { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)); }
function request(path, init = {}) { return fetch(base + path, {...init, headers: {'X-Portal-Request':'1', ...init.headers}}); }
before(async () => {
  upstream = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    requests.push({url:req.url, method:req.method, headers:req.headers, body:Buffer.concat(chunks).toString('utf8')});
    if (req.url.endsWith('/slow')) return setTimeout(() => { if (!res.destroyed) res.end('{}'); }, 250);
    if (req.url.endsWith('/redirect')) { res.writeHead(302, {Location:'/secret'}); return res.end(); }
    if (req.url.endsWith('/html')) { res.writeHead(500, {'Content-Type':'text/html'}); return res.end('<html>Error</html>'); }
    const status = req.url.endsWith('/recusada') ? 422 : req.url.endsWith('/conflito') ? 409 : req.url.endsWith('/confirmacao') ? 202 : 200;
    res.writeHead(status, {'Content-Type':'application/json', 'Set-Cookie':'secret=upstream'});
    res.end(JSON.stringify({lote:{referencia:'teste',estado:'PENDENTE_CONCILIACAO'}, detail: req.url.endsWith('/echo') ? KEY : 'ok'}));
  });
  apiUrl = await listen(upstream);
  portal = createServer({apiUrl, apiKey:KEY, timeout:100});
  base = await listen(portal);
});
after(async () => { await close(portal); await close(upstream); });

test('CSV bruto preservado, provedor correto e chave somente no upstream', async () => {
  const csv = 'Documento,Nome,Valor\n00123456789,Ana,"10,50"\n';
  for (const provider of ['STARK_BANK','ADOPAY']) {
    const response = await request(`${API}/previa?provedor=${provider}&referencia=teste`, {
      method:'POST', headers:{'Content-Type':'text/csv','X-API-Key':'browser-must-not-control-this', Authorization:'Bearer browser-token'}, body:csv,
    });
    assert.equal(response.status, 200);
    assert.equal(requests.at(-1).body, csv);
    assert.equal(requests.at(-1).headers['x-api-key'], KEY);
    assert.equal(requests.at(-1).headers.authorization, undefined);
    assert.equal(response.headers.get('set-cookie'), null);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.ok(!(await response.text()).includes(KEY));
  }
});
test('confirmação é um POST único sem retry e preserva 202, 409 e 422', async () => {
  const before = requests.length;
  assert.equal((await request(`${API}/previas/${ID}/confirmacao`, {method:'POST'})).status, 202);
  assert.equal(requests.length, before + 1);
  assert.equal(requests.at(-1).body, '');
  for (const [reference,status] of [['recusada',422],['conflito',409]]) {
    const response = await request(`${API}/${reference}`);
    assert.equal(response.status, status);
    assert.ok((await response.json()).lote);
  }
});
test('listagem, detalhe e conciliação usam apenas rotas permitidas', async () => {
  for (const [path,method] of [[`${API}?pagina=1&limite=20`,'GET'],[`${API}/teste`,'GET'],[`${API}/teste/conciliacao`,'POST']]) {
    assert.equal((await request(path,{method})).status,200);
    assert.equal(requests.at(-1).url,path);
    assert.equal(requests.at(-1).method,method);
  }
  for (const [path,method] of [['/api/other','GET'],[`${API}/teste`,'DELETE'],[`${API}?url=http://example.com`,'GET'],[`${API}?pagina=0&pagina=1`,'GET']]) {
    assert.equal((await request(path,{method})).status,404);
  }
});
test('bloqueia acesso entre origens, requisições sem cabeçalho e Host externo', async () => {
  const count = requests.length;
  assert.equal((await fetch(base + API)).status,403);
  assert.equal((await request(API,{headers:{Origin:'https://untrusted.example'}})).status,403);
  assert.equal((await request(API,{headers:{'Sec-Fetch-Site':'cross-site'}})).status,403);
  const status = await new Promise((resolve, reject) => {
    http.get(base + API, {headers:{Host:'untrusted.example','X-Portal-Request':'1'}}, response => {
      response.resume(); resolve(response.statusCode);
    }).on('error',reject);
  });
  assert.equal(status,403);
  assert.equal(requests.length,count);
});
test('rejeita upload excessivo, tipo errado, referência inválida e provedor desconhecido', async () => {
  const path = `${API}/previa?provedor=STARK_BANK&referencia=teste`;
  assert.equal((await request(path,{method:'POST',headers:{'Content-Type':'text/csv'},body:'x'.repeat(1024*1024+1)})).status,413);
  assert.equal((await request(path,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).status,400);
  for (const query of ['provedor=OTHER&referencia=teste','provedor=ADOPAY&referencia=bad%20reference']) {
    assert.equal((await request(`${API}/previa?${query}`,{method:'POST',headers:{'Content-Type':'text/csv'},body:'a'})).status,400);
  }
});
test('credencial ausente falha sem consultar API', async () => {
  const server = createServer({apiUrl,apiKey:''}); const url = await listen(server);
  try {
    const count = requests.length;
    assert.equal((await fetch(url + API,{headers:{'X-Portal-Request':'1'}})).status,503);
    assert.equal(requests.length,count);
  } finally { await close(server); }
});
test('timeout e redirect não são reenviados; erros não vazam segredo', async () => {
  for (const reference of ['slow','redirect','html']) {
    const count = requests.length;
    const response = await request(`${API}/${reference}`);
    assert.equal(response.status,502);
    assert.equal(requests.length,count+1);
    assert.ok(!(await response.text()).includes(KEY));
  }
  assert.ok(!(await (await request(`${API}/echo`)).text()).includes(KEY));
});
test('somente arquivos públicos: .env, mapas e servidor são inacessíveis', async () => {
  for (const file of ['/.env','/server.cjs','/package.json','/main.js.map','/%2e%2e/server.cjs']) {
    assert.equal((await request(file)).status,404);
  }
  const response = await request('/');
  assert.equal(response.status,200);
  assert.ok(response.headers.get('content-security-policy').includes("frame-ancestors 'none'"));
  for (const file of ['/','/main.js','/styles.css','/modelo-remessa.csv']) {
    const text = await (await request(file)).text();
    assert.ok(!text.includes(KEY));
    assert.ok(!text.includes('PAYMENTS_API_KEY'));
  }
});
test('HTML usa nonce exclusivo para estilos Angular e PrimeNG sem liberar scripts inline', async () => {
  const nonces = [];
  for (let i = 0; i < 2; i++) {
    const response = await request('/');
    const html = await response.text();
    const policy = response.headers.get('content-security-policy');
    const nonce = html.match(/name="csp-nonce" content="([^"]+)"/)?.[1];
    assert.ok(nonce);
    assert.equal(html.match(/ngcspnonce="([^"]+)"/i)?.[1], nonce);
    assert.ok(policy.includes(`'nonce-${nonce}'`));
    assert.match(policy, /script-src 'self';/);
    assert.ok(!html.includes('__CSP_NONCE__'));
    nonces.push(nonce);
  }
  assert.notEqual(nonces[0], nonces[1]);
});
test('configuração não permite URL upstream com credenciais, caminho ou protocolo arbitrário', () => {
  for (const apiUrl of ['file:///tmp/key','http://user:pass@localhost/','http://localhost/api','http://localhost/?x=1']) {
    assert.throws(() => createServer({apiUrl}));
  }
});
