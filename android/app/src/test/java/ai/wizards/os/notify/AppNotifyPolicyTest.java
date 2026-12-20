package ai.wizards.os.notify;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import java.util.HashSet;
import java.util.Set;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

/* Phone notifications per app (wizard-ux issue 1567, on for everyone). */
public class AppNotifyPolicyTest {
    static JSONObject item(String id, double time, String title, int priority, String... tags) throws Exception {
        JSONObject o = new JSONObject().put("id", id).put("time", time).put("title", title).put("message", "Body of " + id).put("priority", priority);
        JSONArray t = new JSONArray();
        for (String s : tags) t.put(s);
        return o.put("tags", t);
    }

    @Test
    public void anItemBelongsToItsTaggedApp() throws Exception {
        assertEquals("messenger", AppNotifyPolicy.appOf(item("a", 1, "x", 3, "cron", "app:messenger")));
        assertEquals("wizard-mail", AppNotifyPolicy.appOf(new JSONObject().put("from", "wizard-mail")));
        assertEquals("notifications", AppNotifyPolicy.appOf(item("a", 1, "x", 3, "app:Not Valid")));
        assertEquals("notifications", AppNotifyPolicy.appOf(new JSONObject().put("from", "../etc")));
    }

    @Test
    public void theFirstReadPostsNothingAndOnlyMovesTheWatermark() throws Exception {
        JSONArray items = new JSONArray().put(item("a", 100, "Old", 4, "app:messenger")).put(item("b", 90, "Older", 4));
        AppNotifyPolicy.Pass p = AppNotifyPolicy.pass(items, null, -1, new HashSet<>());
        assertEquals(0, p.post.size());
        assertEquals(100, p.since, 0);
    }

    @Test
    public void newItemsArePostedNewestFirstUnderTheirOwnApps() throws Exception {
        JSONArray items = new JSONArray()
                .put(item("m1", 110, "Ana: lunch?", 3, "app:messenger"))
                .put(item("c1", 120, "Reply ready", 3, "app:chats"))
                .put(item("old", 100, "Seen before", 3, "app:messenger"));
        AppNotifyPolicy.Pass p = AppNotifyPolicy.pass(items, null, 100, new HashSet<>());
        assertEquals(2, p.post.size());
        assertEquals("c1", p.post.get(0).id);
        assertEquals("chats", p.post.get(0).app);
        assertEquals("messenger", p.post.get(1).app);
        assertEquals(120, p.since, 0);
        assertTrue(!AppNotifyPolicy.channelId("messenger").equals(AppNotifyPolicy.channelId("chats")));
    }

    @Test
    public void quietReadOffAndAlreadyPostedItemsStayOffThePhone() throws Exception {
        JSONArray items = new JSONArray()
                .put(item("quiet", 110, "All clear", 2, "cron", "app:sniper"))
                .put(item("read", 111, "Read", 3, "app:messenger").put("read", true))
                .put(item("archived", 112, "Done", 3).put("archived", true))
                .put(item("muted", 113, "Sale", 3, "app:second-hand"))
                .put(item("dup", 114, "Twice", 3, "app:messenger"))
                .put(item("ok", 115, "Hi", 3, "app:messenger"));
        JSONObject routes = new JSONObject().put("second-hand", "off").put("messenger", "badge");
        Set<String> posted = new HashSet<>();
        posted.add("dup");
        AppNotifyPolicy.Pass p = AppNotifyPolicy.pass(items, routes, 100, posted);
        assertEquals(1, p.post.size());
        assertEquals("ok", p.post.get(0).id);
        assertEquals(115, p.since, 0);
    }

