package ai.wizards.os;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import com.google.zxing.BarcodeFormat;
import com.journeyapps.barcodescanner.BarcodeView;
import com.journeyapps.barcodescanner.CameraPreview;
import com.journeyapps.barcodescanner.DefaultDecoderFactory;
import com.journeyapps.barcodescanner.Size;

import java.util.Collections;

/**
 * Full-screen QR scanner for Connect (replaces zxing's stock CaptureActivity, whose sideways camera, red laser and
 * "camera problem" dialog didn't look like Wizard). A dimmed camera with one rounded window, a short hint saying
 * where the code is on the Mac, and a small "Enter address instead" link. Back (or ‹) returns RESULT_CANCELED.
 * Results: RESULT_OK + EXTRA_TEXT (the scanned text), or RESULT_MANUAL when the owner chose to type the address.
 */
public final class ScanActivity extends Activity {
    public static final String EXTRA_TEXT = "text";
    public static final int RESULT_MANUAL = RESULT_FIRST_USER;
    private static final int CAMERA_REQUEST = 7;

    private BarcodeView camera;
    private TextView hint;
    private boolean done;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(Color.TRANSPARENT); getWindow().setNavigationBarColor(Color.TRANSPARENT);
        if (android.os.Build.VERSION.SDK_INT >= 30) getWindow().setDecorFitsSystemWindows(false);
        else getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);

        FrameLayout root = new FrameLayout(this); root.setBackgroundColor(Color.BLACK);
        camera = new BarcodeView(this);
        int window = Math.min(dp(260), Math.round(Math.min(getResources().getDisplayMetrics().widthPixels, getResources().getDisplayMetrics().heightPixels) * 0.62f));
        camera.setFramingRectSize(new Size(window, window));
        camera.setDecoderFactory(new DefaultDecoderFactory(Collections.singletonList(BarcodeFormat.QR_CODE)));
        camera.addStateListener(new CameraPreview.StateListener() {
            @Override public void previewSized() { }
            @Override public void previewStarted() { }
            @Override public void previewStopped() { }
            @Override public void cameraError(Exception e) { noCamera("The camera isn't available right now."); }
            @Override public void cameraClosed() { }
        });
        root.addView(camera, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        root.addView(new Window(this, window), new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        // Chrome over the camera: back + title at the top, hint + manual link at the bottom.
        LinearLayout chrome = new LinearLayout(this); chrome.setOrientation(LinearLayout.VERTICAL);
        root.addView(chrome, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        LinearLayout top = new LinearLayout(this); top.setGravity(Gravity.CENTER_VERTICAL); top.setPadding(dp(16), dp(12), dp(16), 0);
        TextView back = text("‹", 26, Color.WHITE, false); back.setGravity(Gravity.CENTER); back.setPadding(0, 0, 0, dp(3));
        back.setBackground(pill(Color.argb(110, 0, 0, 0), Color.argb(60, 255, 255, 255)));
        back.setContentDescription("Back"); back.setOnClickListener(v -> cancel());
        top.addView(back, new LinearLayout.LayoutParams(dp(44), dp(44)));
        TextView title = text("Scan your Wizard's code", 17, Color.WHITE, true); title.setGravity(Gravity.CENTER);
        top.addView(title, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        top.addView(new View(this), new LinearLayout.LayoutParams(dp(44), dp(44)));
        chrome.addView(top);
        chrome.addView(new View(this), new LinearLayout.LayoutParams(1, 0, 1));

        LinearLayout bottom = new LinearLayout(this); bottom.setOrientation(LinearLayout.VERTICAL); bottom.setGravity(Gravity.CENTER_HORIZONTAL);
        bottom.setPadding(dp(24), 0, dp(24), dp(20));
        hint = text("Find the code on your Mac in\nWizard › Settings › Phones\u00a0&\u00a0devices", 15, Color.WHITE, false);
        hint.setGravity(Gravity.CENTER); hint.setMaxWidth(dp(340)); hint.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        hint.setShadowLayer(dp(6), 0, 0, Color.argb(160, 0, 0, 0));
        bottom.addView(hint, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        TextView manual = text("Enter address instead", 15, Color.WHITE, true); manual.setGravity(Gravity.CENTER);
        manual.setPadding(dp(18), 0, dp(18), 0);
        manual.setBackground(pill(Color.argb(110, 0, 0, 0), Color.argb(60, 255, 255, 255)));
        manual.setOnClickListener(v -> { if (done) return; done = true; setResult(RESULT_MANUAL); finish(); overridePendingTransition(android.R.anim.fade_in, android.R.anim.fade_out); });
        LinearLayout.LayoutParams ml = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(44)); ml.topMargin = dp(18);
        bottom.addView(manual, ml);
        chrome.addView(bottom);

        root.setOnApplyWindowInsetsListener((v, in) -> {
            int l, t, r, b;
            if (android.os.Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets bars = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                l = bars.left; t = bars.top; r = bars.right; b = bars.bottom;
            } else { l = in.getSystemWindowInsetLeft(); t = in.getSystemWindowInsetTop(); r = in.getSystemWindowInsetRight(); b = in.getSystemWindowInsetBottom(); }
            chrome.setPadding(l, t, r, b);
            return in;
        });
        setContentView(root);
        if (android.os.Build.VERSION.SDK_INT >= 30) {
            android.view.WindowInsetsController bars = getWindow().getInsetsController();
            if (bars != null) bars.setSystemBarsAppearance(0, android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS);
        }
        if (android.os.Build.VERSION.SDK_INT >= 33) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::cancel);
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED && state == null)
            requestPermissions(new String[]{ Manifest.permission.CAMERA }, CAMERA_REQUEST);
        camera.decodeSingle(result -> {
            if (done || result == null || result.getText() == null) return;
            done = true;
            setResult(RESULT_OK, new Intent().putExtra(EXTRA_TEXT, result.getText()));
            finish(); overridePendingTransition(android.R.anim.fade_in, android.R.anim.fade_out);
        });
    }

    private void cancel() { if (done) return; done = true; setResult(RESULT_CANCELED); finish(); overridePendingTransition(android.R.anim.fade_in, android.R.anim.fade_out); }
    @Override public void onBackPressed() { cancel(); }

    private void noCamera(String why) {
        hint.setText(why + " You can type your Wizard's address instead.");
    }
    @Override public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(request, permissions, results);
        if (request != CAMERA_REQUEST) return;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) camera.resume();
        else noCamera("Wizard needs the camera to scan the code.");
    }
    @Override protected void onResume() {
        super.onResume();
        if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) camera.resume();
    }
    @Override protected void onPause() { camera.pause(); super.onPause(); }

    private int dp(float v) { return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics())); }
    private TextView text(String value, float sp, int colour, boolean medium) {
        TextView t = new TextView(this); t.setText(value); t.setTextSize(sp); t.setTextColor(colour); t.setLineSpacing(0, 1.15f);
        t.setTypeface(medium ? Typeface.create("sans-serif-medium", Typeface.NORMAL) : Typeface.DEFAULT); return t;
    }
    private static GradientDrawable pill(int fill, int stroke) {
        GradientDrawable g = new GradientDrawable(); g.setColor(fill); g.setCornerRadius(9999); g.setStroke(2, stroke); return g;
    }

    /** The dimmed camera with one clear rounded window (where BarcodeView decodes) and accent corner marks. */
    private static final class Window extends View {
        private final int size;
        private final Paint dim = new Paint(Paint.ANTI_ALIAS_FLAG), mark = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Path path = new Path();
        private final RectF hole = new RectF();
        Window(Context c, int size) {
            super(c); this.size = size;
            dim.setColor(Color.argb(150, 0, 0, 0));
            mark.setStyle(Paint.Style.STROKE); mark.setStrokeCap(Paint.Cap.ROUND); mark.setColor(Color.WHITE);
            mark.setStrokeWidth(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, 4, c.getResources().getDisplayMetrics()));
            setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        }
        @Override protected void onDraw(Canvas canvas) {
            float w = getWidth(), h = getHeight(), r = size * 0.09f;
            hole.set((w - size) / 2f, (h - size) / 2f, (w + size) / 2f, (h + size) / 2f);
            path.reset(); path.setFillType(Path.FillType.EVEN_ODD);
            path.addRect(0, 0, w, h, Path.Direction.CW); path.addRoundRect(hole, r, r, Path.Direction.CW);
            canvas.drawPath(path, dim);
            // Four rounded corner marks just outside the window.
            float o = mark.getStrokeWidth() / 2f, len = size * 0.16f;
            RectF f = new RectF(hole.left - o, hole.top - o, hole.right + o, hole.bottom + o);
            Path m = new Path();
            m.moveTo(f.left, f.top + len); m.lineTo(f.left, f.top + r); m.quadTo(f.left, f.top, f.left + r, f.top); m.lineTo(f.left + len, f.top);
            m.moveTo(f.right - len, f.top); m.lineTo(f.right - r, f.top); m.quadTo(f.right, f.top, f.right, f.top + r); m.lineTo(f.right, f.top + len);
            m.moveTo(f.right, f.bottom - len); m.lineTo(f.right, f.bottom - r); m.quadTo(f.right, f.bottom, f.right - r, f.bottom); m.lineTo(f.right - len, f.bottom);
            m.moveTo(f.left + len, f.bottom); m.lineTo(f.left + r, f.bottom); m.quadTo(f.left, f.bottom, f.left, f.bottom - r); m.lineTo(f.left, f.bottom - len);
            canvas.drawPath(m, mark);
        }
    }
}
