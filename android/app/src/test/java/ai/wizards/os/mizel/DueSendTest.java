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
        int claimStatus = 200, runStatus = 200, recorderStatus = 200, takenTitles = 0, resultFails = 0;
        /** Where this box's Recorder screen runs; the other base answers like a shell page (not a due list). */
        String live = "/mizel/live/";

        @Override public JSONObject json(String method, String path, JSONObject body, String... h) throws IOException {
            calls.add(method + " " + path); bodies.add(body); headers.add(h);
            try {
                if (path.endsWith(DueSend.DUE)) {
                    if (recorderStatus != 200 || !path.startsWith(live)) throw new DueSend.Failure(recorderStatus == 200 ? 200 : recorderStatus, "not JSON", "<!doctype html>");
                    return new JSONObject().put("due", due);
                }
                if (!path.startsWith("/wizard/") && !path.startsWith(live)) throw new DueSend.Failure(404, "HTTP 404", "");
                if (path.endsWith(DueSend.CLAIM)) {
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
                if (path.endsWith(DueSend.RESULT) && resultFails-- > 0) throw new DueSend.Failure(502, "HTTP 502", "");
                if (path.endsWith(DueSend.RESULT)) return new JSONObject().put("send", new JSONObject().put("status", body.has("error") ? "failed" : "sent"));
            } catch (org.json.JSONException e) { throw new IOException(e); }
            throw new DueSend.Failure(404, "HTTP 404", "");
        }
    }

    static JSONObject item(String id, boolean sending, String failedAt) throws Exception { return item(id, "private", sending, failedAt); }

    static JSONObject item(String id, String agent, boolean sending, String failedAt) throws Exception {
        return new JSONObject().put("meetingId", id).put("agent", agent).put("at", "2026-12-07T02:51:00.000Z")
                .put("failedAt", failedAt == null ? JSONObject.NULL : failedAt).put("error", JSONObject.NULL).put("sending", sending);
    }

    @Test public void aDueRecordingIsClaimedSentToItsAgentAndReported() throws Exception {
        Box box = new Box();
        box.due.put(item("mt_a", false, null));
        DueSend.Pass p = DueSend.pump(box, NOW, new SecureRandom());
        assertEquals(1, p.sent);
        assertEquals("the phone's screen path answers no due list on a store install: the app's own address does",
                java.util.Arrays.asList("GET /mizel-live/deliveries/due", "GET /mizel/live/deliveries/due", "POST /mizel/live/deliveries/claim",
                "POST /wizard/hermes/api/sessions?agent=private", "POST /wizard/hermes/v1/runs?agent=private", "POST /mizel/live/deliveries/result"), box.calls);
        assertEquals("/mizel/live/", p.base);
        JSONObject claim = box.bodies.get(2), session = box.bodies.get(3), run = box.bodies.get(4), result = box.bodies.get(5);
        assertEquals("mt_a", claim.getString("meetingId"));
        assertFalse("an automatic send, not a tap", claim.getBoolean("manual"));
        assertEquals("Private agent", claim.getString("agentLabel"));
        assertEquals("wizard-mobile", session.getString("source"));
        assertEquals("private", session.getString("agent"));
        assertEquals(session.getString("id"), run.getString("session_id"));
        assertEquals("transcript", run.getString("input"));
        assertEquals("Idempotency-Key", box.headers.get(4)[0]);
        assertEquals("send_1", box.headers.get(4)[1]);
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
        assertEquals(java.util.Arrays.asList("GET /mizel-live/deliveries/due", "GET /mizel/live/deliveries/due"), box.calls);
        assertEquals("after five minutes it is tried again", 1, DueSend.toTry(box.due, failedAt + DueSend.RETRY_MS + 1).size());
    }

    @Test public void aLostRaceSendsNothing() throws Exception {
        Box box = new Box();
        box.claimStatus = 409;
        box.due.put(item("mt_a", false, null));
        DueSend.Pass p = DueSend.pump(box, NOW, new SecureRandom());
        assertEquals(0, p.sent);
        assertEquals(java.util.Arrays.asList("GET /mizel-live/deliveries/due", "GET /mizel/live/deliveries/due", "POST /mizel/live/deliveries/claim"), box.calls);
    }

    @Test public void anAgentThatIsDownIsReportedSoTheServerKeepsItDue() throws Exception {
        Box box = new Box();
        box.runStatus = 503;
        box.due.put(item("mt_a", false, null));
        DueSend.Pass p = DueSend.pump(box, NOW, new SecureRandom());
        assertEquals(0, p.sent);
        assertEquals(1, p.failed);
        assertEquals("POST /mizel/live/deliveries/result", box.calls.get(box.calls.size() - 1));
        assertTrue(box.bodies.get(box.bodies.size() - 1).getString("error").length() > 0);
    }

    @Test public void aTakenTitleTriesTheNextOne() throws Exception {
        Box box = new Box();
        box.takenTitles = 1;
        box.due.put(item("mt_a", false, null));
        assertEquals(1, DueSend.pump(box, NOW, new SecureRandom()).sent);
        assertTrue(box.bodies.get(4).getString("title").startsWith("Recorder · Weekly sync → Private agent · "));
    }

    @Test public void noRecorderOnThisWizardIsQuiet() throws Exception {
        Box box = new Box();
        box.recorderStatus = 404;
        DueSend.Pass p = DueSend.pump(box, NOW, new SecureRandom());
        assertFalse(p.recorder);
        assertFalse(p.waiting);
        assertEquals(2, box.calls.size());
    }

    @Test public void aBoxWhoseScreenRunsAsAHostServiceUsesThatList() throws Exception {
        Box box = new Box();
        box.live = "/mizel-live/";
        box.due.put(item("mt_a", false, null));
        DueSend.Pass p = DueSend.pump(box, NOW, new SecureRandom());
        assertEquals(1, p.sent);
        assertEquals("/mizel-live/", p.base);
        assertEquals("POST /mizel-live/deliveries/claim", box.calls.get(1));
        assertEquals("POST /mizel-live/deliveries/result", box.calls.get(box.calls.size() - 1));
    }

    @Test public void aRunTheAgentAcceptedIsNeverReportedAsFailed() throws Exception {
        Box box = new Box();
        box.resultFails = 1;
        box.due.put(item("mt_a", false, null));
        DueSend.Pass p = DueSend.pump(box, NOW, new SecureRandom());
        assertEquals(1, p.sent);
        for (int i = 0; i < box.calls.size(); i++) {
            if (box.calls.get(i).endsWith(DueSend.RESULT)) assertFalse("never an error after the run was accepted", box.bodies.get(i).has("error"));
        }
        assertEquals("the success report is tried again", 2, box.calls.stream().filter(c -> c.endsWith(DueSend.RESULT)).count());
    }

    @Test public void theMainAgentAndARoutedAgentTakeTheSameStepsEachToItsOwnAgent() throws Exception {
        for (String agent : new String[] { "hermes", "private" }) {
            Box box = new Box();
            box.due.put(item("mt_" + agent, agent, false, null));
            assertEquals(1, DueSend.pump(box, NOW, new SecureRandom()).sent);
            assertEquals("POST /wizard/hermes/api/sessions?agent=" + agent, box.calls.get(3));
            assertEquals("POST /wizard/hermes/v1/runs?agent=" + agent, box.calls.get(4));
            assertEquals(agent, box.bodies.get(3).getString("agent"));
            assertEquals(agent, box.bodies.get(4).getString("agent"));
            assertEquals(agent.equals("private") ? "Private agent" : agent, box.bodies.get(2).getString("agentLabel"));
        }
    }
}
