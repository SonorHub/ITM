// Ouvrir les mentions ou la vitrine ne doit jamais remplacer la copie hors connexion de l'appli
const assert = require('assert'), vm = require('vm'), fs = require('fs');
(async () => {
  const on = {}, puts = [];
  let online = true;
  const ctx = { URL, Promise,
    self: { addEventListener: (n, f) => on[n] = f, location: { origin: 'http://x' } },
    caches: { open: async () => ({ put: async k => puts.push(k) }), match: async k => k },
    fetch: async (req, opt) => { assert.strictEqual(opt && opt.cache, 'no-cache'); if (!online) throw new Error('hors ligne'); return { ok: true, clone: () => ({}) }; } };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../app/sw.js', 'utf8'), ctx);
  const go = path => { let r; on.fetch({ request: { method: 'GET', mode: 'navigate', url: 'http://x/ITM/' + path }, respondWith: p => r = p }); return r; };
  const cases = [['', 'index.html'], ['index.html?tv=1', 'index.html'], ['mentions.html', 'mentions.html'], ['fonts/OFL.txt', 'fonts/OFL.txt'],
    ['vitrine/', 'vitrine/index.html'], ['vitrine/index.html', 'vitrine/index.html'],
    ['aide/index.html', 'aide/index.html']];
  for (const [path, name] of cases) {
    online = true; puts.length = 0; await go(path); await new Promise(r => setImmediate(r));
    assert.deepStrictEqual(puts, [name], path);
    online = false; assert.strictEqual(await go(path), name, path);
  }
  console.log('sw : OK');
})();