    @Test
    public void theMorningReportLevelAndSystemNotesStayOffThePhone() throws Exception {
        JSONArray items = new JSONArray()
                .put(item("agent", 120, "Hermes release review", 3))
                .put(item("sys", 121, "3 apps updated", 3))
                .put(item("systag", 122, "Something", 3, "wizard-system", "connections"))
                .put(item("app", 123, "Ana: lunch?", 3, "app:messenger"));
        JSONObject routes = new JSONObject().put("notifications", "daily");
        AppNotifyPolicy.Pass p = AppNotifyPolicy.pass(items, routes, 100, new HashSet<>());
        assertEquals(1, p.post.size());
        assertEquals("app", p.post.get(0).id);
        // A System kind the owner moved to Chats does reach the phone.
        p = AppNotifyPolicy.pass(items, new JSONObject().put("system:app-updates", "chats"), 100, new HashSet<>());
        assertEquals(3, p.post.size());
    }

    @Test
    public void anItemThatNeedsTheOwnerFollowsNotificationsLevel() throws Exception {
        JSONObject urgent = item("u", 120, "Payment failed", 4, "app:second-hand");
        assertEquals("notifications", AppNotifyPolicy.routeOf(urgent));
        assertEquals("second-hand", AppNotifyPolicy.appOf(urgent));
        JSONArray items = new JSONArray().put(urgent);
        assertEquals(1, AppNotifyPolicy.pass(items, new JSONObject().put("second-hand", "off"), 100, new HashSet<>()).post.size());
        assertEquals(0, AppNotifyPolicy.pass(items, new JSONObject().put("notifications", "off"), 100, new HashSet<>()).post.size());
    }

    @Test
    public void aBacklogIsCappedPerRead() throws Exception {
        JSONArray items = new JSONArray();
        for (int i = 0; i < 12; i++) items.put(item("n" + i, 200 + i, "N" + i, 3, "app:messenger"));
        AppNotifyPolicy.Pass p = AppNotifyPolicy.pass(items, null, 100, new HashSet<>());
        assertEquals(AppNotifyPolicy.MAX_PER_PASS, p.post.size());
        assertEquals("n11", p.post.get(0).id);
        assertEquals(211, p.since, 0);
    }

    @Test
    public void channelsAreNamedAfterTheApp() throws Exception {
        JSONObject names = new JSONObject().put("messenger", "Messenger");
        assertEquals("Messenger", AppNotifyPolicy.channelName("messenger", names));
        assertEquals("Mail", AppNotifyPolicy.channelName("wizard-mail", names));
        assertEquals("Second hand", AppNotifyPolicy.channelName("second-hand", null));
        assertEquals("Notifications", AppNotifyPolicy.channelName("notifications", null));
        assertEquals("app-messenger", AppNotifyPolicy.channelId("messenger"));
    }

    @Test
    public void aTapOpensTheItemOnThisWizardOrElseTheApp() {
        String o = "https://box.example.ts.net";
        assertEquals(o + "/messenger/?chat=42", AppNotifyPolicy.target(o, "/messenger/?chat=42", "messenger"));
        assertEquals(o + "/messenger/#c42", AppNotifyPolicy.target(o + "/", o + "/messenger/#c42", "messenger"));
        assertEquals(o + "/wizard-os-home/?open=messenger", AppNotifyPolicy.target(o, "https://evil.example/x", "messenger"));
        assertEquals(o + "/wizard-os-home/?open=messenger", AppNotifyPolicy.target(o, o + ".evil.example/x", "messenger"));
        assertEquals(o + "/wizard-os-home/?open=messenger", AppNotifyPolicy.target(o, "//evil.example/x", "messenger"));
        assertEquals(o + "/wizard-os-home/?open=messenger", AppNotifyPolicy.target(o, "javascript:alert(1)", "messenger"));
        assertEquals(o + "/wizard-os-home/?open=notifications", AppNotifyPolicy.target(o, "", "notifications"));
    }

    /* Chat replies as Chats notifications (wizard-ux issue 1619, switch wizard/phone-chat-replies). */
    static JSONObject reply(String id, double time, String link, String... tags) throws Exception {
        return item(id, time, "Trip plan", 3, tags).put("link", link).put("from", "chats");
    }

