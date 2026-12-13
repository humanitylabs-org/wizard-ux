package ai.wizards.os.mizel;

import java.util.Calendar;
import java.util.Locale;
import java.util.TimeZone;
import java.util.regex.Pattern;

/** Pure decisions for the Mizel meeting recorder (no Android types), unit-tested off-device. */
public final class MizelPolicy {
    /** Retry schedule for chunk uploads and the stop call: 2 s, 5 s, 15 s, 30 s, 1 min, then every 2 min forever. */
    static final long[] BACKOFF_MS = {2000, 5000, 15000, 30000, 60000, 120000};
    /** Paused this long → the recording ends by itself with reason pause_timeout. */
    public static final long PAUSE_TIMEOUT_MS = 30 * 60_000L;
    /** Local audio is kept this long after the meeting reports status ready. */
    public static final long KEEP_AFTER_READY_MS = 24 * 60 * 60_000L;
    /** Same id rule as the meetings service (_mid): also keeps ids safe as directory names. */
    private static final Pattern ID = Pattern.compile("[A-Za-z0-9_-]{3,64}");

    public static final String REASON_USER = "user", REASON_PAUSE_TIMEOUT = "pause_timeout", REASON_PROCESS_DEATH = "process_death";

    private MizelPolicy() {}

    public static boolean validMeetingId(String id) { return id != null && ID.matcher(id).matches(); }

    /** Delay before the next try after {@code attempts} consecutive failures (attempts ≥ 1). Never gives up. */
    public static long backoff(int attempts) {
        if (attempts <= 0) return 0;
        return BACKOFF_MS[Math.min(attempts, BACKOFF_MS.length) - 1];
    }

    /**
     * A refusal that will never succeed on retry: the chunk is dropped from the outbox (logged) so the queue and the
     * stop can move on. Auth (401/403), timeouts, rate limits and server trouble are retried.
     */
    public static boolean permanent(int status) {
        return status == 400 || status == 404 || status == 405 || status == 409 || status == 410 || status == 413 || status == 415 || status == 422;
    }

    public static String chunkPath(String meetingId, int seq, long startMs) {
        return "/meetings/api/meetings/" + meetingId + "/chunks?source=me&seq=" + seq + "&start_ms=" + startMs;
    }

    public static String stopPath(String meetingId) { return "/meetings/api/meetings/" + meetingId + "/stop"; }

    public static String meetingPath(String meetingId) { return "/meetings/api/meetings/" + meetingId; }

    /**
     * Where a stop came from (wizard-ux#2883), sent next to the reason so Recorder's log says why a meeting ended:
     * the notification's Stop, Recorder's Stop button, Recorder being closed, or an older page that names none.
     */
    public static final String SOURCE_NOTIFICATION = "notification"; // the page sends "user_button", "app_closed"
    private static final Pattern SOURCE = Pattern.compile("[a-z_]{1,32}");

    /** A page-supplied source, or null when it is missing or not a plain word. */
    public static String cleanSource(String s) { return s != null && SOURCE.matcher(s).matches() ? s : null; }

    /** The journal's stop reason with its source: "user:notification". Stored as one string; read by stopBody. */
    public static String stopWhy(String reason, String source) {
        String src = cleanSource(source);
        return src == null ? reason : reason + ":" + src;
    }

    /** An owner's stop from {@code source} (a control's word, or null). */
    public static String userStop(String source) { return stopWhy(REASON_USER, source); }

    /** The notification's own Stop button. */
    public static String notificationStop() { return userStop(SOURCE_NOTIFICATION); }

    /**
     * {"final_seq":{"me":N},"reason":"…","source":"…"}; N is -1 when nothing was recorded. The reason stays one
     * Recorder accepts (older servers refuse any other with a 400); the source says which stop it was.
     */
    public static String stopBody(int finalSeq, String reason) {
        String why = reason == null ? REASON_USER : reason;
        int colon = why.indexOf(':');
        String base = colon < 0 ? why : why.substring(0, colon), src = colon < 0 ? null : cleanSource(why.substring(colon + 1));
        String r = REASON_PAUSE_TIMEOUT.equals(base) || REASON_PROCESS_DEATH.equals(base) ? base : REASON_USER;
        if (src == null) src = r.equals(REASON_USER) ? REASON_USER : r;
        return "{\"final_seq\":{\"me\":" + finalSeq + "},\"reason\":\"" + r + "\",\"source\":\"" + src + "\"}";
    }

    /** True once every chunk up to and including finalSeq has been acknowledged (or permanently refused). */
    public static boolean stopReady(int finalSeq, int lowestUnresolvedSeq) {
        return lowestUnresolvedSeq < 0 || lowestUnresolvedSeq > finalSeq;
    }

    /** Local files may go once the meeting is ready (or gone) and a day has passed. */
    public static boolean prunable(boolean stopSent, long readyAt, long now) {
        return prunable(stopSent, readyAt, now, KEEP_AFTER_READY_MS);
    }

    public static boolean prunable(boolean stopSent, long readyAt, long now, long keepMs) {
        return stopSent && readyAt > 0 && now - readyAt >= keepMs;
    }

    /** "HH:MM" in the phone's zone for the "Recording ended unexpectedly at HH:MM" notification. */
    public static String clock(long epochMs, TimeZone tz) {
        Calendar c = Calendar.getInstance(tz);
        c.setTimeInMillis(epochMs);
        return String.format(Locale.US, "%02d:%02d", c.get(Calendar.HOUR_OF_DAY), c.get(Calendar.MINUTE));
    }

    /** "m:ss" or "h:mm:ss". */
    public static String duration(long ms) {
        long s = Math.max(0, ms) / 1000;
        return s >= 3600 ? String.format(Locale.US, "%d:%02d:%02d", s / 3600, s / 60 % 60, s % 60) : String.format(Locale.US, "%d:%02d", s / 60, s % 60);
    }

    /** Plain words for a short span: "12 seconds", "1 minute", "30 minutes". */
    public static String spoken(long ms) {
        long s = Math.max(0, ms) / 1000;
        if (s < 60) return s + (s == 1 ? " second" : " seconds");
        long m = (s + 30) / 60;
        return m + (m == 1 ? " minute" : " minutes");
    }

    /** Peak of a PCM16 buffer as 0…1. */
    public static float peak(short[] pcm, int n) {
        int p = 0;
        for (int i = 0; i < n; i++) { int v = pcm[i]; if (v < 0) v = -v; if (v > p) p = v; }
        return Math.min(1f, p / 32767f);
    }
}
