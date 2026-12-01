'use strict';
const http = require('node:http');
const {randomBytes} = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const MAX_BODY = 1024 * 1024;
const API = '/api/v1/remessas/pix';
const REF = '[A-Za-z0-9_-]{1,100}';
const UUID = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
const routes = [
  ['POST', new RegExp(`^${API}/previa$`), ['provedor', 'referencia']],
  ['POST', new RegExp(`^${API}/previas/${UUID}/confirmacao$`), []],
  ['POST', new RegExp(`^${API}/${REF}/conciliacao$`), []],
  ['GET', new RegExp(`^${API}$`), ['pagina', 'limite']],
  ['GET', new RegExp(`^${API}/${REF}$`), []],
];
const security = {
  'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; font-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
};
function send(res, status, body, type = 'application/json; charset=utf-8', extraHeaders = {}) {
  if (res.writableEnded || res.destroyed) return;
  res.writeHead(status, {...security, ...extraHeaders, 'Content-Type': type});
  res.end(body);
}
function problem(res, status, detail) { send(res, status, JSON.stringify({status, detail})); }
async function readBody(req) {
  if (Number(req.headers['content-length']) > MAX_BODY) throw new Error('SIZE');
  const chunks = []; let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new Error('SIZE');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
function createServer({apiUrl = process.env.PAYMENTS_API_URL || 'http://127.0.0.1:8082',
  apiKey = process.env.PAYMENTS_API_KEY || '', publicDir = path.join(__dirname, 'dist/public'), timeout = 35000} = {}) {
  const target = new URL(apiUrl);
  if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password || target.pathname !== '/' || target.search || target.hash) {
    throw new Error('PAYMENTS_API_URL deve ser uma origem HTTP(S), sem caminho ou credenciais.');
  }
  return http.createServer(async (req, res) => {
    try {
      // O portal local não fica acessível pela rede; valide Host contra DNS rebinding.
      const port = req.socket.localPort;
      if (![ `localhost:${port}`, `127.0.0.1:${port}` ].includes(req.headers.host)) return problem(res, 403, 'Host não permitido.');
      const origin = `http://${req.headers.host}`;
      const url = new URL(req.url, origin);
      if (url.origin !== origin) return problem(res, 400, 'URL inválida.');
      if (url.pathname.startsWith('/api/')) {
        if (req.headers['x-portal-request'] !== '1' ||
            (req.headers.origin && req.headers.origin !== origin) ||
            (req.headers['sec-fetch-site'] && !['same-origin', 'none'].includes(req.headers['sec-fetch-site']))) {
          return problem(res, 403, 'Use o portal para acessar a API.');
        }
        const route = routes.find(([method, pattern]) => req.method === method && pattern.test(url.pathname));
        if (!route || [...url.searchParams.keys()].some(key => !route[2].includes(key) || url.searchParams.getAll(key).length !== 1)) {
          return problem(res, 404, 'Rota não disponível.');
        }
        if (!apiKey.trim()) return problem(res, 503, 'Configure PAYMENTS_API_KEY no servidor do portal.');
        if (url.pathname === `${API}/previa` && req.method === 'POST' &&
            (!/^text\/csv(?:;|$)/i.test(req.headers['content-type'] || '') ||
             !['STARK_BANK', 'ADOPAY'].includes(url.searchParams.get('provedor')) ||
             !new RegExp(`^${REF}$`).test(url.searchParams.get('referencia') || ''))) {
          return problem(res, 400, 'Informe CSV, provedor e referência válidos.');
        }
        const body = req.method === 'POST' ? await readBody(req) : undefined;
        const response = await fetch(new URL(url.pathname + url.search, target), {
          method: req.method, redirect: 'manual', signal: AbortSignal.timeout(timeout),
          headers: {'X-API-Key': apiKey, Accept: 'application/json',
            ...(url.pathname === `${API}/previa` ? {'Content-Type': 'text/csv; charset=utf-8'} : {})}, body,
        });
        // Não repasse cookies, redirects, cabeçalhos ou páginas de erro da integração.
        if (response.status >= 300 && response.status < 400) return problem(res, 502, 'Redirecionamento inesperado da API.');
        const text = await response.text();
        let json;
        try { json = JSON.parse(text); } catch { return problem(res, 502, 'Resposta inválida da API. Consulte a remessa antes de tentar novamente.'); }
        send(res, response.status, JSON.stringify(json).split(apiKey).join('[redacted]'));
        return;
      }
      if (!['GET', 'HEAD'].includes(req.method)) return problem(res, 405, 'Método não permitido.');
      const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      // Apenas assets públicos do build. Nunca exponha .env, código do servidor ou diretórios.
      if (!/^[a-zA-Z0-9_-]+\.(html|js|css|svg|ico|csv|woff2)$/.test(name)) return problem(res, 404, 'Arquivo não encontrado.');
      const types = {html:'text/html; charset=utf-8', js:'text/javascript; charset=utf-8', css:'text/css; charset=utf-8', svg:'image/svg+xml', ico:'image/x-icon', csv:'text/csv; charset=utf-8', woff2:'font/woff2'};
      try {
        const content = await fs.readFile(path.join(publicDir, name));
        if (name === 'index.html') {
          const nonce = randomBytes(24).toString('base64');
          const html = content.toString('utf8').replaceAll('__CSP_NONCE__', nonce);
          const csp = security['Content-Security-Policy'].replace("style-src 'self'", `style-src 'self' 'nonce-${nonce}'; style-src-attr 'unsafe-inline'`);
          send(res, 200, req.method === 'HEAD' ? undefined : html, types.html, {'Content-Security-Policy': csp});
        } else send(res, 200, req.method === 'HEAD' ? undefined : content, types[name.split('.').pop()]);
      } catch { problem(res, 404, 'Arquivo não encontrado. Execute npm run build.'); }
    } catch (error) {
      if (error.message === 'SIZE') { req.resume(); return problem(res, 413, 'O arquivo deve ter no máximo 1 MiB.'); }
      problem(res, 502, 'Não foi possível obter a resposta da API. Se confirmou o envio, consulte a mesma referência antes de tentar novamente.');
    }
  });
}
if (require.main === module) {
  const port = Number(process.env.PORT || 4300);
  createServer().listen(port, '127.0.0.1', () => console.log(`Payment Platform: http://127.0.0.1:${port}`));
}
module.exports = {createServer};
