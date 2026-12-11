package ai.wizards.os.update;

import android.app.Activity;
import android.app.job.JobScheduler;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.util.Log;

import org.json.JSONException;
import org.json.JSONObject;

import ai.wizards.os.BuildConfig;
import ai.wizards.os.device.DeviceBridge;

/**
 * The Google Play build's updater: Google Play alone installs and updates WizardOS (Play's Device and Network Abuse
 * policy forbids an app updating itself any other way). No feed, download, installer, background job or signer pin;
 * the sideload build's {@code Updater} has all of that. Same public surface, so the shared code is unchanged.
 */
public final class Updater {
    static final String TAG = "WizardUpdate";
    public static final String ACTION_UPDATE = "ai.wizards.os.action.UPDATE";
    /** The sideload build's background jobs (UpdateJob 7611, AppsUpdateJob 7621): gone once a phone moves to Play. */
    static final int[] SIDELOAD_JOBS = {7611, 7621};

    private Updater() {}

    public static void attach(Activity a, DeviceBridge b) { cancelSideloadJobs(a); }
    public static void detach(Activity a) {}

    /** {@code state: "play"}: no update banner; Settings says Google Play updates WizardOS. */
    public static String state() {
        JSONObject o = new JSONObject();
        try {
            o.put("state", "play").put("distribution", "play").put("installed", BuildConfig.VERSION_NAME)
                    .put("installedCode", BuildConfig.VERSION_CODE).put("meetingResumeAfterUpdate", true);
        } catch (JSONException ignored) { }
        return o.toString();
    }

    public static void onResume(Activity a) {}
    public static void onStop(Activity a) {}
    public static void onIntent(Activity a, Intent i) {}
    public static void check(Context c) {}
    public static void check(Context c, Runnable done) { if (done != null) done.run(); }

    /** "Update" in Settings or on the start card opens WizardOS in Google Play. */
    public static void install(Activity a) {
        String pkg = a.getPackageName();
        try {
            a.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=" + pkg)).setPackage("com.android.vending"));
        } catch (ActivityNotFoundException | SecurityException e) {
            try { a.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=" + pkg))); }
            catch (ActivityNotFoundException | SecurityException e2) { Log.w(TAG, "no store or browser: " + e2); }
        }
    }

    /** A Wizard switch still never strands a take, however WizardOS was installed. */
    public static boolean recording(Context c) { return CaptureFence.recording(c); }
    public static boolean takeActive(Context c) { return CaptureFence.takeActive(c); }

    /** Google Play replaced the app: nothing of the updater's to finish (UpdateBoot still resumes a meeting). */
    static void onReplaced(Context c) {}

    private static void cancelSideloadJobs(Context c) {
        JobScheduler js = c.getSystemService(JobScheduler.class);
        if (js == null) return;
        for (int id : SIDELOAD_JOBS) {
            try { js.cancel(id); } catch (RuntimeException e) { Log.i(TAG, "job " + id + ": " + e); }
        }
    }
}
