package ai.wizards.os;

import android.content.Context;
import android.graphics.Rect;
import android.os.SystemClock;
import android.view.ActionMode;
import android.view.Menu;
import android.view.MenuItem;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.webkit.WebView;

/**
 * WizardOS draws its own menu for text selected in chats (Copy · Share · Quote · Search · Select all, chosen in
 * Settings). The page tells this view, through WizardOSNative.selection(state), when a selection is its own; then
 * Android's floating Copy/Share/Select all toolbar is started with an empty menu, so it never shows, while the
 * selection, its handles and dragging stay native. Anywhere else (the composer, a hosted app) the stock toolbar runs
 * untouched, so Paste keeps working.
 */
public class SelectionWebView extends WebView {
    // Set from the JS bridge thread, read on the UI thread.
    private volatile long downAt;
    private volatile boolean downEditable, selOurs;
    /** When the page last said its text got selected, and when Android last started a selection toolbar here. */
    private volatile long selAt, modeAt;
    /** Keeps the long-pressed word in a long-press drag (wizard-ux issue 3018); off only for the before/after test. */
    static volatile boolean steerLongPress = true;
    /** The way the last long-press drag was steered (for the emulator test's log). */
    static volatile String lastSteer = "", lastLines = "";
    private long steerDown;
    private final LongPressSteer steer;
    /** Scrolls the thread at its edge during a selection drag (wizard-ux issue 3178); off only for the before/after test. */
    static volatile boolean edgeScroll = true;
    /** The band of this touch's long-press drag (null until the page answered), and whether the touch is one. */
    private EdgeDrag edge;
    private boolean edgeOn, edgeTicking, edgeUp;
    /** What the last touch's edge handling saw (for the emulator test's log). */
    static volatile String lastEdge = "";
    private float edgeX, edgeY;
    private long edgeDown;

    public SelectionWebView(Context c) {
        super(c);
        // All scroll APIs, capture hints and callback discovery are inherited from
        // WebView. Android's WebViewCaptureHelper owns acquisition and restoration.
        ScrollCaptureDiagnostics.init(c);
        // A thread scrolls the whole page (html.wos-doc-scroll) under the pinned header, composer and dock, so Android's
        // own scroll bar for this view ran down the full window, over the composer and the dock (wizard-ux#2862).
        // Lists inside the page keep the scroll bars the page draws for them; the page itself still scrolls.
        setVerticalScrollBarEnabled(false);
        setHorizontalScrollBarEnabled(false);
        steer = new LongPressSteer(ViewConfiguration.get(c).getScaledTouchSlop(), ViewConfiguration.getLongPressTimeout());
    }

    /** 1 finger down on page text · 2 finger down in a text field · 3 selection is the page's own · 0 selection gone. */
    public void selectionState(int s) {
        if (s == 1 || s == 2) { downAt = SystemClock.uptimeMillis(); downEditable = s == 2; if (s == 2) selOurs = false; }
        else if (s == 3) { selOurs = true; selAt = SystemClock.uptimeMillis(); }
        else if (s == 0) selOurs = false;
    }

    boolean ours() {
        return SelectionPolicy.ours(selOurs, downEditable, SystemClock.uptimeMillis() - downAt);
    }

    /**
     * A long-press then a drag keeps the pressed word in the selection (wizard-ux issue 3018): Chrome picks the end of
     * the word it moves from the first few pixels of the drag, so those are held back and Chrome is shown the way the
     * finger really goes (LongPressSteer). Taps, scrolls, handle drags and text fields pass untouched.
     */
    @Override
    public boolean dispatchTouchEvent(MotionEvent e) {
        long down = e.getDownTime();
        boolean chrome = modeAt >= down, selected = !downEditable && (chrome || selAt >= down);
        edgeTouch(e, selected);
        if (!steerLongPress) return edged(e);
        switch (e.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                steer.down(e.getX(), e.getY(), e.getEventTime());
                steerDown = down;
                return super.dispatchTouchEvent(e);
            case MotionEvent.ACTION_MOVE: {
                if (downEditable) steer.off(); // a text field keeps Android's own selection drag, untouched
                int r = steer.move(e.getX(), e.getY(), e.getEventTime(), e.getPointerCount(), selected, chrome);
                if (r == LongPressSteer.HOLD) {
                    if (selected && steer.wantsLines()) askLines();
                    return true;
                }
                if (r == LongPressSteer.STEER) steerFirst(e);
                return shifted(e);
            }
            case MotionEvent.ACTION_POINTER_DOWN:
                steer.off();
                return shifted(e);
            case MotionEvent.ACTION_UP:
            case MotionEvent.ACTION_CANCEL: {
                if (e.getActionMasked() == MotionEvent.ACTION_UP && steer.lift(e.getX(), e.getY(), selected, chrome) == LongPressSteer.STEER) {
                    steerFirst(e);
                    float[] d = steer.shift();
                    moveTo(e, e.getX() + d[0], e.getY() + d[1], 0); // the drag lands where the finger lifted
                }
                try { return shifted(e); } finally { steer.end(); }
            }
            default:
                return shifted(e);
        }
    }

