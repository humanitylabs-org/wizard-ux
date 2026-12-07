package ai.wizards.os.mizel;

import java.io.IOException;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.List;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Finished Recorder recordings sent from the phone in the background (humanitylabs-org/wizard-recorder#51).
 *
 * A recording for an agent the Recorder server may not open (the Private agent) is sent by one of the owner's own
 * devices through /wizard/hermes. Before this only an open Recorder page or an open Wizard shell did it, so a phone
 * in a pocket after Stop left it waiting for hours. This is the same sequence as the Recorder screen's deviceDeliver
 * and the shell's Ready extension (wizard-recorder ready/shell.js sendDue), run natively: read Recorder's due list,
 * claim one (the server's 2-minute lease means two devices never both send), open the thread and run on its agent
 * with the owner's own access, report the result. Plain Java over {@link Net}, so the JVM tests run the exact steps.
 */
public final class DueSend {
    private DueSend() {}

    /**
     * Where Recorder's screen runs, so this reads the same due list the screen uses: the phone's Recorder screen
     * ({@code MeetingRecorderService.LIVE_PATH}, a host live service on older boxes) first, then the Recorder app's own
     * address on a store install ({@code /mizel/live/}, where the shell's Ready extension and Recorder's inbox read it).
     * The first that answers a due list is used for the claim and the result too.
     */
    public static final String[] LIVE_BASES = { "/mizel-live/", "/mizel/live/" };
    public static final String DUE = "deliveries/due", CLAIM = "deliveries/claim", RESULT = "deliveries/result";
    /** After a failed try, wait this long before the next automatic one (the same as the screen and the extension). */
    public static final long RETRY_MS = 5 * 60_000L;
    /** Another device holds the lease this long. */
    public static final long LEASE_MS = 120_000L;

    /** The network, as the phone's {@code device.Http.json} does it (Origin + the owner's shell token). */
    public interface Net {
        /** JSON response; throws {@link Failure} with the status for a non-2xx answer, status 0 when unreachable. */
        JSONObject json(String method, String path, JSONObject body, String... headers) throws IOException;
    }

    public static final class Failure extends IOException {
        public final int status;
        public final String body;
        public Failure(int status, String message, String body) { super(message); this.status = status; this.body = body == null ? "" : body; }
    }

    /** One due item from the list. */
    public static final class Due {
        public final String meetingId, agent;
        Due(String meetingId, String agent) { this.meetingId = meetingId; this.agent = agent; }
    }

    /** The due items this device should try now: not being sent by another device, no failed try in the last RETRY_MS. */
    public static List<Due> toTry(JSONArray due, long now) {
        List<Due> out = new ArrayList<>();
        if (due == null) return out;
        for (int i = 0; i < due.length(); i++) {
            JSONObject d = due.optJSONObject(i);
            if (d == null) continue;
            String mid = d.optString("meetingId", ""), agent = d.optString("agent", "");
            if (!mid.matches("[A-Za-z0-9_-]{3,64}") || !agent.matches("[a-z][a-z0-9-]{0,30}")) continue;
            if (d.optBoolean("sending", false)) continue;
            long failed = parseIso(d.isNull("failedAt") ? "" : d.optString("failedAt", ""));
            if (failed > 0 && now - failed < RETRY_MS) continue;
            out.add(new Due(mid, agent));
        }
        return out;
    }

    /** The owner's name for an agent in the claim (the screen's agentName). */
    public static String agentLabel(String agent) { return "private".equals(agent) ? "Private agent" : agent; }

    /** Result of one pass: how many were sent, and whether anything is still due. */
    public static final class Pass {
        public int sent, failed;
        public boolean waiting, recorder;
        /** The live base that answered (one of LIVE_BASES), or null. */
        public String base;
    }

    /** One pass over Recorder's due list. Never throws: no Recorder (or no box) is {@code recorder=false}. */
    public static Pass pump(Net net, long now, SecureRandom rnd) {
        Pass pass = new Pass();
        JSONArray due = null;
        for (String b : LIVE_BASES) {
            try { due = net.json("GET", b + DUE, null).optJSONArray("due"); }
            catch (IOException e) { due = null; }
            if (due != null) { pass.base = b; break; }   // a page or error that is not Recorder's due list: try the next
        }
        if (due == null) return pass;
        pass.recorder = true;
        pass.waiting = due.length() > 0;
        for (Due d : toTry(due, now)) {
            try { send(net, pass.base, d, rnd); pass.sent++; }
            catch (IOException | JSONException e) { pass.failed++; }
        }
        return pass;
    }

    /** Claim, open the thread, start the run, report: the screen's deviceDeliver. */
    static void send(Net net, String base, Due d, SecureRandom rnd) throws IOException, JSONException {
        JSONObject c = net.json("POST", base + CLAIM, new JSONObject().put("meetingId", d.meetingId).put("agent", d.agent)
                .put("manual", false).put("agentLabel", agentLabel(d.agent)));
        String sendId = c.optString("sendId", ""), agent = c.optString("agent", d.agent);
        if (sendId.isEmpty()) throw new Failure(502, "no claim", "");
        JSONObject run;
        String threadId;
        try {
            String q = "?agent=" + URLEncoder.encode(agent, "UTF-8");
            String id = "wizard_" + System.currentTimeMillis() + "_" + hex(rnd, 6);
            String title = c.optString("title", "Recorder");
            String[] titles = { title, title + " · " + hex(rnd, 2), title + " · " + hex(rnd, 4) };
            for (int i = 0; i < titles.length; i++) {
                String t = titles[i].length() > 90 ? titles[i].substring(0, 90) : titles[i];
                try {
                    net.json("POST", "/wizard/hermes/api/sessions" + q, new JSONObject().put("id", id).put("source", "wizard-mobile").put("title", t).put("agent", agent));
                    break;
                } catch (Failure e) {
                    String why = e.getMessage() + " " + e.body;
                    if (!why.matches("(?is).*(invalid_title|already in use).*") || i == titles.length - 1) throw e;
                }
            }
            run = net.json("POST", "/wizard/hermes/v1/runs" + q,
                    new JSONObject().put("session_id", id).put("input", c.optString("text", "")).put("agent", agent),
                    "Idempotency-Key", sendId);
            threadId = id;
        } catch (IOException | JSONException e) {
            try { net.json("POST", base + RESULT, new JSONObject().put("sendId", sendId).put("error", reason(e))); } catch (IOException | JSONException ignored) { }
            throw e;
        }
        // The agent has it now: only ever report success (an error here would leave it due and send it twice).
        JSONObject ok = new JSONObject().put("sendId", sendId).put("threadId", threadId).put("runId", run.optString("run_id", run.optString("id", "")));
        try { net.json("POST", base + RESULT, ok); }
        catch (IOException first) { net.json("POST", base + RESULT, ok); }
    }

    static String reason(Exception e) {
        String m = e instanceof Failure && ((Failure) e).status == 0 ? "Couldn’t reach Wizard" : String.valueOf(e.getMessage());
        return m.length() > 140 ? m.substring(0, 140) : m;
    }

    static String hex(SecureRandom rnd, int bytes) {
        byte[] b = new byte[bytes];
        rnd.nextBytes(b);
        StringBuilder s = new StringBuilder();
        for (byte x : b) s.append(String.format("%02x", x & 0xff));
        return s.toString();
    }

    /** ISO-8601 instant (the server's toISOString) to ms; 0 when absent or unreadable. */
    static long parseIso(String iso) {
        if (iso == null || iso.isEmpty()) return 0;
        try {
            java.text.SimpleDateFormat f = new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", java.util.Locale.US);
            f.setTimeZone(java.util.TimeZone.getTimeZone("UTC"));
            return f.parse(iso.length() >= 19 ? iso.substring(0, 19) : iso).getTime();
        } catch (java.text.ParseException e) { return 0; }
    }

    /** Body bytes for a JSON request. */
    static byte[] bytes(JSONObject body) { return body == null ? null : body.toString().getBytes(StandardCharsets.UTF_8); }
}
