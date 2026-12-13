package ai.wizards.os.audio;

import org.junit.After;
import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import static org.junit.Assert.*;

/** wizard-ux#2883: an orb take records the meeting's running stream; the meeting never pauses or waits for it. */
public class PcmTeeTest {
    @Rule public TemporaryFolder tmp = new TemporaryFolder();

    /** Stands in for MediaCodec: one "frame" per block, its bytes are the block's sample count. */
    private static class Fake implements PcmTee.Encoder {
        final List<Integer> blocks = new ArrayList<>();
        volatile boolean started, eos, released;
        public void start() { started = true; }
        public void encode(short[] pcm, int n, long ptsUs, boolean end, PcmTee.Frames out) throws IOException {
            if (end) { eos = true; return; }
            blocks.add(n);
            byte[] f = new byte[]{(byte) n, (byte) (n >> 8), (byte) pcm[0]};
            out.frame(f, f.length);
        }
        public void release() { released = true; }
    }

    @Before public void reset() { PcmTee.resetForTest(); }
    @After public void after() { PcmTee.resetForTest(); }

    private static short[] block(int n, short v) { short[] b = new short[n]; java.util.Arrays.fill(b, v); return b; }

    @Test public void adtsHeaderDescribesOneAacLcFrameAt16kMono() {
        byte[] h = PcmTee.adts(100);
        assertEquals(7, h.length);
        assertEquals((byte) 0xFF, h[0]);
        assertEquals((byte) 0xF1, h[1]);                    // MPEG-4, no CRC
        assertEquals(1, (h[2] & 0xFF) >> 6);                // profile LC (2) - 1
        assertEquals(8, ((h[2] & 0xFF) >> 2) & 0xF);        // 16 000 Hz
        int chan = ((h[2] & 1) << 2) | ((h[3] & 0xFF) >> 6);
        assertEquals(1, chan);                              // mono
        int len = ((h[3] & 3) << 11) | ((h[4] & 0xFF) << 3) | ((h[5] & 0xFF) >> 5);
        assertEquals(107, len);                             // header + payload
    }

    @Test public void nothingIsClaimedUnlessTheMeetingLentItsStream() throws Exception {
        assertNull(PcmTee.claim(tmp.newFile("a.aac"), new Fake()));
        PcmTee.arm("orb-1");
        PcmTee.disarm("orb-other");                        // another loan's end leaves this one armed
        assertTrue(PcmTee.armed());
        PcmTee.disarm("orb-1");
        assertNull(PcmTee.claim(tmp.newFile("b.aac"), new Fake()));
    }

    @Test public void theTakeGetsEveryBlockTheMeetingReadsExceptWhilePaused() throws Exception {
        File f = tmp.newFile("take.aac");
        Fake enc = new Fake();
        PcmTee.arm("orb-1");
        PcmTee.Writer w = PcmTee.claim(f, enc);
        assertNotNull(w);
        assertTrue(enc.started);
        assertNull("one take per loan", PcmTee.claim(tmp.newFile("second.aac"), new Fake()));
        PcmTee.feed(block(1600, (short) 9000), 1600);
        PcmTee.feed(block(1600, (short) -12000), 1200);    // a short read: only n samples count
        assertEquals(12000, w.amplitude());
        assertEquals(0, w.amplitude());                     // peak since the last call, like MediaRecorder
        w.pause();
        PcmTee.feed(block(1600, (short) 5), 1600);          // not in the take
        w.resume();
        PcmTee.feed(block(1600, (short) 7), 1600);
        w.stop();
        assertTrue(enc.eos);
        assertTrue(enc.released);
        assertEquals(List.of(1600, 1200, 1600), enc.blocks);
        assertEquals(4400, w.samples());
        byte[] out = Files.readAllBytes(f.toPath());
        assertEquals(3 * (7 + 3), out.length);              // ADTS header + frame, three times
        assertEquals((byte) 0xFF, out[0]);
        assertEquals((byte) 0xFF, out[10]);
        PcmTee.feed(block(1600, (short) 1), 1600);          // after stop: the meeting goes on, the take is closed
        assertEquals(3, enc.blocks.size());
    }

    @Test public void theTakeIsToldWhenTheMeetingStopsRecording() throws Exception {
        PcmTee.arm("orb-1");
        PcmTee.Writer w = PcmTee.claim(tmp.newFile("t.aac"), new Fake());
        CountDownLatch lost = new CountDownLatch(1);
        w.onLost(lost::countDown);
        PcmTee.feed(block(1600, (short) 3), 1600);
        PcmTee.sourceLost();                                // meeting paused or stopped
        assertTrue(lost.await(2, TimeUnit.SECONDS));
        assertFalse(PcmTee.armed());
        w.stop();
        assertEquals(1600, w.samples());
    }

    @Test public void aStoppedTakeIsNotToldLater() throws Exception {
        PcmTee.arm("orb-1");
        PcmTee.Writer w = PcmTee.claim(tmp.newFile("t.aac"), new Fake());
        CountDownLatch lost = new CountDownLatch(1);
        w.onLost(lost::countDown);
        w.stop();
        PcmTee.sourceLost();
        assertFalse(lost.await(300, TimeUnit.MILLISECONDS));
    }

    /** An encoder that never finishes must not let the take be reported closed while it may still write. */
    @Test public void aStuckEncoderIsAFailureNotAClosedTake() throws Exception {
        CountDownLatch never = new CountDownLatch(1);
        PcmTee.Encoder stuck = new Fake() {
            @Override public void encode(short[] pcm, int n, long ptsUs, boolean end, PcmTee.Frames out) {
                while (true) { try { never.await(); } catch (InterruptedException ignored) { /* keeps going, like a wedged codec */ } }
            }
        };
        PcmTee.arm("orb-1");
        PcmTee.Writer w = PcmTee.claim(tmp.newFile("t.aac"), stuck);
        PcmTee.feed(block(1600, (short) 3), 1600);
        Thread.sleep(300);
        try { w.stop(); fail("a stuck encoder was reported as a closed take"); }
        catch (IllegalStateException expected) { assertTrue(expected.getMessage().contains("did not finish")); }
    }
}