    @Test
    public void aChatReplyTheBoxPostedOpensItsThreadUnderChats() throws Exception {
        String link = "https://box.example.ts.net:8796/wizard-os-home/?session=20261126_010203_ab12";
        JSONArray items = new JSONArray()
                .put(reply("r1", 200, link, "app:chats", "chat-reply"))
                .put(item("m1", 190, "Carlos", 3, "app:messenger"));
        AppNotifyPolicy.Pass p = AppNotifyPolicy.pass(items, new JSONObject(), 100, new HashSet<>());
        assertEquals(2, p.post.size());
        assertEquals("chats", p.post.get(0).app);
        assertEquals("app-chats", AppNotifyPolicy.channelId(p.post.get(0).app));
        assertEquals("Chats", AppNotifyPolicy.channelName("chats", null));
        assertEquals("20261126_010203_ab12", p.post.get(0).thread);
        assertEquals(null, p.post.get(1).thread); // any other app keeps opening its link or the app
    }

    @Test
    public void onlyATaggedChatsReplyWithAValidThreadCarriesOne() throws Exception {
        String o = "https://box.example.ts.net/wizard-os-home/";
        assertEquals("abc", AppNotifyPolicy.threadOf(reply("a", 1, o + "?view=chats&session=abc", "app:chats", "chat-reply")));
        assertEquals(null, AppNotifyPolicy.threadOf(reply("a", 1, o + "?session=a%20b", "app:chats", "chat-reply")));
        assertEquals(null, AppNotifyPolicy.threadOf(reply("a", 1, o + "?session=abc", "app:chats"))); // not a box reply
        assertEquals(null, AppNotifyPolicy.threadOf(reply("a", 1, o + "?session=abc", "app:messenger", "chat-reply")));
        assertEquals(null, AppNotifyPolicy.threadOf(reply("a", 1, o + "?session=..", "app:chats", "chat-reply")));
        assertEquals(null, AppNotifyPolicy.threadOf(reply("a", 1, o, "app:chats", "chat-reply")));
        assertEquals(null, AppNotifyPolicy.threadOf(reply("a", 1, o + "?session=" + "x".repeat(181), "app:chats", "chat-reply")));
    }

    @Test
    public void chatsSetToOffInNotificationsKeepsRepliesOffThePhone() throws Exception {
        JSONArray items = new JSONArray().put(reply("r1", 200, "https://b.example/wizard-os-home/?session=s1", "app:chats", "chat-reply"));
        assertEquals(0, AppNotifyPolicy.pass(items, new JSONObject().put("chats", "off"), 100, new HashSet<>()).post.size());
    }

    /* What buzzes this phone per source (wizard-os issue 1197, on for everyone). */
    static JSONArray mix() throws Exception {
        return new JSONArray()
                .put(item("r1", 110, "Trip plan", 3, "app:chats", "chat-reply").put("link", "https://w.test/wizard-os-home/?session=t1"))
                .put(item("r2", 111, "Deploy", 3, "app:chats", "chat-reply").put("link", "https://w.test/wizard-os-home/?session=t2").put("message", "Your Wizard is waiting on you"))
                .put(item("n1", 112, "Backup done", 3))
                .put(item("n2", 113, "Disk full", 3, "needs-you"))
                .put(item("c1", 114, "Standup moved", 3, "app:wizard-calendar"))
                .put(item("c2", 115, "Flight changed", 4, "app:wizard-calendar"))
                .put(item("m1", 116, "Ana: lunch?", 3, "app:messenger"));
    }

    static String ids(AppNotifyPolicy.Pass p) {
        java.util.List<String> out = new java.util.ArrayList<>();
        for (AppNotifyPolicy.Note n : p.post) out.add(n.id);
        java.util.Collections.sort(out);
        return String.join(",", out);
    }

