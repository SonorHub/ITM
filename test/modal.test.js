// Des fenêtres restent dans la page en étant cachées : « une fenêtre est ouverte » doit les ignorer
const assert = require('assert'), fs = require('fs');
for (const f of ['app/app.js', 'app/sync.js']) {
  const code = fs.readFileSync(__dirname + '/../' + f, 'utf8');
  assert.ok(!/(\$|querySelector)\('\.modal-ov(:not\(#profileOv\))?'\)/.test(code), f + ' : sélecteur de fenêtre sans :not([hidden])');
}
console.log('modal : OK');
