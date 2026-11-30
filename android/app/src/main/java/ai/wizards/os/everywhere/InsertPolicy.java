package ai.wizards.os.everywhere;

import android.view.accessibility.AccessibilityNodeInfo;

/** When dictated words count as typed and when the clipboard paste fallback may run (pure, unit-tested). */
final class InsertPolicy {
    private InsertPolicy() {}

    enum Outcome { TYPED, TRY_CLIPBOARD }

    /** Verification of native editors: short steps, early exit, hard cap. */
    static final int VERIFY_STEP_MS = 25;
    static final int VERIFY_CAP_MS = 300;

    /**
     * ic.commitText returns nothing, so after it the field itself is the only evidence. Web editors (Notes) and
     * unknown nodes publish text to accessibility late: trust the commit at once. Reliable native editors are
     * checked: text changed means typed; text that cannot be read back is trusted; text verifiably unchanged at the
     * cap means a stale or rejected InputConnection, so the words go to the clipboard strategy.
     * No InputConnection, or a commit that threw, leaves the words untyped.
     */
    static Outcome afterCommit(boolean icAvailable, boolean commitIssued, boolean webEditor,
                               boolean verifiable, boolean textChanged) {
        if (!icAvailable || !commitIssued) return Outcome.TRY_CLIPBOARD;
        if (webEditor || !verifiable || textChanged) return Outcome.TYPED;
        return Outcome.TRY_CLIPBOARD;
    }

    /**
     * Whether to read a field back after the commit (and so whether the paste fallback can run at all): only a native
     * editor whose text was readable before, and only when it is the field that has the cursor now. The cached field
     * can belong to another app or be an old one; the words went where the cursor is, so reading that other field
     * would always look unchanged and paste the words a second time (wizard-ux#2132).
     */
    static boolean verifyAfterCommit(boolean webEditor, boolean textReadableBefore, boolean isCursorField) {
        return !webEditor && textReadableBefore && isCursorField;
    }

    /**
     * One dictated take types its words at most once (wizard-ux#2132). A take already typed in this run is skipped; a
     * take whose typing had started when the app died is put on the clipboard on its retry instead of typed again.
     */
    enum Take { TYPE, COPY, SKIP }

    static Take forTake(boolean typedThisRun, boolean typingStartedBefore) {
        if (typedThisRun) return Take.SKIP;
        return typingStartedBefore ? Take.COPY : Take.TYPE;
    }

    /** The clipboard paste is only for words that were not typed. */
    static boolean clipboardAllowed(boolean icAvailable, boolean commitIssued, boolean webEditor,
                                    boolean verifiable, boolean textChanged) {
        return afterCommit(icAvailable, commitIssued, webEditor, verifiable, textChanged) == Outcome.TRY_CLIPBOARD;
    }

    /** WebView / contenteditable nodes publish text to accessibility late, so reading it back proves nothing. */
    static boolean isWebEditorClass(CharSequence className) {
        return className != null && className.toString().startsWith("android.webkit.WebView");
    }

    /** Walks up a few parents looking for a WebView; cheap (no tree search). */
    static boolean isWebEditor(AccessibilityNodeInfo node) {
        AccessibilityNodeInfo n = node;
        for (int i = 0; n != null && i < 24; i++) {
            if (isWebEditorClass(n.getClassName())) return true;
            n = n.getParent();
        }
        return false;
    }
}
