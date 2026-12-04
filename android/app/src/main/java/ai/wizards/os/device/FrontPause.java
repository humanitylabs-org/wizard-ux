package ai.wizards.os.device;

/**
 * The phone's native background loops (reply watcher, unread badge, app notifications) rest while WizardOS is on
 * screen (wizard-ux issue 2333). The shell already shows the same runs, counts and notes then, and nothing they read
 * may be posted while the app is in front, so each read only woke the radio. Leaving the app (DeviceBridge.onStop)
 * restarts them at once: the first read runs straight away with front rules (what came in meanwhile was on screen,
 * so it is marked seen, not posted), then each loop keeps its own background interval. Pure rules, JVM-tested.
 */
public final class FrontPause {
    private FrontPause() {}

    /** A loop reads the box only while WizardOS is not on screen. */
    public static boolean reads(boolean front) { return !front; }

    /** The loop's next run in ms: its own interval in the background; -1 (stopped) in front, as leaving restarts it. */
    public static long next(boolean front, long interval) { return front ? -1 : Math.max(0, interval); }

    /** Delay of the first read after leaving the app: none, so a badge or a waiting reply is current at once. */
    public static final long CATCH_UP_MS = 0;
}
