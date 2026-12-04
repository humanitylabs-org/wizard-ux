package ai.wizards.os;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * Wizard-ux issue 2347 (reopened 3 Dec 2026): what became of the owner's taps, asked of the page itself.
 *
 * James's shell froze for touch while its script kept running (it polled the box the whole time), so the check after a
 * tap (does the page run one line of script?) passed and nothing recovered it. The app puts a small watcher into the
 * main page (SCRIPT, installed by the app, so it works whatever shell version the box serves) that keeps the page's
 * recent trusted pointer-downs and judges each tap the page received: it went nowhere only when nothing on the page
 * really changed within half a second (a value written again the same is no change) and the click was taken from the
 * owner: stopped before it reached what was tapped, or taken by an invisible element or by a whole-screen layer that
 * is no control. A tap whose point is no longer on the page is never counted (wizard-messenger issue 603: Reply in an
 * app brings the keyboard up, the adjustResize page loses its lower part, and the taps just made there were taken for
 * taps the page never got, so the app rebuilt the page right after every Reply). A tap whose point an app frame still lies
 * under, covered by a layer that came up after the tap, was on the frame (wizard-messenger issue 620: Forward to Wizard
 * opens the shell's Send to Wizard sheet over the whole screen, and the long-press, the menu tap and Forward to Wizard
 * read as ignored taps). A control that got its click (a cursor placed in a field, the tab already open) never counts. After each tap the app hands it the taps it delivered
 * itself (ask) and reads back (Answer) how many the page never received (an app's own frame, which has its own
 * document, never counts) and how many in a row went nowhere. ReachPolicy.deafPage decides; what was under each tap,
 * at the centre and in focus goes with the hang report, as element names only (tag, id, two classes), never content.
 * Pure: unit-tested on the JVM.
 */
final class TapWatch {
    private TapWatch() {}

