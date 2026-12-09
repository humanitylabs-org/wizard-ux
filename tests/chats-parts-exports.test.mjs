// Every name core/chats.js takes from a Chats part is one that part hands back (wizard-ux issue 2214: a part's return
// still named noteStackHtml after the function was removed, and every Chats window failed to draw). Reads the real
// files: each `const { ... } = window.WizCore.chatsParts.<part>(` against that part's last top-level `return { ... };`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = p => readFileSync(new URL('../web/core/' + p, import.meta.url), 'utf8');
// the top-level entries of an object literal's body (`a, b, c: x => { ... }`): each one's own name
function names(body) {
  const out = []; let depth = 0, cur = '';
  for (const ch of body) {
    if ('{(['.includes(ch)) depth++; else if ('})]'.includes(ch)) depth--;
    if (ch === ',' && !depth) { out.push(cur); cur = ''; } else cur += ch;
  }
  return [...out, cur].map(s => s.trim()).filter(Boolean);
}
const key = entry => entry.split(/[\s:]/)[0];
const takes = src => [...src.matchAll(/const \{([^}]*)\} = window\.WizCore\.chatsParts\.(\w+)\(/g)].map(m => ({ part: m[2], names: names(m[1]).map(key) }));
function gives(part) {
  const src = read(`chats-${part}.js`), all = [...src.matchAll(/^  return \{ (.*) \};$/gm)];
  assert.ok(all.length, `chats-${part}.js returns its names`);
  return names(all.at(-1)[1]);
}
const declared = (src, name) => new RegExp(`(function\\s+${name}\\b|\\b(const|let|var)\\s+${name}\\b|[{,]\\s*${name}\\s*[,}=]|:\\s*${name}\\s*[,}])`).test(src);

for (const [file, parts] of [['chats.js', ['readylist']], ['chats-readylist.js', ['drafts', 'tracker']]]) {
  test(`${file}: every name it takes from ${parts.join(', ')} is one the part returns`, () => {
    const got = takes(read(file)).filter(t => parts.includes(t.part));
    assert.equal(got.length, parts.length, `${file} takes from ${parts.join(', ')}`);
    for (const t of got) {
      const out = new Set(gives(t.part).map(key));
      assert.deepEqual(t.names.filter(n => !out.has(n)), [], `${file}: names chats-${t.part}.js does not return`);
    }
  });
}

for (const part of ['readylist', 'drafts', 'tracker']) {
  test(`chats-${part}.js returns only names it has`, () => {
    const src = read(`chats-${part}.js`).replace(/^  return \{ .* \};$/gm, '');   // (not the return itself)
    // shorthand entries (`noteCardsHtml,`) must name something the part declares or took from another part
    assert.deepEqual(gives(part).filter(e => !e.includes(':')).filter(n => !declared(src, n)), [], `chats-${part}.js returns names it never declares`);
  });
}
