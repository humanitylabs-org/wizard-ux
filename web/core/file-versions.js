/* Which version of each shell file this release has (wizard-ux#3459). The image build fills the table in
 * (tools/stamp_assets.py); a dev checkout has none and adds nothing. index.html's own tags already carry ?v=<version>;
 * this is for files the shell loads by name at runtime (skins, tweaks, layouts, the pinned page), so they too keep
 * their address, and the phone its saved copy, until that file itself changes. */
(() => {
  'use strict';
  const FILES = /*versions*/{}/*end*/;
  const ROOT = (() => { try { return new URL('../', document.currentScript.src).pathname; } catch (_) { return '/'; } })();
  const release = () => { try { const v = document.querySelector('meta[name="wos-release"]')?.content; return /^[0-9a-f]{6,40}$/.test(v || '') ? v : ''; } catch (_) { return ''; } };
  /* The version of one shell file (a full or page-relative address); a file the table doesn't name: the release. */
  const of = href => { try { const p = new URL(href, document.baseURI).pathname; return (p.startsWith(ROOT) && FILES[p.slice(ROOT.length)]) || release(); } catch (_) { return release(); } };
  window.WizFileVersions = Object.freeze({ of, add(href) { const v = of(href); return v ? href + (href.includes('?') ? '&' : '?') + 'v=' + v : href; } });
})();
