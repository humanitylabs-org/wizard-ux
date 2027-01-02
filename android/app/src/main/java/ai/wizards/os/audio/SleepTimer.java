package ai.wizards.os.audio;

/**
 * The device player's sleep timer (wizard-ux issue 3453): stop after a while, or at the end of the current track.
 * Only the arithmetic, so the JVM tests it; BackgroundAudioService asks it and acts. `now` is elapsedRealtime: real
 * time, whatever the playback speed, also while the phone sleeps.
 */
final class SleepTimer {
    /** The sound fades out over the last seconds, so it is silent when the time is up. */
    static final long FADE_MS = 10_000, MIN_MS = 1_000, MAX_MS = 12 * 3_600_000L;
    static final long UNKNOWN = -1;
    private boolean on, atEnd;
    private long deadline;

    void after(double ms, long now) {
        on = true; atEnd = false;
        deadline = now + (Double.isNaN(ms) ? MIN_MS : Math.round(Math.max(MIN_MS, Math.min(MAX_MS, ms))));
    }
    void atEnd() { on = true; atEnd = true; }
    void off() { on = atEnd = false; }
    boolean on() { return on; }
    boolean atTrackEnd() { return on && atEnd; }

    /** What is left of the track in real time: 20 s of an episode at 2x is 10 s. */
    static long trackLeft(long durationMs, long positionMs, float speed) {
        if (durationMs <= 0 || speed <= 0) return UNKNOWN;
        return Math.max(0, Math.round((durationMs - positionMs) / (double) speed));
    }
    /** Real milliseconds until it stops, or UNKNOWN (the track's length is not known yet). */
    long left(long now, long trackLeft) { return atEnd ? trackLeft : Math.max(0, deadline - now); }
    boolean over(long now) { return on && !atEnd && now >= deadline; }
    static float gain(long left) { return left < 0 || left >= FADE_MS ? 1f : left / (float) FADE_MS; }
    /** When to look again: often while fading; each second for a track's end, which a seek or a new speed moves. */
    long nextCheck(long left) {
        long most = atEnd ? 1_000 : 15_000;
        if (left < 0) return most;
        return left > FADE_MS ? Math.min(most, left - FADE_MS) : Math.max(atEnd ? 200 : 1, Math.min(200, left));
    }
}
