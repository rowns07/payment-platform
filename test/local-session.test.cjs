const {test, before} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const ts = require('typescript');
let policy;
before(async () => {
  const source = readFileSync(require.resolve('../src/app/core/local-session.ts'), 'utf8');
  const result = ts.transpileModule(source, {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022}});
  policy = await import(`data:text/javascript;base64,${Buffer.from(result.outputText).toString('base64')}`);
});
test('login aceita somente a conta de demonstração, normalizando o e-mail', () => {
  const session = policy.createLocalSession(' ADMIN@PAYMENT.LOCAL ', policy.DEMO_PASSWORD, 1000);
  assert.equal(session.email, policy.DEMO_EMAIL);
  assert.equal(session.expiresAt, 1000 + 8 * 60 * 60 * 1000);
  assert.equal(policy.createLocalSession('outro@payment.local', policy.DEMO_PASSWORD), null);
});
test('senha errada, vazia ou com caixa diferente não inicia sessão', () => {
  for (const password of ['', 'incorreta', policy.DEMO_PASSWORD.toLowerCase(), policy.DEMO_PASSWORD + ' ']) {
    assert.equal(policy.createLocalSession(policy.DEMO_EMAIL, password), null);
  }
});
test('sessão válida sobrevive ao reload sem guardar senha', () => {
  const session = policy.createLocalSession(policy.DEMO_EMAIL, policy.DEMO_PASSWORD, 1000);
  const serialized = JSON.stringify(session);
  assert.deepEqual(policy.restoreLocalSession(serialized, 2000), session);
  assert.equal(serialized.includes(policy.DEMO_PASSWORD), false);
  assert.deepEqual(Object.keys(session).sort(), ['email', 'expiresAt', 'name']);
});
test('sessão expirada ou removida volta ao login', () => {
  const session = policy.createLocalSession(policy.DEMO_EMAIL, policy.DEMO_PASSWORD, 1000);
  assert.equal(policy.restoreLocalSession(JSON.stringify(session), session.expiresAt), null);
  assert.equal(policy.restoreLocalSession(JSON.stringify(session), session.expiresAt + 1), null);
  assert.equal(policy.restoreLocalSession(null), null);
});
test('dados corrompidos no armazenamento não abrem o portal nem derrubam a tela', () => {
  for (const value of ['{', 'null', '{}', '[]', 'true', '"string"', '{"email":"admin@payment.local"}']) {
    assert.equal(policy.restoreLocalSession(value), null);
  }
});
test('sessão de outra conta e prazo inválido não são restaurados', () => {
  const session = policy.createLocalSession(policy.DEMO_EMAIL, policy.DEMO_PASSWORD, 1000);
  for (const invalid of [{...session, email:'outro@payment.local'}, {...session, expiresAt:'29000000'},
    {...session, expiresAt:Infinity}, {...session, expiresAt:1000 + policy.SESSION_DURATION + 1}]) {
    assert.equal(policy.restoreLocalSession(JSON.stringify(invalid), 1000), null);
  }
});
