package ai.wizards.os.downloads;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.json.JSONObject;
import org.junit.Test;

import java.util.ArrayList;
import java.util.List;

public class DownloadsPolicyTest {
    private static DownloadsPolicy.Item item(long id, String status, long started) {
        DownloadsPolicy.Item it = new DownloadsPolicy.Item();
        it.id = id; it.name = "f" + id + ".pdf"; it.status = status; it.started = started;
        return it;
    }

    @Test public void serverNameWinsOverTheUrlsRandomId() { // issue 1342: Messenger's header carried the real name
        // Messenger web.py for a long or non-ASCII name: a safe ASCII filename plus the real one in filename*.
        String h = "attachment; filename=\"R_sum_long.pdf\"; filename*=UTF-8''R%C3%A9sum%C3%A9%20long.pdf";
        assertEquals("Résumé long.pdf", DownloadsPolicy.dispositionName(h));
        assertEquals("report.pdf", DownloadsPolicy.dispositionName("attachment; filename=\"report.pdf\""));
        assertEquals("report.pdf", DownloadsPolicy.dispositionName("inline; filename=report.pdf"));
        assertEquals("a;b.pdf", DownloadsPolicy.dispositionName("attachment; filename=\"a;b.pdf\""));
        assertEquals("x\"y.pdf", DownloadsPolicy.dispositionName("attachment; FILENAME=\"x\\\"y.pdf\""));
        assertEquals("caf\u00e9.txt", DownloadsPolicy.dispositionName("attachment; filename*=iso-8859-1'en'caf%E9.txt"));
        // unreadable filename* falls back to filename; no name at all is null (Android's guess then applies)
        assertEquals("plain.pdf", DownloadsPolicy.dispositionName("attachment; filename*=UTF-8''bad%G1; filename=\"plain.pdf\""));
        assertEquals("plain.pdf", DownloadsPolicy.dispositionName("attachment; filename*=KOI8-R''x; filename=plain.pdf"));
        assertEquals(null, DownloadsPolicy.dispositionName("attachment"));
        assertEquals(null, DownloadsPolicy.dispositionName(null));
        assertEquals(null, DownloadsPolicy.dispositionName("attachment; filename=\"\""));
    }

    @Test public void repeatedNamesGetAFreeVariant() {
        java.util.Set<String> used = new java.util.HashSet<>(java.util.Arrays.asList("report.pdf", "report (1).pdf", "notes"));
        assertEquals("report (2).pdf", DownloadsPolicy.uniqueName("report.pdf", used::contains));
        assertEquals("notes (1)", DownloadsPolicy.uniqueName("notes", used::contains));
        assertEquals("new.pdf", DownloadsPolicy.uniqueName("new.pdf", used::contains));
    }

    @Test public void quietDownloadsFinishingAwayGetWizardsOwnNote() throws Exception {
        DownloadsPolicy.Item it = item(5, "done", 1);
        it.quiet = true;
        assertTrue(DownloadsPolicy.awayNotice(it, false));
        assertFalse(DownloadsPolicy.awayNotice(it, true));       // the page shows its own banner
        it.quiet = false;
        assertFalse(DownloadsPolicy.awayNotice(it, false));      // Android's own notification already says it
        DownloadsPolicy.Item running = item(6, "running", 1);
        running.quiet = true;
        assertFalse(DownloadsPolicy.awayNotice(running, false));
        DownloadsPolicy.Item cancelled = item(8, "gone", 1);
        cancelled.quiet = true;
        assertFalse(DownloadsPolicy.awayNotice(cancelled, false)); // cancelled from the tray: no "Downloaded"
        // quiet survives the saved list but is never sent to the page
        List<DownloadsPolicy.Item> l = new ArrayList<>();
        DownloadsPolicy.Item q = item(7, "done", 2); q.quiet = true; l.add(q);
        assertTrue(DownloadsPolicy.parse(DownloadsPolicy.serialize(l)).get(0).quiet);
        assertFalse(new JSONObject(DownloadsPolicy.listJson(l)).getJSONArray("items").getJSONObject(0).has("quiet"));
    }

    @Test public void aRunningDownloadOfUnknownSizeSendsNoSize() throws Exception { // or the page would show 100% from the first byte
        DownloadsPolicy.Item it = item(9, "running", 1);
        it.total = -1; it.got = 5000;
        assertEquals(-1, it.toJson().getLong("size"));
        it.status = "done";
        assertEquals(5000, it.toJson().getLong("size"));
    }

