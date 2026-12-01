package ai.wizards.os.notify;

/**
 * One quiet notification for the phone's line to the box (humanitylabs-org/notifications issue 34, switch
 * wizard/phone-quiet-push, off by default): the plain-Java rules, so the JVM tests run the exact choices the phone
 * makes ({@link AppPush} and badge/UnreadNotification do the Android part).
 *
 * Android only keeps the no-Google push line ({@link AppPush}) open from a foreground service, and a foreground
 * service must show a notification. Off: it shows its own "Ready for app notifications" line (id {@link #PUSH_ID}),
 * next to the separate silent Messenger Unread notification (id {@link #UNREAD_ID}). On: the service shows the
 * Unread notification itself, under the Unread id, so the owner sees one line: the Messenger unread count when
 * something is unread, and a bare line with no words on the minimised silent channel when nothing is.
 */
public final class QuietPushPolicy {
    private QuietPushPolicy() {}

    /** The shell switch the main page copies to the Android app. */
    public static final String SWITCH = "wizard/phone-quiet-push";
    /** The push service's own notification ("Ready for app notifications"), used with the switch off. */
    public static final int PUSH_ID = 7404;
    /** badge/UnreadNotification's id: with the switch on the service shows its notification under this id. */
    public static final int UNREAD_ID = 7490;

    /** What the one shared notification shows. */
    public enum Shows {
        /** The Messenger unread count (the Unread notification as it always looked). */
        UNREAD,
        /** A bare line: no title, no text, on the minimised silent channel. */
        BARE,
        /** Nothing: remove the Unread notification (only possible while the service does not hold that id). */
        NONE
    }

    /** The id the push service shows its notification under. */
    public static int foregroundId(boolean quiet) { return quiet ? UNREAD_ID : PUSH_ID; }

    /**
     * What the Unread id should show for this count. shared: the running push service holds the Unread id as its
     * foreground notification, so it can never be removed, only turned bare (Android ignores a cancel of a
     * foreground service's notification and would leave an old count showing).
     */
    public static Shows unread(boolean shared, int count) {
        if (count > 0) return Shows.UNREAD;
        return shared ? Shows.BARE : Shows.NONE;
    }

    /**
     * When the service stops while it holds the Unread id: keep the notification (detach it) only while it carries
     * an unread count, so the count stays; a bare line goes with the service.
     */
    public static boolean keepOnStop(boolean shared, int count) { return shared && count > 0; }
}