    /** Whether the selected word is the first and/or the last on its line (LongPressSteer.lines). */
    private static final String LINES_JS = "(()=>{try{const s=getSelection();if(!s.rangeCount||s.isCollapsed)return '';"
            + "const r=s.getRangeAt(0),q=r.getClientRects();if(!q.length)return '';const f=q[0],l=q[q.length-1];"
            + "const at=(n,i)=>{const x=document.createRange();x.setStart(n,i);x.setEnd(n,i+1);return x.getBoundingClientRect();};"
            + "let a='',b='';const en=r.endContainer,sn=r.startContainer;"
            + "if(en.nodeType===3)for(let i=r.endOffset;i<en.data.length;i++)if(/\\S/.test(en.data[i])){if(at(en,i).top>l.top+l.height/2)b='e';break;}"
            + "if(sn.nodeType===3)for(let i=r.startOffset-1;i>=0;i--)if(/\\S/.test(sn.data[i])){if(at(sn,i).bottom<f.bottom-f.height/2)a='s';break;}"
            + "return a+b;}catch(_){return ''}})()";

    private void askLines() {
        final long down = steerDown;
        steer.asking();
        evaluateJavascript(LINES_JS, v -> {
            if (v == null || down != steerDown) return;
            steer.lines(v.contains("s"), v.contains("e"));
            lastLines = v;
        });
    }

    /** The anchor and the steering move Chrome sees before e (LongPressSteer). */
    private void steerFirst(MotionEvent e) {
        float[] p = steer.points();
        moveTo(e, p[0], p[1], 2);
        moveTo(e, p[2], p[3], 1);
        lastSteer = (p[3] != p[1] ? (p[3] > p[1] ? "down" : "up") : (p[2] > p[0] ? "right" : "left"));
    }

    /** e handed on, moved by the steering shift of this touch (none when nothing was steered). */
    private boolean shifted(MotionEvent e) {
        float[] d = steer.shift();
        if (d[0] == 0f && d[1] == 0f) return edged(e);
        MotionEvent m = MotionEvent.obtain(e);
        m.offsetLocation(d[0], d[1]);
        try { return edged(m); } finally { m.recycle(); }
    }

    /**
     * Selecting past the edge (wizard-ux issue 3178). Chrome's own long-press drag has no edge scroll, and past the
     * thread's edge the finger is over the pinned header or composer, where Chrome put the selection's end. Once a
     * long-press has selected, the page is asked for the band of the thread it sees (WosSelMenu.band()); the finger
     * Chrome is shown stays inside it, and while the finger is at the band's top or bottom the thread scrolls a step
     * each frame and Chrome is shown the finger again, so the selection keeps growing. Chrome's selection handles are
     * drawn in their own window, so their drags never come here (nor to the page): see modeHidden.
     */
    private void edgeTouch(MotionEvent e, boolean selected) {
        int a = e.getActionMasked();
        if (a == MotionEvent.ACTION_DOWN) {
            handleStop();
            edge = null; edgeOn = false; edgeUp = false; edgeDown = e.getDownTime();
            lastEdge = "down";
            return;
        }
        if (e.getDownTime() != edgeDown) return;
        if (a == MotionEvent.ACTION_POINTER_DOWN) { edgeOn = false; edge = null; return; }
        if (a == MotionEvent.ACTION_UP || a == MotionEvent.ACTION_CANCEL) { edgeUp = true; return; } // the lift is still held inside the band
        if (a != MotionEvent.ACTION_MOVE || !edgeScroll || downEditable) return;
        edgeX = e.getX(); edgeY = e.getY();
        if (selected && !edgeOn) { edgeOn = true; lastEdge += " long-press"; askEdge(); }
        if (edgeOn && edge != null && !edgeTicking && !edgeUp && edge.speed(edgeY) != 0) { edgeTicking = true; postOnAnimation(this::edgeTick); }
    }

