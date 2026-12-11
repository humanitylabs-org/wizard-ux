package ai.wizards.os.recording;

/**
 * How long the recorder keeps WizardOS awake ("Sending to Wizard…") after a take stops (wizard-ux issue 2801).
 *
 * A voice note sat unsent for 26 minutes: the hold ended as soon as the page had the take saved on the phone
 * (recDone), so the phone locked, Android froze the app, and the transcription and the run waited until Wizard was
 * opened again. Now the page also says while a message is still on its way (sendHold), and the hold lasts until it
 * is sent. Pure, so it is tested on the JVM.
 */
public final class SendHold {
    /** The page has this long to take the stopped take into its outbox (as before). */
    public static final long SAVE_MS = 120_000;
    /** A send is never held longer than this (a long note's upload plus up to 180 s of transcription, with retries). */
    public static final long MAX_MS = 15 * 60_000;
    /** After recDone, how long to wait for the page's sendHold (an older page never sends one). */
    public static final long GRACE_MS = 5_000;
    /** How often a running hold looks again. */
    public static final long TICK_MS = 5_000;

    private SendHold() { }

    /**
     * @param heldMs  since the take stopped and the hold began
     * @param safe    the page has the take saved (recDone)
     * @param safeMs  since recDone (ignored when not safe)
     * @param sending the page says a message is still on its way
     * @return true to keep the hold, false to let WizardOS go
     */
    public static boolean keep(long heldMs, boolean safe, long safeMs, boolean sending) {
        if (heldMs >= MAX_MS) return false;
        if (sending) return true;
        if (!safe) return heldMs < SAVE_MS;
        return safeMs < GRACE_MS;
    }
}
