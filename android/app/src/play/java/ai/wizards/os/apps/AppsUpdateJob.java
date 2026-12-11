package ai.wizards.os.apps;

import android.content.Context;

/** The Google Play build has no app update job: Google Play updates the apps it installed. */
public final class AppsUpdateJob {
    private AppsUpdateJob() {}

    public static void schedule(Context c) {}
}
