package ai.wizards.os.recording;

import ai.wizards.os.audio.CaptureJournal;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/**
 * Orb recordings on disk: files/recordings/<id>.aac (AAC ADTS, so a take cut short by an app kill still
 * plays up to the last frame) plus <id>.json with its state. CaptureJournal owns the bytes: recDone
 * retires this adapter's metadata, but without a server receipt the native original is kept.
 *
 * States: recording → stopped (by the notification's Send, or the service died: "interrupted") → claimed
 * (the web shell took it with recStop) → kept by CaptureJournal (recDone). Anything not claimed in this process is
 * recoverable on the next start.
 */
public final class RecordingStore {
    public static final String MIME = "audio/aac";
    private static RecordingStore instance;
    private final File dir;
    private final CaptureJournal custody;
    /** Takes the web shell claimed in THIS process; a claim left by a dead process is recoverable again. */
    private final Set<String> claimedHere = new HashSet<>();

    public static synchronized RecordingStore get(Context c) {
        if (instance == null) instance = new RecordingStore(new File(c.getApplicationContext().getFilesDir(), "recordings"));
        return instance;
    }

    RecordingStore(File dir) {
        this.dir = dir;
        custody = CaptureJournal.at(dir.getParentFile());
        //noinspection ResultOfMethodCallIgnored
        dir.mkdirs();
    }

    public synchronized String create(String kind) {
        String id = "rec-" + System.currentTimeMillis() + "-" + UUID.randomUUID().toString().substring(0, 8);
        JSONObject o = new JSONObject();
        try {
            o.put("id", id).put("kind", kind == null ? "auto" : kind).put("state", "recording")
                    .put("startedAt", System.currentTimeMillis());
        } catch (JSONException ignored) { }
        write(id, o);
        return id;
    }

    public File audio(String id) { return new File(dir, safe(id) + ".aac"); }
    private File meta(String id) { return new File(dir, safe(id) + ".json"); }

    public synchronized JSONObject read(String id) {
        try { return new JSONObject(new String(Files.readAllBytes(meta(id).toPath()), StandardCharsets.UTF_8)); }
        catch (IOException | JSONException e) { return null; }
    }

    public synchronized void set(String id, String key, Object value) {
        JSONObject o = read(id);
        if (o == null) return;
        try { o.put(key, value); } catch (JSONException ignored) { }
        write(id, o);
    }

    /**
     * wizard-ux#1231: true only when the file system positively says this take's audio is not here
     * ({@link Files#notExists}; an I/O error or a permission problem answers false). The page then settles its row
     * instead of failing the same claim on every launch. Read only: nothing is deleted or moved.
     */
    public synchronized boolean audioGone(String id) {
        return Files.notExists(audio(id).toPath());
    }

    public synchronized void claim(String id) {
        custody.adopt(audio(id), "app");
        custody.hand(id, "web-outbox");
        claimedHere.add(id);
        set(id, "state", "claimed");
    }

    public synchronized void delete(String id) {
        // recDone: the web outbox saved it (it keeps the bytes until Wizard's receipt). A take never handed to the
        // web outbox is released only if nothing was recorded; otherwise it is kept in Cancelled recordings.
        File a = audio(id);
        if (a.isFile()) {
            String cid = custody.adopt(a, "app");
            JSONObject e = custody.entry(cid);
            CaptureJournal.Reason why = e != null && "handed".equals(e.optString("state")) && "web-outbox".equals(e.optString("owner"))
                    ? CaptureJournal.Reason.WEB_OUTBOX_CUSTODY : a.length() < CaptureJournal.NOTHING_BYTES ? CaptureJournal.Reason.NOTHING_RECORDED : null;
            // A release that copied the take into Cancelled recordings but could not remove the original still
            // settled it; only a take whose bytes are nowhere else keeps its metadata (wizard-ux#1220).
            if (!custody.release(cid, why) && !custody.settled(cid, a)) return;
        }
        forget(id);
    }

    /**
     * The owner pressed Cancel on a take that already closed (mic lost, the notification's Stop): the same rule as a
     * live Cancel ({@link CancelPolicy}, wizard-ux#2577). A short take is discarded for good, a long one goes to
     * Cancelled recordings, and neither is offered by recording recovery again. A take the web outbox already holds
     * is the outbox's to finish ({@link #delete}); so is a take of unknown length (kept, never guessed short).
     */
    public synchronized void cancel(String id) {
        File a = audio(id);
        if (a.isFile()) {
            String cid = custody.adopt(a, "app");
            JSONObject e = custody.entry(cid);
            long ms = spokenMs(read(id), a);
            if (ms < 0 || e != null && "handed".equals(e.optString("state"))) { delete(id); return; }
            custody.cancel(a, "app", ms);
            if (a.isFile() && !custody.settled(cid, a)) return;
        }
        forget(id);
    }

    /** How long the owner spoke, or -1 when nobody can tell (then {@link #delete} keeps it, as before). */
    private static long spokenMs(JSONObject o, File a) {
        if (o == null) return -1;
        if (o.optLong("ms") > 0) return o.optLong("ms");
        long start = o.optLong("startedAt"), end = o.optLong("stoppedAt", a.lastModified());
        return start > 0 && end >= start ? end - start : -1;
    }

