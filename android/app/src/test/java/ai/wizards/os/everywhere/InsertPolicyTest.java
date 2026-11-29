package ai.wizards.os.everywhere;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.nio.file.Files;
import java.nio.file.Paths;
import org.junit.Test;

/** Typed dictation never pops the clipboard in web editors, stays fast in native ones, and is not lost when rejected. */
public class InsertPolicyTest {
    private static final InsertPolicy.Outcome TYPED = InsertPolicy.Outcome.TYPED;
    private static final InsertPolicy.Outcome CLIP = InsertPolicy.Outcome.TRY_CLIPBOARD;

    @Test public void webEditorIsTypedWithoutVerification() {
        assertEquals(TYPED, InsertPolicy.afterCommit(true, true, true, false, false));
        assertFalse(InsertPolicy.clipboardAllowed(true, true, true, false, false));
    }

    @Test public void nativeEditorWithChangedTextIsTyped() {
        assertEquals(TYPED, InsertPolicy.afterCommit(true, true, false, true, true));
    }

    @Test public void nativeEditorWithUnreadableTextIsTrusted() {
        assertEquals(TYPED, InsertPolicy.afterCommit(true, true, false, false, false));
    }

    @Test public void nativeEditorUnchangedAtCapFallsBackToClipboard() {
        assertEquals(CLIP, InsertPolicy.afterCommit(true, true, false, true, false));
        assertTrue(InsertPolicy.clipboardAllowed(true, true, false, true, false));
    }

    @Test public void commitThatThrewMayFallBack() {
        assertEquals(CLIP, InsertPolicy.afterCommit(true, false, false, false, false));
        assertEquals(CLIP, InsertPolicy.afterCommit(true, false, true, false, false));
    }

    @Test public void noInputConnectionAllowsClipboard() {
        assertEquals(CLIP, InsertPolicy.afterCommit(false, false, true, false, false));
        assertTrue(InsertPolicy.clipboardAllowed(false, false, true, false, false));
    }

    @Test public void webEditorClassIsRecognised() {
        assertTrue(InsertPolicy.isWebEditorClass("android.webkit.WebView"));
        assertFalse(InsertPolicy.isWebEditorClass("android.widget.EditText"));
        assertFalse(InsertPolicy.isWebEditorClass(null));
    }

    @Test public void verificationIsShortStepsWithAnEarlyCap() {
        assertTrue(InsertPolicy.VERIFY_STEP_MS <= 25);
        assertTrue(InsertPolicy.VERIFY_CAP_MS <= 300);
    }

    @Test public void insertTextIsCheapBeforeCommitAndWaitsOnlyForNativeEditorsAfterIt() throws Exception {
        String kb = new String(Files.readAllBytes(Paths.get(System.getProperty("user.dir"),
                "src/main/java/ai/wizards/os/everywhere/WizardKeyboardService.java")), "UTF-8");
        int start = kb.indexOf("public boolean insertText(");
        int end = kb.indexOf("private volatile Runnable pendingRestore");
        String body = kb.substring(start, end);
        int commit = body.indexOf("ic.commitText(");
        int sleep = body.indexOf("Thread.sleep(");
        int web = body.indexOf("InsertPolicy.isWebEditor(node)");
        int clip = body.indexOf("setPrimaryClip(");
        assertTrue(commit > 0 && clip > commit);
        assertTrue("sleep only after the commit and the web-editor check", sleep > web && web > commit);
        assertFalse("no tree walk before the commit", body.substring(0, commit).contains("findEditable()"));
        assertFalse("no sleep before the commit", body.substring(0, commit).contains("Thread.sleep"));
        assertTrue("fallback is gated by the policy", body.indexOf("InsertPolicy.afterCommit(") > sleep
                && body.indexOf("InsertPolicy.afterCommit(") < clip);
    }

    // wizard-ux#2132: Messenger in the WizardOS app got the whole message twice. The cached field was another app's
    // (it is only updated for other apps), so it never changed and the paste fallback typed the words again.
    @Test public void onlyTheFieldWithTheCursorIsReadBack() {
        assertTrue(InsertPolicy.verifyAfterCommit(false, true, true));
        assertFalse("another app's or an old field: the commit is trusted", InsertPolicy.verifyAfterCommit(false, true, false));
        assertFalse(InsertPolicy.verifyAfterCommit(true, true, true));
        assertFalse(InsertPolicy.verifyAfterCommit(false, false, true));
        // Not read back means not verifiable: typed, and the clipboard is never touched.
        assertEquals(TYPED, InsertPolicy.afterCommit(true, true, false, false, false));
        assertFalse(InsertPolicy.clipboardAllowed(true, true, false, false, false));
    }

    @Test public void oneTakeTypesOnce() {
        assertEquals(InsertPolicy.Take.TYPE, InsertPolicy.forTake(false, false));
        assertEquals("a second delivery of a typed take", InsertPolicy.Take.SKIP, InsertPolicy.forTake(true, false));
        assertEquals(InsertPolicy.Take.SKIP, InsertPolicy.forTake(true, true));
        assertEquals("a retry after the app died mid-typing", InsertPolicy.Take.COPY, InsertPolicy.forTake(false, true));
    }

    @Test public void insertTextReadsBackOnlyTheCursorFieldAndTakesAreTypedOnce() throws Exception {
        String root = System.getProperty("user.dir") + "/src/main/java/ai/wizards/os/everywhere/";
        String kb = new String(Files.readAllBytes(Paths.get(root + "WizardKeyboardService.java")), "UTF-8");
        String body = kb.substring(kb.indexOf("public boolean insertText("), kb.indexOf("private volatile Runnable pendingRestore"));
        int commit = body.indexOf("ic.commitText("), cursor = body.indexOf("node.equals(findEditable())");
        int gate = body.indexOf("InsertPolicy.verifyAfterCommit("), sleep = body.indexOf("Thread.sleep(");
        assertTrue("the cursor field is found after the commit", cursor > commit);
        assertTrue("and gates the read-back", gate > cursor && sleep > gate);
        String svc = new String(Files.readAllBytes(Paths.get(root + "EverywhereService.java")), "UTF-8");
        String dict = svc.substring(svc.indexOf("public void onDictated("), svc.indexOf("private String lastInserted"));
        assertTrue(dict.indexOf("InsertPolicy.forTake(") > 0 && dict.indexOf("InsertPolicy.forTake(") < dict.indexOf("k.insertText(text)"));
        assertTrue(dict.contains("rememberTyped(it.id)"));
        String ob = new String(Files.readAllBytes(Paths.get(root + "EverywhereOutbox.java")), "UTF-8");
        int mark = ob.indexOf("it.typedBefore = it.typeStarted; it.typeStarted = true; save();");
        assertTrue("saved before the listeners type", mark > 0 && mark < ob.indexOf("l.onDictated(it, words)"));
        assertTrue(ob.contains(".put(\"typeStarted\", typeStarted)") && ob.contains("it.typeStarted = o.optBoolean(\"typeStarted\")"));
    }
}
