package ai.wizards.os.audio;

import android.media.MediaCodec;
import android.media.MediaCodecInfo;
import android.media.MediaFormat;
import android.util.Log;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.TimeUnit;

/**
 * One microphone for a meeting and an orb voice take (wizard-ux#2883). While a meeting records, the orb no longer
 * pauses it: the meeting's capture thread keeps writing its 5 s chunks and also copies every PCM block here, and the
 * borrowed voice take encodes that copy to the same AAC/ADTS file a MediaRecorder take writes. So the meeting has no
 * gap and nobody opens a second AudioRecord.
 *
 * The meeting arms the tee when it lends its mic ({@link #arm}); the take's recorder claims it once ({@link #claim});
 * the meeting disarms it when the loan ends. If the meeting's capture ends first (Pause, Stop), the take is told its
 * microphone is gone, like a MediaRecorder error, so it stops and keeps what it has.
 */
public final class PcmTee {
    static final String TAG = "WizardTee";
    public static final int RATE = 16_000;
    static final int BIT_RATE = 48_000;

    private static String armed;
    private static Writer writer;

    private PcmTee() { }

    /** The meeting lends its running capture for loan {@code eventId}. */
    public static synchronized void arm(String eventId) { armed = eventId; }

    /** The loan ended: the next claim gets nothing. A writer still attached keeps its source until the meeting stops. */
    public static synchronized void disarm(String eventId) { if (eventId != null && eventId.equals(armed)) armed = null; }

    public static synchronized boolean armed() { return armed != null; }

    /** A borrowed take's recorder: the meeting's stream for {@code file}, or null when no loan is armed. Once per loan. */
    public static Writer claim(File file) throws IOException {
        synchronized (PcmTee.class) { if (armed == null) return null; }
        return claim(file, new CodecEncoder());
    }

    static Writer claim(File file, Encoder encoder) throws IOException {
        synchronized (PcmTee.class) {
            if (armed == null) return null;
            armed = null;
        }
        Writer w = new Writer(file, encoder);
        synchronized (PcmTee.class) {
            if (writer != null) writer.lost();
            writer = w;
        }
        return w;
    }

    /** Meeting capture thread: a block it just read (PCM16 mono at {@link #RATE}). Cheap when nobody listens. */
    public static void feed(short[] pcm, int n) {
        Writer w = writer;
        if (w != null && n > 0) w.offer(pcm, n);
    }

    /** The meeting's capture ended (pause, stop, error): an attached take loses its microphone. */
    public static void sourceLost() {
        Writer w;
        synchronized (PcmTee.class) { w = writer; writer = null; armed = null; }
        if (w != null) w.lost();
    }

    static synchronized void detach(Writer w) { if (writer == w) writer = null; }

    private static void log(String line) {
        try { Log.i(TAG, line); } catch (RuntimeException ignored) { /* plain-JVM tests have no android.util.Log */ }
    }

    /** Tests only. */
    static synchronized void resetForTest() { armed = null; writer = null; }

    /** 7-byte ADTS header for one AAC-LC frame of {@code payload} bytes, mono, {@link #RATE} Hz. */
    static byte[] adts(int payload) {
        int len = payload + 7, profile = 2 /* LC */, freq = 8 /* 16 kHz */, chan = 1;
        return new byte[]{(byte) 0xFF, (byte) 0xF1, (byte) (((profile - 1) << 6) | (freq << 2) | (chan >> 2)),
                (byte) (((chan & 3) << 6) | (len >> 11)), (byte) ((len & 0x7FF) >> 3), (byte) (((len & 7) << 5) | 0x1F), (byte) 0xFC};
    }

    /** The hardware boundary: PCM in, raw AAC frames out. Fakeable for tests. */
    interface Encoder {
        void start() throws IOException;
        /** Encode one block (null + eos: end of stream); every finished frame goes to {@code out}. */
        void encode(short[] pcm, int n, long ptsUs, boolean eos, Frames out) throws IOException;
        void release();
    }
    interface Frames { void frame(byte[] aac, int len) throws IOException; }

    /** A voice take fed from the meeting's stream. Same calls NoteRecorder makes on a MediaRecorder. */
    public static final class Writer {
        public interface Lost { void lost(); }
        private static final short[] END = new short[0];

        private final File file;
        private final Encoder encoder;
        private final BlockingQueue<short[]> queue = new ArrayBlockingQueue<>(600); // 60 s of 100 ms blocks
        private final Thread thread;
        private volatile boolean paused, stopping, gone;
        private volatile int peak;
        private volatile Lost onLost;
        private volatile IOException failure;
        private volatile long samples;
        private int dropped;

        Writer(File file, Encoder encoder) throws IOException {
            this.file = file; this.encoder = encoder;
            encoder.start();
            thread = new Thread(this::run, "wizard-tee");
            thread.setDaemon(true);
            thread.start();
        }

        void offer(short[] pcm, int n) {
            if (stopping || paused) return;
            short[] copy = new short[n];
            int p = 0;
            for (int i = 0; i < n; i++) { short s = pcm[i]; copy[i] = s; int a = s < 0 ? -s : s; if (a > p) p = a; }
            if (p > peak) peak = p;
            if (!queue.offer(copy)) dropped++; // the meeting never waits on the orb
        }

