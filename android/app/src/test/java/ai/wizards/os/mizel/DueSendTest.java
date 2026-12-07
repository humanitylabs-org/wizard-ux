package ai.wizards.os.mizel;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.io.IOException;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.List;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

/** Finished Recorder recordings sent natively in the background (humanitylabs-org/wizard-recorder#51). */
public class DueSendTest {
    static final long NOW = 1_796_000_000_000L;

    /** A Recorder live service + /wizard/hermes, with the same answers as the real ones. */
    static final class Box implements DueSend.Net {
        final List<String> calls = new ArrayList<>();
        final List<JSONObject> bodies = new ArrayList<>();
        final List<String[]> headers = new ArrayList<>();
        JSONArray due = new JSONArray();
        int claimStatus = 200, runStatus = 200, recorderStatus = 200, takenTitles = 0;

        @Override public JSONObject json(String method, String path, JSONObject body, String... h) throws IOException {
            calls.add(method + " " + path); bodies.add(body); headers.add(h);
            try {
                if (path.equals(DueSend.DUE)) {
                    if (recorderStatus != 200) throw new DueSend.Failure(recorderStatus, "HTTP " + recorderStatus, "");
                    return new JSONObject().put("due", due);
                }
                if (path.equals(DueSend.CLAIM)) {
                    if (claimStatus != 200) throw new DueSend.Failure(claimStatus, "HTTP " + claimStatus, "{\"error\":\"Another device is sending it\"}");
                    return new JSONObject().put("sendId", "send_1").put("agent", body.getString("agent"))
                            .put("title", "Recorder · Weekly sync → Private agent").put("text", "transcript");
                }
                if (path.startsWith("/wizard/hermes/api/sessions")) {
                    if (takenTitles-- > 0) throw new DueSend.Failure(409, "HTTP 409", "{\"error\":\"invalid_title\",\"message\":\"Title already in use\"}");
                    return new JSONObject().put("id", body.getString("id"));
                }
                if (path.startsWith("/wizard/hermes/v1/runs")) {
                    if (runStatus != 200) throw new DueSend.Failure(runStatus, "HTTP " + runStatus, "{\"error\":{\"message\":\"Private agent is down\"}}");
                    return new JSONObject().put("run_id", "run_1");
                }
                if (path.equals(DueSend.RESULT)) return new JSONObject().put("send", new JSONObject().put("status", body.has("error") ? "failed" : "sent"));
            } catch (org.json.JSONException e) { throw new IOException(e); }
            throw new DueSend.Failure(404, "HTTP 404", "");
        }
    }

    static JSONObject item(String id, boolean sending, String failedAt) throws Exception {
        return new JSONObject().put("meetingId", id).put("agent", "private").put("at", "2026-12-07T02:51:00.000Z")
                .put("failedAt", failedAt == null ? JSONObject.NULL : failedAt).put("error", JSONObject.NULL).put("sending", sending);
    }

    @Test public void aDueRecordingIsClaimedSentToItsAgentAndReported() throws Exception {
        Box box = new Box();
        box.due.put(item("mt_a", false, null));
        DueSend.Pass p = DueSend.pump(box, NOW, new SecureRandom());
        assertEquals(1, p.sent);
        assertEquals(java.util.Arrays.asList("GET " + DueSend.DUE, "POST " + DueSend.CLAIM, "POST /wizard/hermes/api/sessions?agent=private",
                "POST /wizard/hermes/v1/runs?agent=private", "POST " + DueSend.RESULT), box.calls);
        JSONObject claim = box.bodies.get(1), session = box.bodies.get(2), run = box.bodies.get(3), result = box.bodies.get(4);
        assertEquals("mt_a", claim.getString("meetingId"));
        assertFalse("an automatic send, not a tap", claim.getBoolean("manual"));
        assertEquals("Private agent", claim.getString("agentLabel"));
        assertEquals("wizard-mobile", session.getString("source"));
        assertEquals("private", session.getString("agent"));
        assertEquals(session.getString("id"), run.getString("session_id"));
        assertEquals("transcript", run.getString("input"));
        assertEquals("Idempotency-Key", box.headers.get(3)[0]);
        assertEquals("send_1", box.headers.get(3)[1]);
        assertEquals(session.getString("id"), result.getString("threadId"));
        assertEquals("run_1", result.getString("runId"));
    }

    @Test public void anotherDevicesLeaseOrARecentFailureWaits() throws Exception {
        Box box = new Box();
        box.due.put(item("mt_busy", true, null));
        box.due.put(item("mt_failed", false, "2026-12-07T10:00:00.000Z"));
        long failedAt = DueSend.parseIso("2026-12-07T10:00:00.000Z");
        DueSend.Pass p = DueSend.pump(box, failedAt + 60_000L, new SecureRandom());
        assertEquals(0, p.sent);
        assertTrue("still waiting", p.waiting);
        assertEquals(java.util.Arrays.asList("GET " + DueSend.DUE), box.calls);
        assertEquals("after five minutes it is tried again", 1, DueSend.toTry(box.due, failedAt + DueSend.RETRY_MS + 1).size());
    }

    @Test public void aLostRaceSendsNothing() throws Exception {
        Box box = new Box();
        box.claimStatus = 409;
        box.due.put(item("mt_a", false, null));
        DueSend.Pass p = DueSend.pump(box, NOW, new SecureRandom());
        assertEquals(0, p.sent);
        assertEquals(java.util.Arrays.asList("GET " + DueSend.DUE, "POST " + DueSend.CLAIM), box.calls);
    }

    @Test public void anAgentThatIsDownIsReportedSoTheServerKeepsItDue() throws Exception {
        Box box = new Box();
        box.runStatus = 503;
        box.due.put(item("mt_a", false, null));
        DueSend.Pass p = DueSend.pump(box, NOW, new SecureRandom());
        assertEquals(0, p.sent);
        assertEquals(1, p.failed);
        assertEquals("POST " + DueSend.RESULT, box.calls.get(box.calls.size() - 1));
        assertTrue(box.bodies.get(box.bodies.size() - 1).getString("error").length() > 0);
    }

    @Test public void aTakenTitleTriesTheNextOne() throws Exception {
        Box box = new Box();
        box.takenTitles = 1;
        box.due.put(item("mt_a", false, null));
        assertEquals(1, DueSend.pump(box, NOW, new SecureRandom()).sent);
        assertTrue(box.bodies.get(3).getString("title").startsWith("Recorder · Weekly sync → Private agent · "));
    }

    @Test public void noRecorderOnThisWizardIsQuiet() throws Exception {
        Box box = new Box();
        box.recorderStatus = 404;
        DueSend.Pass p = DueSend.pump(box, NOW, new SecureRandom());
        assertFalse(p.recorder);
        assertFalse(p.waiting);
        assertEquals(1, box.calls.size());
    }
}