    static AppNotifyPolicy.Pass run(JSONObject phone) throws Exception {
        JSONObject routes = new JSONObject().put("messenger", "chats").put("wizard-calendar", "chats");
        java.util.List<AppNotifyPolicy.Note> all = new java.util.ArrayList<>();
        // MAX_PER_PASS is 5: read the mix in two halves so every decision is seen
        JSONArray a = mix(), first = new JSONArray(), second = new JSONArray();
        for (int i = 0; i < a.length(); i++) (i < 4 ? first : second).put(a.get(i));
        AppNotifyPolicy.Pass p1 = AppNotifyPolicy.pass(first, routes, 100, new HashSet<>(), phone);
        AppNotifyPolicy.Pass p2 = AppNotifyPolicy.pass(second, routes, 100, new HashSet<>(), phone);
        all.addAll(p1.post); all.addAll(p2.post);
        return new AppNotifyPolicy.Pass(all, Math.max(p1.since, p2.since));
    }

    @Test
    public void noLevelsGivenMeansEveryItemPosts() throws Exception {
        assertEquals("c1,c2,m1,n1,n2,r1,r2", ids(run(null)));
        // the four-argument call gives no levels
        JSONArray items = new JSONArray().put(item("n1", 112, "Backup done", 3));
        assertEquals(1, AppNotifyPolicy.pass(items, null, 100, new HashSet<>()).post.size());
    }

    @Test
    public void defaultsAreRepliesNeedsYouAndMessages() throws Exception {
        // nothing saved: every chat reply, Notifications only when it needs you, Messenger everything, Calendar important
        assertEquals("c2,m1,n2,r1,r2", ids(run(new JSONObject())));
        assertEquals("all", AppNotifyPolicy.phoneDefault("chats"));
        assertEquals("needs", AppNotifyPolicy.phoneDefault("notifications"));
        assertEquals("all", AppNotifyPolicy.phoneDefault("messenger"));
        assertEquals("needs", AppNotifyPolicy.phoneDefault("wizard-calendar"));
        // the same table as the shell's (tests/phone-notify-choice.test.mjs "defaults: ...")
        String[][] table = {{"chats", "all"}, {"messenger", "all"}, {"tg-style", "all"}, {"telegram", "all"},
                {"notifications", "needs"}, {"wizard-calendar", "needs"}, {"wizard-mail", "needs"}};
        for (String[] t : table) assertEquals(t[0], t[1], AppNotifyPolicy.phoneLevel(new JSONObject(), t[0]));
    }

    @Test
    public void eachSourceFollowsItsOwnChoice() throws Exception {
        JSONObject phone = new JSONObject().put("chats", "needs").put("notifications", "all").put("messenger", "none").put("wizard-calendar", "all");
        assertEquals("c1,c2,n1,n2,r2", ids(run(phone)));
        phone = new JSONObject().put("chats", "none").put("notifications", "none").put("messenger", "needs").put("wizard-calendar", "none");
        assertEquals("", ids(run(phone)));
        // an unknown saved value reads as the default
        assertEquals("needs", AppNotifyPolicy.phoneLevel(new JSONObject().put("notifications", "loud"), "notifications"));
    }

    @Test
    public void routingStillComesFirstAndSkippedItemsNeverComeBackLater() throws Exception {
        JSONObject routes = new JSONObject().put("wizard-calendar", "off");
        JSONObject phone = new JSONObject().put("wizard-calendar", "all").put("notifications", "needs");
        JSONArray items = new JSONArray().put(item("c1", 115, "Standup moved", 3, "app:wizard-calendar")).put(item("n1", 116, "Backup done", 3));
        AppNotifyPolicy.Pass p = AppNotifyPolicy.pass(items, routes, 100, new HashSet<>(), phone);
        assertEquals(0, p.post.size());
        assertEquals(116, p.since, 0);
        assertEquals(0, AppNotifyPolicy.pass(items, routes, p.since, new HashSet<>(), new JSONObject().put("notifications", "all")).post.size());
    }

    @Test
    public void aChatReplyIsChatsWhereverItIsFiled() throws Exception {
        assertEquals("chats", AppNotifyPolicy.phoneSource(item("r", 1, "x", 3, "app:chats", "chat-reply")));
        assertEquals("messenger", AppNotifyPolicy.phoneSource(item("m", 1, "x", 3, "app:messenger")));
        assertEquals("notifications", AppNotifyPolicy.phoneSource(item("n", 1, "x", 3)));
    }

