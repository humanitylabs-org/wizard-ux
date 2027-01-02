package ai.wizards.os.audio;
import org.junit.Test;
import static org.junit.Assert.*;
/** wizard-ux issue 3453: the device player's sleep timer. */
public class SleepTimerTest {
    private static final long NOW=5_000_000;
    @Test public void countsRealMinutesAndEndsSilent() {
        SleepTimer s=new SleepTimer();
        assertFalse(s.on());
        s.after(15*60_000, NOW);
        assertTrue(s.on()); assertFalse(s.atTrackEnd());
        // What is left of the track (also at another speed) never matters for a time.
        assertEquals(15*60_000, s.left(NOW, 42)); assertEquals(60_000, s.left(NOW+14*60_000, SleepTimer.UNKNOWN));
        assertFalse(s.over(NOW+15*60_000-1)); assertTrue(s.over(NOW+15*60_000));
        assertEquals(0, s.left(NOW+99*60_000, 42));
        assertEquals(1f, SleepTimer.gain(10_000), 0); assertEquals(.5f, SleepTimer.gain(5_000), 1e-6); assertEquals(0f, SleepTimer.gain(0), 0);
    }
    @Test public void looksAgainExactlyWhenTheFadeStartsThenOften() {
        SleepTimer s=new SleepTimer(); s.after(60_000, NOW);
        assertEquals(15_000, s.nextCheck(60_000)); assertEquals(2_000, s.nextCheck(12_000));
        assertEquals(200, s.nextCheck(10_000)); assertEquals(50, s.nextCheck(50)); assertEquals(1, s.nextCheck(0));
    }
    @Test public void endOfTrackFollowsSpeedAndSeeks() {
        SleepTimer s=new SleepTimer(); s.atEnd();
        assertTrue(s.atTrackEnd());
        assertEquals(10_000, SleepTimer.trackLeft(100_000, 80_000, 2f)); assertEquals(0, SleepTimer.trackLeft(100_000, 100_400, 1f));
        assertEquals(SleepTimer.UNKNOWN, SleepTimer.trackLeft(0, 0, 1f));
        assertEquals(10_000, s.left(NOW, 10_000)); assertEquals(SleepTimer.UNKNOWN, s.left(NOW, SleepTimer.UNKNOWN));
        assertEquals(1f, SleepTimer.gain(SleepTimer.UNKNOWN), 0);
        assertEquals(1_000, s.nextCheck(900_000)); assertEquals(1_000, s.nextCheck(SleepTimer.UNKNOWN));
        assertFalse("the player's own end stops it, never the clock", s.over(Long.MAX_VALUE));
    }
    @Test public void offReplaceAndNonsense() {
        SleepTimer s=new SleepTimer(); s.atEnd(); s.after(30*60_000, NOW); assertFalse(s.atTrackEnd());
        s.off(); assertFalse(s.on()); assertFalse(s.over(Long.MAX_VALUE));
        s.after(Double.NaN, NOW); assertEquals(1_000, s.left(NOW, 0));
        s.after(-5, NOW); assertEquals(1_000, s.left(NOW, 0));
        s.after(1e18, NOW); assertEquals(12*3_600_000L, s.left(NOW, 0));
    }
    @Test public void theBridgeAdmitsIt() { assertTrue(AudioPolicy.METHODS.contains("sleep")); }
}
