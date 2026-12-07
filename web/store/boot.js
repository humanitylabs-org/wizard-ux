// Before first paint: a hosted Store paints a transparent canvas (the shell owns the backdrop; Appearance v1).
if (window.top !== window) document.documentElement.classList.add('wz-hosted');
// Switch wizard/mac-style-notifications (wizard-ux#2528): the toast takes Wizard's notification look when the shell
// wears the switch (its list of worn switches, localStorage wos.tweaks.expect, as core/pin-doc.js reads it).
try { if (JSON.parse(localStorage.getItem('wos.tweaks.expect') || '[]').includes('wizard/mac-style-notifications')) document.documentElement.dataset.tweaks = 'wizard/mac-style-notifications'; } catch (_) {}