    @Test public void savedNamesAreSafeOnDisk() {
        assertEquals("a_b_c.pdf", DownloadsPolicy.saveName("a:b?c.pdf"));
        assertEquals("evil.txt", DownloadsPolicy.saveName("../../evil.txt"));
        assertEquals("_profile", DownloadsPolicy.saveName(".profile"));
        assertEquals("Résumé.pdf", DownloadsPolicy.saveName("Résumé.pdf"));
        assertEquals("download", DownloadsPolicy.saveName(null));
    }

    /** A link in a Pages page: no server name, a generic type. Android's guess for it (here as on Android 11) cannot be opened. */
    @Test public void aFileKeepsTheAddressOwnNameUnlessTheTypeSaysOtherwise() { // issue 3473
        String octet = "application/octet-stream";
        assertEquals("WizardKeyboard-1.apk", DownloadsPolicy.fileName(null, "WizardKeyboard-1.apk", octet, "WizardKeyboard-1.bin"));
        assertEquals("application/vnd.android.package-archive", DownloadsPolicy.openMime(octet, "WizardKeyboard-1.apk")); // what Open hands over
        assertEquals("App.apk", DownloadsPolicy.fileName("attachment", "App.apk", "application/zip", "App.zip"));
        assertEquals("App.apk", DownloadsPolicy.fileName(null, "App.apk", null, "App.bin"));
        assertEquals("data.xyz", DownloadsPolicy.fileName(null, "data.xyz", "binary/octet-stream", "data.bin"));
        assertEquals("notes.md", DownloadsPolicy.fileName(null, "notes.md", "text/plain; charset=utf-8", "notes.txt"));
        assertEquals("given.pdf", DownloadsPolicy.fileName("attachment; filename=\"given.pdf\"", "media.apk", octet, "media.bin"));
        assertEquals("export.pdf", DownloadsPolicy.fileName(null, "export.php", "application/pdf", "export.pdf"));
        assertEquals("plan.pdf", DownloadsPolicy.fileName(null, "plan.docx", "application/pdf", "plan.pdf"));
        assertEquals("a1b2c3.bin", DownloadsPolicy.fileName(null, "a1b2c3", octet, "a1b2c3.bin"));
        assertEquals("downloadfile.bin", DownloadsPolicy.fileName(null, null, octet, "downloadfile.bin"));
    }

    @Test public void aTappedFileTheServerRefusesInAFrameIsNamed() { // issue 3473
        String frame = "text/html,application/xhtml+xml,*/*;q=0.8";
        assertEquals("gone-1.apk", DownloadsPolicy.failedLink(false, true, frame, 404, "gone-1.apk"));
        assertEquals("gone.epub", DownloadsPolicy.failedLink(false, true, frame, 401, "gone.epub"));
        assertEquals(null, DownloadsPolicy.failedLink(true, true, frame, 404, "gone-1.apk"));      // the shell itself
        assertEquals(null, DownloadsPolicy.failedLink(false, false, frame, 404, "gone-1.apk"));    // nobody tapped
        assertEquals(null, DownloadsPolicy.failedLink(false, true, "*/*", 404, "gone-1.apk"));     // a script's own fetch
        assertEquals(null, DownloadsPolicy.failedLink(false, true, frame, 200, "here.apk"));
        for (String page : new String[] { "index.html", "about", "photo.png", "data.json", null })
            assertEquals(null, DownloadsPolicy.failedLink(false, true, frame, 404, page));
        assertEquals("Couldn't download gone-1.apk", DownloadsPolicy.failedText("gone-1.apk"));
    }

    @Test public void theTrayAlwaysShowsProgressAndAndroidsPopUpStaysOut() { // issues 3473 and 1342
        assertEquals(android.app.DownloadManager.Request.VISIBILITY_VISIBLE, DownloadsPolicy.trayVisibility(true));
        assertEquals(android.app.DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED, DownloadsPolicy.trayVisibility(false));
        assertTrue(DownloadsPolicy.refusedText("a.zip").startsWith("Couldn't download a.zip"));
    }