    /* Alerts look like alerts (humanitylabs-org/wizard-ux#2867, on for everyone): the push's sub-text names an alert
     * and its source; a chat reply or a message app keeps its sender. The shell's Inbox chip (web/core/notif-bell.js
     * WosBell.alertLabel) follows the same table (tests/alert-labels.test.mjs). */
    static String sub(JSONObject it, String channel) throws Exception {
        AppNotifyPolicy.Pass p = AppNotifyPolicy.pass(new JSONArray().put(it.put("time", 10)),
                new JSONObject().put("system:wizard-updates", "chats").put("system:app-updates", "chats"), 1, new HashSet<>());
        assertEquals(1, p.post.size());
        return AppNotifyPolicy.subText(p.post.get(0), channel);
    }

    @Test
    public void anAlertsPushNamesItAndItsSource() throws Exception {
        // A scheduled job's result, an agent note, a System notice, an app's alert, a reminder.
        assertEquals("Alert · Scheduled job", sub(item("a", 0, "Firecrawl credit watch", 3, "cron"), "Notifications"));
        assertEquals("Alert · Scheduled job", sub(item("s", 0, "Security Watch", 3).put("source", "cron"), "Notifications"));
        assertEquals("Alert · Notifications", sub(item("n", 0, "Disk almost full", 3), "Notifications"));
        assertEquals("Alert · App updates", sub(item("u", 0, "App updates need a look", 3), "Notifications"));
        assertEquals("Alert · Wizard updates", sub(item("w", 0, "Restart needed", 3, "wizard-system", "wizard-updates"), "Notifications"));
        assertEquals("Alert · Mail", sub(item("m", 0, "Mail keeps crashing", 3, "app:wizard-mail"), "Mail"));
        assertEquals("Reminder", sub(item("r", 0, "Call the bank", 3, "reminder"), "Notifications"));
        assertEquals("Reminder", sub(item("r2", 0, "Reminder: call the bank", 3), "Notifications"));
    }

    @Test
    public void chatRepliesAndMessagesKeepTheirSender() throws Exception {
        JSONObject reply = item("c", 0, "Archimedes", 3, "app:chats", "chat-reply").put("link", "/wizard-os-home/?session=abc");
        assertEquals("Chats", sub(reply, "Chats"));
        assertEquals("Messenger", sub(item("dm", 0, "Carlos", 3, "app:messenger"), "Messenger"));
        assertEquals("Telegram", sub(item("tg", 0, "Ana", 3, "app:telegram"), "Telegram"));
        assertEquals(null, AppNotifyPolicy.alertKind(item("dm", 0, "Carlos", 3, "app:tg-style")));
    }

    // Wizard Messenger issue 928: the owner read the chat, so Messenger marked its Notifications items read; the notes
    // this phone posted for them leave the shade. Never a note this phone did not post, never an unread item.
    @Test
    public void postedNotesWhoseItemIsNowReadLeaveTheShade() throws Exception {
        JSONArray items = new JSONArray()
                .put(item("read-posted", 100, "Lena", 3, "app:messenger").put("read", true))
                .put(item("archived-posted", 101, "Bram", 3, "app:messenger").put("archived", true))
                .put(item("unread-posted", 102, "Cora", 3, "app:messenger"))
                .put(item("read-never-posted", 103, "Dan", 3, "app:messenger").put("read", true));
        Set<String> posted = new HashSet<>(java.util.Arrays.asList("read-posted", "archived-posted", "unread-posted"));
        assertEquals(java.util.Arrays.asList("read-posted", "archived-posted"), AppNotifyPolicy.readPosted(items, posted));
        assertTrue(AppNotifyPolicy.readPosted(items, new HashSet<>()).isEmpty());
        assertTrue(AppNotifyPolicy.readPosted(null, posted).isEmpty());
    }
}