    /** Drops this adapter's metadata only; CaptureJournal alone decides about the audio. */
    private void forget(String id) {
        claimedHere.remove(id);
        //noinspection ResultOfMethodCallIgnored
        meta(id).delete();
    }

    /** Takes that need a home: stopped by the notification, interrupted by a kill, or claimed by a dead process. */
    public synchronized List<JSONObject> pending(String activeId) { return pending(activeId, null); }

    /**
     * {@link #pending(String)} for the page of {@code origin}: a take left behind for another Wizard by a switch
     * ({@link #stayWith}) is offered only to that Wizard, never re-homed to this one. Null origin: every take.
     */
    public synchronized List<JSONObject> pending(String activeId, String origin) {
        List<JSONObject> out = new ArrayList<>();
        File[] fs = dir.listFiles((d, n) -> n.endsWith(".json"));
        if (fs == null) return out;
        for (File f : fs) {
            String id = f.getName().substring(0, f.getName().length() - 5);
            if (id.equals(activeId) || claimedHere.contains(id)) continue;
            JSONObject o = read(id);
            File a = audio(id);
            if (o == null) continue;
            if (settled(id)) continue;
            String home = o.optString("home");
            if (origin != null && !home.isEmpty() && !home.equals(origin)) continue;
            if (!a.isFile() || a.length() < 600) { // nothing usable was captured
                if (System.currentTimeMillis() - o.optLong("startedAt") > 60_000) delete(id); // NOTHING_RECORDED
                continue;
            }
            try {
                String st = o.optString("state");
                if ("recording".equals(st)) o.put("state", "interrupted");
                o.put("bytes", a.length());
                if (o.optLong("ms") <= 0) {
                    long end = o.optLong("stoppedAt", a.lastModified());
                    o.put("ms", Math.max(0, end - o.optLong("startedAt", end)));
                }
            } catch (JSONException ignored) { }
            out.add(o);
        }
        return out;
    }

    /**
     * Takes that block switching Wizards (wizard-ux#1220): orb voice takes pending for {@code origin} and never handed
     * to the page, the ones the page's "Recording saved" sheet offers with Send / Delete. A take the page already
     * claimed into its outbox (custody handed to web-outbox), even by an earlier process, and an app capture (its
     * page row owns it and recovers it) belong to this Wizard's page; {@link #stayWith} keeps them for this Wizard,
     * so a switch neither loses nor re-homes them.
     */
    public synchronized List<JSONObject> unsent(String origin) {
        List<JSONObject> out = new ArrayList<>();
        for (JSONObject o : pending(null, origin))
            if (VOICE_KINDS.contains(o.optString("kind")) && !handedToPage(o.optString("id"))) out.add(o);
        return out;
    }

    /** Kinds the orb records (device.js voiceKind); every other kind is an app capture started by a page. */
    private static final Set<String> VOICE_KINDS = new HashSet<>(java.util.Arrays.asList("auto", "command", "dictation"));

    /**
     * Before the app moves to another Wizard: every take still here that has no Wizard yet stays with {@code origin}
     * (the one it was recorded for). It is offered again when the app is back on that Wizard. False when any take
     * could not be stamped: the switch must not go ahead, or that take would be offered to the new Wizard.
     */
    public synchronized boolean stayWith(String origin) {
        if (origin == null || origin.isEmpty()) return false;
        File[] fs = dir.listFiles((d, n) -> n.endsWith(".json"));
        if (fs == null) return !dir.exists();
        boolean all = true;
        for (File f : fs) {
            String id = f.getName().substring(0, f.getName().length() - 5);
            JSONObject o = read(id);
            if (o == null || !o.optString("home").isEmpty()) continue; // unreadable metadata is never offered anyway
            try { o.put("home", origin); } catch (JSONException e) { all = false; continue; }
            all &= write(id, o);
        }
        return all;
    }

    /** The take's bytes already moved to Cancelled recordings or left the phone: drop the stale metadata. */
    private boolean settled(String id) {
        File a = audio(id);
        String cid = a.isFile() ? custody.idFor(a) : null;
        if (!custody.settled(id, a) && (cid == null || cid.equals(id) || !custody.settled(cid, a))) return false;
        forget(id);
        return true;
    }

    private boolean handedToPage(String id) {
        File a = audio(id);
        String cid = a.isFile() ? custody.idFor(a) : null;
        JSONObject e = custody.entry(cid == null ? id : cid);
        return e != null && "handed".equals(e.optString("state")) && "web-outbox".equals(e.optString("owner"));
    }

    public static String json(List<JSONObject> list) {
        JSONArray a = new JSONArray();
        for (JSONObject o : list) a.put(o);
        return a.toString();
    }

    private boolean write(String id, JSONObject o) {
        File tmp = new File(dir, safe(id) + ".json.tmp");
        try (FileOutputStream out = new FileOutputStream(tmp)) {
            out.write(o.toString().getBytes(StandardCharsets.UTF_8));
            out.getFD().sync();
        } catch (IOException e) { return false; }
        return tmp.renameTo(meta(id));
    }

    static String safe(String id) { return String.valueOf(id).replaceAll("[^A-Za-z0-9._-]", "_"); }
}