    /** The watcher. Idempotent; answers 1. Runs in the main frame only (evaluateJavascript). */
    static final String SCRIPT = """
(function(){
if (window.__wosTapWatch) return 1;
var W = { downs: [], streak: 0, first: 0, dead: [], mut: 0 }, cur = null, pend = null;
function html(list) { var s = ''; for (var i = 0; i < list.length; i++) s += list[i].nodeType === 1 ? list[i].outerHTML : (list[i].nodeValue || ''); return s; }
function real(m) {
  if (m.type === 'attributes') return m.oldValue !== m.target.getAttribute(m.attributeName);
  if (m.type === 'characterData') return m.oldValue !== m.target.nodeValue;
  return html(m.addedNodes) !== html(m.removedNodes);
}
// When each element last appeared or changed (page clock), so a layer that came up after a tap (a sheet, a viewer, a
// menu) is known to have come later than the tap under it. The page's root and body change all the time: never them.
var born = typeof WeakMap === 'function' ? new WeakMap() : null;
function stamp(n, t) { if (born && n && n.nodeType === 1 && n !== document.documentElement && n !== document.body) born.set(n, t); }
try {
  new MutationObserver(function (l) {
    var t = performance.now(), seen = false;
    for (var i = 0; i < l.length; i++) {
      if (!real(l[i])) continue;
      seen = true;
      if (l[i].type === 'childList') for (var k = 0; k < l[i].addedNodes.length; k++) stamp(l[i].addedNodes[k], t);
      else if (l[i].type === 'attributes') stamp(l[i].target, t);
    }
    if (seen) W.mut++;
  }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true, attributeOldValue: true, characterDataOldValue: true });
} catch (e) {}
// The layer now at a point came (or changed) after the tap at time `at`, and an app frame lies under it.
function coveredSince(el, x, y, at) {
  var late = false;
  for (var n = el; n && n.nodeType === 1 && !late; n = n.parentElement) { var b = born && born.get(n); if (b && b > at) late = true; }
  if (!late) return false;
  try { var all = document.elementsFromPoint(x, y); for (var i = 0; i < all.length; i++) if (all[i].tagName === 'IFRAME') return true; } catch (e) {}
  return false;
}
function d(el) {
  if (!el || !el.tagName) return '-';
  var s = el.tagName.toLowerCase(), c = typeof el.className === 'string' ? el.className.trim().split(/\\s+/).slice(0, 2).join('.') : '';
  if (el.id) s += '#' + el.id;
  if (c) s += '.' + c;
  return s.replace(/[^A-Za-z0-9._#-]/g, '').slice(0, 60);
}
function hidden(el) {
  for (var n = el; n && n.nodeType === 1; n = n.parentElement) {
    var cs = getComputedStyle(n);
    if (cs.visibility === 'hidden' || cs.display === 'none' || cs.opacity === '0') return true;
  }
  return false;
}
function control(el) {
  return !!(el.closest && el.closest('a[href],button,input,select,textarea,label,summary,[role=button],[role=link],[role=tab],[role=menuitem],[role=switch],[role=checkbox],[role=option],[onclick],[tabindex],[contenteditable]'));
}
function layer(el) {
  if (el === document.body || el === document.documentElement) return false;
  var r = el.getBoundingClientRect();
  return r.width * r.height >= innerWidth * innerHeight * 0.9;
}
addEventListener('pointerdown', function (e) {
  if (!e.isTrusted) return;
  var t = performance.now();
  W.downs.push([e.clientX, e.clientY, t]); if (W.downs.length > 40) W.downs.shift();
  cur = { x: e.clientX, y: e.clientY, t: t, id: e.pointerId, m: W.mut, href: location.href, moved: false };
}, true);
addEventListener('pointermove', function (e) {
  if (cur && e.pointerId === cur.id && Math.abs(e.clientX - cur.x) + Math.abs(e.clientY - cur.y) > 16) cur.moved = true;
}, true);
addEventListener('pointercancel', function (e) { if (cur && e.pointerId === cur.id) cur = null; }, true);
addEventListener('pointerup', function (e) {
  var c = cur; cur = null;
  if (!c || !e.isTrusted || e.pointerId !== c.id || c.moved || e.pointerType === 'mouse' || performance.now() - c.t > 700) return;
  pend = c; setTimeout(function () { judge(c); }, 500);
}, true);
addEventListener('click', function (e) {
  var c = pend; if (!c || !e.isTrusted || c.target) return;
  var t = e.target, f = function () { c.reached = true; };
  c.target = t; c.m = W.mut; // what the click does counts, not a pressed look that came and went
  try {
    t.addEventListener('click', f, true); t.addEventListener('click', f, false);
    setTimeout(function () { t.removeEventListener('click', f, true); t.removeEventListener('click', f, false); }, 0);
  } catch (x) {}
}, true);
function judge(c) {
  if (pend === c) pend = null;
  var under = document.elementFromPoint(c.x, c.y);
  // Went nowhere only when nothing on the page changed AND the click was taken from the owner: stopped before it reached
  // what was tapped, or taken by an invisible element, or by a layer over the whole screen that is no control. A control
  // that got its click (placing the cursor in a field, the tab already open) is a working page, changed or not.
  var t = c.target, changed = W.mut !== c.m || location.href !== c.href;
  var taken = !!t && (!c.reached || hidden(t) || (layer(t) && !control(t)));
  var ok = changed || !taken || !!(under && under.closest && under.closest(':disabled'));
  if (ok) { W.streak = 0; W.dead = []; return; }
  var now = performance.now();
  if (!W.streak || now - W.first > 20000) { W.streak = 0; W.dead = []; W.first = now; }
  W.streak++;
  W.dead.push(d(under) + (c.target ? ' click ' + d(c.target) + (c.reached ? ' nothing changed' : ' stopped') : ' no-click'));
  if (W.dead.length > 6) W.dead.shift();
}
W.state = function (pts) {
  var r = window.devicePixelRatio || 1, now = performance.now(), missed = 0, frames = 0, off = 0, covered = 0, first = -1, last = -1, at = [];
  for (var i = 0; i < pts.length; i++) {
    var x = pts[i][0] / r, y = pts[i][1] / r, age = pts[i][2], hit = false;
    for (var j = W.downs.length - 1; j >= 0 && !hit; j--) {
      var q = W.downs[j];
      hit = Math.abs(q[0] - x) < 48 && Math.abs(q[1] - y) < 48 && Math.abs((now - q[2]) - age) < 2500;
    }
    if (hit) continue;
    // A point no longer on the page (the keyboard came up and the page got shorter) can't say where the tap went.
    if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) { off++; continue; }
    var el = document.elementFromPoint(x, y);
    if (!el) { off++; continue; }
    if (el && el.tagName === 'IFRAME') { frames++; continue; }
    // Wizard-messenger issue 620: the tap went into an app's frame, and what it opened (Send to Wizard's sheet over the
    // whole screen) now covers that point. It was on the frame when it was made.
    if (coveredSince(el, x, y, now - age)) { frames++; covered++; continue; }
    missed++; at.push(d(el));
    if (first < 0 || age > first) first = age;
    if (last < 0 || age < last) last = age;
  }
  var cx = innerWidth / 2, cy = innerHeight / 2, top = [];
  try { top = document.elementsFromPoint(cx, cy).slice(0, 5).map(d); } catch (e) {}
  return JSON.stringify({ missed: missed, span: missed ? Math.round(first - last) : 0, frames: frames, off: off, covered: covered, streak: W.streak,
    dead: W.dead, at: at.slice(-6), centre: top, active: d(document.activeElement), focus: document.hasFocus(),
    sheet: String((window.__wos && window.__wos.sheet) || '') });
};
window.__wosTapWatch = W;
return 1;
})()
""";

