package ai.wizards.os.update;

import android.content.Context;

/** The Google Play build has no background update check: Google Play updates WizardOS. */
final class UpdateJob {
    private UpdateJob() {}

    static void schedule(Context c) {}
}
