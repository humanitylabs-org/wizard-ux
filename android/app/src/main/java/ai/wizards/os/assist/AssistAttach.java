package ai.wizards.os.assist;

import android.content.Context;

/**
 * Old side-button switch copies in the "assist" preferences, dropped once. Camera and Attach on the corner orb (wizard-os
 * issue 655) are on for everyone; Android apps 0.10.49 to 0.10.65 kept a copy of wizard/assist-attach (key "attach").
 * The side button opening Messenger's Agent chat (wizard-ux issue 1528, wizard/assist-agent-note) was dropped; Android
 * apps 0.10.64 to 0.10.88 kept a copy of it (key "agent-note").
 */
public final class AssistAttach {
    private static final String OLD_PREFS = "assist";
    private static final String[] OLD_KEYS = {"attach", "agent-note"};

    private AssistAttach() { }

    public static void forgetOldSwitch(Context c) {
        android.content.SharedPreferences p = c.getApplicationContext().getSharedPreferences(OLD_PREFS, Context.MODE_PRIVATE);
        android.content.SharedPreferences.Editor e = null;
        for (String k : OLD_KEYS) if (p.contains(k)) { if (e == null) e = p.edit(); e.remove(k); }
        if (e != null) e.apply();
    }
}
