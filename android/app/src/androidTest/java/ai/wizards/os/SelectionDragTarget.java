package ai.wizards.os;

import android.app.Activity;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

/**
 * Test APK only: a window holding the app's own SelectionWebView with the page's WizardOSNative.selection bridge, for
 * LongPressDragScenario (wizard-ux issue 3018). Real Android WebView touch selection, no box needed.
 */
public class SelectionDragTarget extends Activity {
    static volatile SelectionDragTarget last;
    SelectionWebView web;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        web = new SelectionWebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.addJavascriptInterface(new Object() {
            @JavascriptInterface public void selection(int s) { web.selectionState(s); }
        }, "WizardOSNative");
        setContentView(web);
        last = this;
    }

    WebView webForQa() { return web; }
}