    /** After a report: the page starts counting afresh, so the same taps are not reported again with the next tap. */
    static final String RESET = "(function(){var W=window.__wosTapWatch;if(W){W.streak=0;W.dead=[];}return 1;})()";

    /** One tap the app handed to the page: where (px from the WebView's top left) and when (uptime ms). */
    static final class Tap {
        final float x, y; final long at;
        Tap(float x, float y, long at) { this.x = x; this.y = y; this.at = at; }
    }

    /** The taps worth asking about now: settled (DEAF_SETTLE_MS) and recent (DEAF_WINDOW_MS), oldest first. */
    static List<Tap> recent(List<Tap> taps, long now) {
        List<Tap> out = new ArrayList<>();
        for (Tap t : taps) {
            long age = now - t.at;
            if (age >= ReachPolicy.DEAF_SETTLE_MS && age <= ReachPolicy.DEAF_WINDOW_MS) out.add(t);
        }
        return out;
    }

    /** The check after a tap: the watcher's answer about `taps`, installing it first when the page has none yet. */
    static String ask(List<Tap> taps, long now) {
        StringBuilder pts = new StringBuilder("[");
        for (Tap t : recent(taps, now)) {
            if (pts.length() > 1) pts.append(',');
            pts.append('[').append(Math.round(t.x)).append(',').append(Math.round(t.y)).append(',').append(now - t.at).append(']');
        }
        pts.append(']');
        return "(function(){if(!window.__wosTapWatch||!window.__wosTapWatch.state){" + SCRIPT.trim() + ";return '';}"
                + "return window.__wosTapWatch.state(" + pts + ");})()";
    }

    /** The page's answer, read from evaluateJavascript's result (a JSON string literal of the JSON, or "" / null). */
    static final class Answer {
        int missed, frames, streak; long span;
        final List<String> what = new ArrayList<>();
        boolean deaf() { return ReachPolicy.deafPage(missed, span, streak); }
    }

    static Answer parse(String raw) {
        Answer a = new Answer();
        if (raw == null) return a;
        try {
            String s = raw.trim();
            if (s.startsWith("\"")) s = new JSONArray("[" + s + "]").getString(0); // evaluateJavascript quotes a string
            if (!s.startsWith("{")) return a;
            JSONObject o = new JSONObject(s);
            a.missed = o.optInt("missed"); a.frames = o.optInt("frames"); a.streak = o.optInt("streak"); a.span = o.optLong("span");
            JSONArray at = o.optJSONArray("at"), dead = o.optJSONArray("dead"), centre = o.optJSONArray("centre");
            if (at != null) for (int i = 0; i < at.length(); i++) a.what.add("missed tap at " + at.optString(i));
            if (dead != null) for (int i = 0; i < dead.length(); i++) a.what.add("tap went nowhere at " + dead.optString(i));
            if (centre != null) { StringBuilder c = new StringBuilder("centre"); for (int i = 0; i < centre.length(); i++) c.append(' ').append(centre.optString(i)); a.what.add(c.toString()); }
            a.what.add("focus " + o.optString("active") + (o.optBoolean("focus") ? "" : " (page not focused)"));
            String sheet = o.optString("sheet");
            if (!sheet.isEmpty()) a.what.add("sheet " + sheet);
        } catch (Exception bad) { /* an answer we can't read is no evidence */ }
        return a;
    }
}