    /** The page's band for this long-press drag. */
    private void askEdge() {
        final long down = edgeDown;
        evaluateJavascript("(window.WosSelMenu&&WosSelMenu.band&&WosSelMenu.band())||null", v -> {
            if (down != edgeDown) return;
            EdgeDrag b = EdgeDrag.parse(v);
            if (b == null) return;
            edge = b; lastEdge += " band";
            if (!edgeTicking && !edgeUp && b.speed(edgeY) != 0) { edgeTicking = true; postOnAnimation(this::edgeTick); }
        });
    }

    /** One frame at the edge: scroll the selection's scroller, then show Chrome the finger again there. */
    private void edgeTick() {
        edgeTicking = false;
        final EdgeDrag b = edge;
        if (!edgeOn || edgeUp || b == null) return;
        float v = b.speed(edgeY);
        if (v == 0) return;
        final long down = edgeDown;
        edgeTicking = true;
        evaluateJavascript("(window.WosSelMenu&&WosSelMenu.edgeScroll&&WosSelMenu.edgeScroll(" + Math.round(v) + "))||0", r -> {
            edgeTicking = false;
            if (down != edgeDown || !edgeOn || edgeUp) return;
            if (r == null || "0".equals(r) || "null".equals(r)) { lastEdge += " end"; return; } // the end of the thread
            if (!lastEdge.endsWith(" scroll")) lastEdge += " scroll";
            long now = SystemClock.uptimeMillis();
            MotionEvent m = MotionEvent.obtain(down, now, MotionEvent.ACTION_MOVE, edgeX + ((now / 16) % 2), b.clamp(edgeY), 0);
            m.setSource(android.view.InputDevice.SOURCE_TOUCHSCREEN);
            try { super.dispatchTouchEvent(m); } finally { m.recycle(); }
            edgeTicking = true;
            postOnAnimation(this::edgeTick);
        });
    }

    /** e handed to Chrome, held inside the band during a selection drag (never on the header or the composer). */
    private boolean edged(MotionEvent e) {
        EdgeDrag b = edge;
        int a = e.getActionMasked();
        if (!edgeOn || b == null || e.getDownTime() != edgeDown || (a != MotionEvent.ACTION_MOVE && a != MotionEvent.ACTION_UP)) return super.dispatchTouchEvent(e);
        float y = b.clamp(e.getY());
        if (y == e.getY()) return super.dispatchTouchEvent(e);
        MotionEvent m = MotionEvent.obtain(e);
        m.offsetLocation(0, y - e.getY());
        try { return super.dispatchTouchEvent(m); } finally { m.recycle(); }
    }

    /** One move of the only finger to (x, y), just before e. */
    private void moveTo(MotionEvent e, float x, float y, long before) {
        long t = Math.max(e.getDownTime(), e.getEventTime() - before);
        MotionEvent m = MotionEvent.obtain(e.getDownTime(), t, MotionEvent.ACTION_MOVE, x, y, e.getMetaState());
        m.setSource(e.getSource());
        try { super.dispatchTouchEvent(m); } finally { m.recycle(); }
    }

    @Override
    public ActionMode startActionMode(ActionMode.Callback cb, int type) {
        modeAt = SystemClock.uptimeMillis();
        ActionMode m = super.startActionMode(type == ActionMode.TYPE_FLOATING && ours() ? new Quiet(cb) : cb, type);
        return m != null && type == ActionMode.TYPE_FLOATING ? new Watched(m, this) : m;
    }

    /**
     * Chrome's selection handle dragged to the edge (wizard-ux issue 3178). The handles are drawn in their own window,
     * so their touches never come here, but Chrome hides its toolbar for as long as a handle is dragged (hide(2000),
     * repeated) and, when the finger lifts, finishes it (and starts a new one) or shows it again (a short hide). A long hide with no finger down on this view is a
     * handle drag: each frame the page (WosSelMenu.handleTick) scrolls the thread while the selection's moving end is
     * at the edge or past it, and when the drag ends (handleEdge(0)) puts the end on the word under the finger.
     */
    private boolean handleOn;
    private int handleGen, handleTicks;

    private long handleAt, shortAt;

    void modeHidden(long ms) {
        boolean touching = edgeDown != 0 && !edgeUp;
        if (handleOn || ms >= 1000) lastEdge += " h" + ms + "@" + (SystemClock.uptimeMillis() - handleAt);
        if (ms < 1000) { // shown again: the lift, unless Chrome hides it again right away (the drag goes on)
            if (!handleOn) return;
            final long at = shortAt = SystemClock.uptimeMillis();
            postDelayed(() -> { if (shortAt == at) handleStop(); }, 400);
            return;
        }
        shortAt = 0;
        if (handleOn || touching || !edgeScroll || downEditable) return;
        handleOn = true; handleAt = SystemClock.uptimeMillis(); handleTicks = 0;
        final int gen = ++handleGen;
        lastEdge = "handle";
        evaluateJavascript("(window.WosSelMenu&&WosSelMenu.handleEdge&&WosSelMenu.handleEdge(1))||0", v -> {
            if (gen != handleGen || !handleOn) return;
            if (!"1".equals(v)) { handleOn = false; return; }
            lastEdge += " band";
            postOnAnimation(() -> handleTick(gen));
        });
    }

