package ai.wizards.os.mizel;

/** One explicitly authorized borrower. Pure policy; persistence belongs to the service.
 * A restart does NOT reconstruct authority from a saved event: recovered audio stays paused/stopped.
 */
public final class MeetingBorrow {
    public final String eventId, meetingId;
    public final boolean resumeAfter;
    /** The meeting kept recording and lends a copy of its stream (wizard-ux#2883): nothing to pause or resume. */
    public final boolean teed;
    public final long atMediaMs, pausedAt;
    private String takeId;
    private boolean closed;
    private boolean userPaused;
    public String outcome = "pending";

    public MeetingBorrow(String eventId, String meetingId, boolean wasPaused, long atMediaMs, long pausedAt) {
        this(eventId, meetingId, wasPaused, atMediaMs, pausedAt, false);
    }
    public MeetingBorrow(String eventId, String meetingId, boolean wasPaused, long atMediaMs, long pausedAt, boolean teed) {
        this.eventId = eventId; this.meetingId = meetingId; this.resumeAfter = !wasPaused && !teed;
        this.atMediaMs = atMediaMs; this.pausedAt = pausedAt; this.teed = teed;
    }
    public synchronized boolean permits(String event, String meeting, boolean paused, boolean micFree) {
        return !closed && takeId == null && eventId.equals(event) && meetingId.equals(meeting) && paused && micFree;
    }
    public synchronized boolean bind(String event, String take) {
        if (closed || takeId != null || !eventId.equals(event) || take == null || take.isEmpty()) return false;
        takeId = take; return true;
    }
    public synchronized String take() { return takeId; }
    public synchronized boolean close(String event) {
        if (closed || !eventId.equals(event)) return false;
        closed = true; return true;
    }
    public synchronized boolean open() { return !closed; }
    public synchronized void userPause() { userPaused = true; }
    public synchronized boolean userPaused() { return userPaused; }
    public synchronized boolean shouldResume() { return resumeAfter && !userPaused; }
}