        private void run() {
            try (FileOutputStream out = new FileOutputStream(file, true)) {
                Frames sink = (aac, len) -> { out.write(adts(len)); out.write(aac, 0, len); };
                while (true) {
                    short[] b = queue.poll(200, TimeUnit.MILLISECONDS);
                    if (b == null) { if (stopping && queue.isEmpty()) b = END; else continue; }
                    if (b == END) { encoder.encode(null, 0, samples * 1_000_000L / RATE, true, sink); break; }
                    encoder.encode(b, b.length, samples * 1_000_000L / RATE, false, sink);
                    samples += b.length;
                }
                out.getFD().sync();
            } catch (IOException e) {
                failure = e; log("voice take from the meeting stream failed: " + e);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            } finally {
                encoder.release();
            }
            if (dropped > 0) log("dropped " + dropped + " block(s): encoder too slow");
            log("voice take from the meeting stream closed: " + samples + " samples -> " + file.length() + " bytes");
        }

        public void pause() { paused = true; }
        public void resume() { paused = false; }
        /** Peak since the last call, 0..32767, like MediaRecorder.getMaxAmplitude(). */
        public int amplitude() { int p = peak; peak = 0; return paused ? 0 : p; }
        public void onLost(Lost l) { onLost = l; if (gone && l != null) new Thread(l::lost, "wizard-tee-lost").start(); }

        /** Finish: every queued block is encoded and the file is synced before this returns (bounded). */
        public void stop() {
            stopping = true;
            detach(this);
            queue.offer(END);
            try {
                thread.join(4000);
                if (thread.isAlive()) { thread.interrupt(); thread.join(1000); }
            } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
            // Never report a take closed while its encoder may still be writing the file.
            if (thread.isAlive()) throw new IllegalStateException("voice take encoder did not finish");
            if (failure != null) throw new IllegalStateException(failure);
        }
        public void release() { if (!stopping) stop(); else if (thread.isAlive()) thread.interrupt(); }
        public long samples() { return samples; }

        /** Called on the meeting's capture thread: the take is stopped on its own thread, never holding the meeting. */
        void lost() {
            if (gone) return;
            gone = true;
            Lost l = onLost;
            if (l != null) new Thread(l::lost, "wizard-tee-lost").start();
        }
    }

    /** Android's AAC-LC encoder (MediaCodec), synchronous mode on the writer thread. */
    static final class CodecEncoder implements Encoder {
        private MediaCodec codec;
        private final MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
        private byte[] frame = new byte[2048];

        @Override public void start() throws IOException {
            MediaFormat f = MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_AAC, RATE, 1);
            f.setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC);
            f.setInteger(MediaFormat.KEY_BIT_RATE, BIT_RATE);
            f.setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, 16 * 1024);
            try {
                codec = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_AAC);
                codec.configure(f, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
                codec.start();
            } catch (IOException | RuntimeException e) {
                release();
                throw new IOException("AAC encoder did not start", e);
            }
        }

        @Override public void encode(short[] pcm, int n, long ptsUs, boolean eos, Frames out) throws IOException {
            int off = 0;
            boolean queuedEos = false;
            while (off < n || (eos && !queuedEos)) {
                int in = codec.dequeueInputBuffer(10_000);
                if (in >= 0) {
                    ByteBuffer buf = codec.getInputBuffer(in);
                    buf.clear();
                    int take = Math.min(n - off, buf.remaining() / 2);
                    for (int i = 0; i < take; i++) { short s = pcm[off + i]; buf.put((byte) s); buf.put((byte) (s >> 8)); }
                    long at = ptsUs + off * 1_000_000L / RATE;
                    off += take;
                    boolean last = eos && off >= n;
                    codec.queueInputBuffer(in, 0, take * 2, at, last ? MediaCodec.BUFFER_FLAG_END_OF_STREAM : 0);
                    if (last) queuedEos = true;
                }
                drain(out, false);
            }
            if (eos) drain(out, true);
        }

        private void drain(Frames out, boolean untilEos) throws IOException {
            long end = System.currentTimeMillis() + 3000;
            while (true) {
                int o = codec.dequeueOutputBuffer(info, untilEos ? 10_000 : 0);
                if (o == MediaCodec.INFO_TRY_AGAIN_LATER) { if (!untilEos || System.currentTimeMillis() > end) return; continue; }
                if (o < 0) continue; // format/buffers changed
                ByteBuffer b = codec.getOutputBuffer(o);
                boolean config = (info.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) != 0;
                if (!config && info.size > 0 && b != null) {
                    if (frame.length < info.size) frame = new byte[info.size];
                    b.position(info.offset); b.get(frame, 0, info.size);
                    out.frame(frame, info.size);
                }
                codec.releaseOutputBuffer(o, false);
                if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) return;
            }
        }

        @Override public void release() {
            MediaCodec c = codec; codec = null;
            if (c == null) return;
            try { c.stop(); } catch (RuntimeException ignored) { }
            try { c.release(); } catch (RuntimeException ignored) { }
        }
    }
}