    void handleStop() {
        if (!handleOn) return;
        handleOn = false; handleGen++;
        lastEdge += " lift@" + (SystemClock.uptimeMillis() - handleAt) + " ticks " + handleTicks;
        evaluateJavascript("window.WosSelMenu&&WosSelMenu.handleEdge&&WosSelMenu.handleEdge(0)", null);
    }

    private void handleTick(int gen) {
        if (gen != handleGen || !handleOn) return;
        if (SystemClock.uptimeMillis() - handleAt > 20_000) { handleStop(); return; } // never a lift seen: stop anyway
        evaluateJavascript("(window.WosSelMenu&&WosSelMenu.handleTick&&WosSelMenu.handleTick())||0", r -> {
            if (gen != handleGen || !handleOn) return;
            if (handleTicks++ < 40) lastEdge += " " + r;
            postOnAnimation(() -> handleTick(gen));
        });
    }

    /** Chrome's floating toolbar, unchanged, except that its hide() and finish() are seen here (handle drags). */
    static final class Watched extends ActionMode {
        private final ActionMode m;
        private final SelectionWebView v;
        Watched(ActionMode m, SelectionWebView v) { this.m = m; this.v = v; setType(m.getType()); }
        @Override public void hide(long ms) { m.hide(ms); v.modeHidden(ms); }
        @Override public void finish() { lastEdge += " finish"; v.handleStop(); m.finish(); }
        @Override public void setTitle(CharSequence t) { m.setTitle(t); }
        @Override public void setTitle(int r) { m.setTitle(r); }
        @Override public void setSubtitle(CharSequence t) { m.setSubtitle(t); }
        @Override public void setSubtitle(int r) { m.setSubtitle(r); }
        @Override public void setCustomView(View c) { m.setCustomView(c); }
        @Override public void invalidate() { m.invalidate(); }
        @Override public void invalidateContentRect() { m.invalidateContentRect(); }
        @Override public void onWindowFocusChanged(boolean f) { m.onWindowFocusChanged(f); }
        @Override public Menu getMenu() { return m.getMenu(); }
        @Override public CharSequence getTitle() { return m.getTitle(); }
        @Override public CharSequence getSubtitle() { return m.getSubtitle(); }
        @Override public View getCustomView() { return m.getCustomView(); }
        @Override public android.view.MenuInflater getMenuInflater() { return m.getMenuInflater(); }
        @Override public void setTag(Object t) { m.setTag(t); }
        @Override public Object getTag() { return m.getTag(); }
        @Override public void setTitleOptionalHint(boolean o) { m.setTitleOptionalHint(o); }
        @Override public boolean getTitleOptionalHint() { return m.getTitleOptionalHint(); }
        @Override public boolean isTitleOptional() { return m.isTitleOptional(); }
    }

    @Override
    public ActionMode startActionMode(ActionMode.Callback cb) {
        modeAt = SystemClock.uptimeMillis();
        return super.startActionMode(ours() ? new Quiet(cb) : cb);
    }

    /** The stock selection callback with every menu item removed: the selection lives, the toolbar has nothing to show. */
    static final class Quiet extends ActionMode.Callback2 {
        private final ActionMode.Callback cb;
        Quiet(ActionMode.Callback cb) { this.cb = cb; }
        @Override public boolean onCreateActionMode(ActionMode m, Menu menu) { boolean r = cb.onCreateActionMode(m, menu); menu.clear(); return r; }
        @Override public boolean onPrepareActionMode(ActionMode m, Menu menu) { cb.onPrepareActionMode(m, menu); menu.clear(); return true; }
        @Override public boolean onActionItemClicked(ActionMode m, MenuItem item) { return cb.onActionItemClicked(m, item); }
        @Override public void onDestroyActionMode(ActionMode m) { cb.onDestroyActionMode(m); }
        @Override public void onGetContentRect(ActionMode m, View v, Rect out) {
            if (cb instanceof ActionMode.Callback2) ((ActionMode.Callback2) cb).onGetContentRect(m, v, out); else super.onGetContentRect(m, v, out);
        }
    }
}