    @Test public void namesAreSafeToShow() {
        assertEquals("report.pdf", DownloadsPolicy.displayName("/sdcard/Download/report.pdf"));
        assertEquals("evil.txt", DownloadsPolicy.displayName("..\\..\\evil.txt"));
        assertEquals("download", DownloadsPolicy.displayName(".."));
        assertEquals("download", DownloadsPolicy.displayName(null));
        assertEquals("a b.pdf", DownloadsPolicy.displayName("a\nb.pdf"));
        String n = DownloadsPolicy.displayName("x".repeat(300) + ".pdf");
        assertEquals(DownloadsPolicy.MAX_NAME, n.length());
        assertTrue(n.endsWith(".pdf"));
    }

    @Test public void downloadManagerStatusMapsToWords() {
        assertEquals("done", DownloadsPolicy.status(8));
        assertEquals("failed", DownloadsPolicy.status(16));
        assertEquals("running", DownloadsPolicy.status(2));
        assertEquals("paused", DownloadsPolicy.status(4));
        assertEquals("pending", DownloadsPolicy.status(1));
        assertEquals("pending", DownloadsPolicy.status(99));
    }

    @Test public void idsAreDigitsOnly() {
        assertEquals(42, DownloadsPolicy.parseId("42"));
        for (String bad : new String[]{null, "", "-1", "4 2", "4;2", "../1", "1234567890123456789", "0x10"})
            assertEquals(bad, -1, DownloadsPolicy.parseId(bad));
    }

    @Test public void specificTypeWinsOtherwiseTheFileNameDecides() {
        assertEquals("application/pdf", DownloadsPolicy.openMime("application/pdf", "x.bin"));
        assertEquals("application/pdf", DownloadsPolicy.openMime("application/pdf; charset=binary", "x"));
        assertEquals("application/pdf", DownloadsPolicy.openMime("application/octet-stream", "Plan.PDF"));
        assertEquals("application/pdf", DownloadsPolicy.openMime(null, "plan.pdf"));
        assertEquals("image/jpeg", DownloadsPolicy.openMime("*/*", "pic.jpeg"));
        assertEquals("application/octet-stream", DownloadsPolicy.openMime("", "mystery"));
        assertEquals("application/octet-stream", DownloadsPolicy.openMime("not a type", "mystery"));
    }

    @Test public void listKeepsThirtyNewestAndNeverDropsARunningOne() {
        List<DownloadsPolicy.Item> items = new ArrayList<>();
        for (int i = 0; i < 40; i++) items.add(item(i, "done", 1000 + i));
        items.add(item(100, "running", 1)); // oldest of all, still downloading
        List<DownloadsPolicy.Item> out = DownloadsPolicy.trim(items);
        assertEquals(31, out.size());
        assertEquals(39, out.get(0).id);                       // newest first
        assertTrue(out.stream().anyMatch(i -> i.id == 100));    // in-flight kept
        assertFalse(out.stream().anyMatch(i -> i.id == 0));     // oldest finished dropped
    }

    @Test public void listSurvivesStorageRoundTrip() {
        DownloadsPolicy.Item a = item(7, "running", 5000);
        a.total = 1000; a.got = 250; a.mime = "application/pdf";
        List<DownloadsPolicy.Item> back = DownloadsPolicy.parse(DownloadsPolicy.serialize(List.of(a)));
        assertEquals(1, back.size());
        assertEquals(7, back.get(0).id);
        assertEquals(1000, back.get(0).total);
        assertEquals(250, back.get(0).got);
        assertEquals("running", back.get(0).status);
        assertEquals(0, DownloadsPolicy.parse("not json").size());
        assertEquals(0, DownloadsPolicy.parse(null).size());
    }

    @Test public void pageJsonIsInertAndCarriesWhatTheSheetNeeds() throws Exception {
        DownloadsPolicy.Item a = item(9, "done", 1);
        a.name = "q\"</script>\u2028.pdf"; a.total = 4_700_000; a.got = 4_700_000; a.finished = 2;
        String json = DownloadsPolicy.eventJson("done", a);
        assertFalse(json.contains("</script>"));
        assertFalse(json.contains("\u2028"));
        JSONObject o = new JSONObject(json);
        assertEquals("done", o.getString("type"));
        assertEquals("9", o.getJSONObject("item").getString("id"));
        assertEquals(4_700_000, o.getJSONObject("item").getLong("size"));
        assertEquals("sync", new JSONObject(DownloadsPolicy.eventJson("sync", null)).getString("type"));
        JSONObject list = new JSONObject(DownloadsPolicy.listJson(List.of(a)));
        assertEquals(1, list.getJSONArray("items").length());
    }
}
