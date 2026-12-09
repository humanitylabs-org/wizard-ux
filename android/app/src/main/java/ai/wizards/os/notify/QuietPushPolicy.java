package ai.wizards.os.notify;

/**
 * One quiet notification for the phone's line to the box (humanitylabs-org/notifications issue 34, on for
 * everyone; switch wizard/phone-quiet-push removed): the plain-Java rules, so the JVM tests run the exact choices
 * the phone makes ({@link ai.wizards.os.notify.AppPush} and badge/UnreadNotification do the Android part).
 *
 * Android only keeps the no-Google push line ({@link ai.wizards.os.notify.AppPush}) open from a foreground service,
 * and a foreground service must show a notification. That notification is the Unread notification itself, under
 * the Unread id, so the owner sees one line: the Messenger unread count when something is unread, and a bare line
 * with no words on the minimised silent channel when nothing is.
 */
public final class QuietPushPolicy {
    private QuietPushPolicy() {}

    /** badge/UnreadNotification's id: the push service always shows its notification under this id. */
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
