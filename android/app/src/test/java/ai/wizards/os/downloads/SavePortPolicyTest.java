package ai.wizards.os.downloads;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;

import org.junit.Test;

/** wizard-ux issue 2519: the shell's Save port reads only its own request shape and always answers in one form. */
public class SavePortPolicyTest {
    @Test public void readsTheShellsRequest() {
        SavePortPolicy.Request r = SavePortPolicy.parse("save1\ns1\nMessenger%20photo%202026-12-07%2010.03.jpg\nimage%2Fjpeg\nQUJD");
        assertNotNull(r);
        assertEquals("s1", r.id);
        assertEquals("Messenger photo 2026-12-07 10.03.jpg", r.name);
        assertEquals("image/jpeg", r.mime);
        assertEquals("QUJD", r.b64);
        assertEquals("a+b.png", SavePortPolicy.parse("save1\ns2\na%2Bb.png\n\nQUJD").name);
    }

    @Test public void refusesAnythingElse() {
        assertNull(SavePortPolicy.parse(null));
        assertNull(SavePortPolicy.parse(""));
        assertNull(SavePortPolicy.parse("{\"v\":1,\"id\":\"x\",\"method\":\"list\"}"));
        assertNull(SavePortPolicy.parse("save1\ns1\nname.jpg\nimage/jpeg\n"));        // no bytes
        assertNull(SavePortPolicy.parse("save1\n\nname.jpg\nimage/jpeg\nQUJD"));      // no id
        assertNull(SavePortPolicy.parse("save1\n\"x\nname.jpg\nimage/jpeg\nQUJD"));   // an id that would break the reply
        assertNull(SavePortPolicy.parse("save1\ns1\nname.jpg\nimage/jpeg\"><\nQUJD")); // a made-up type
        assertNull(SavePortPolicy.parse("save1\ns1\nname.jpg"));
    }

    @Test public void answersInOneForm() {
        assertEquals("{\"v\":1,\"id\":\"s1\",\"result\":\"saved-downloads\"}", SavePortPolicy.reply("s1", "saved-downloads"));
        assertEquals("{\"v\":1,\"id\":\"s1\",\"result\":\"unsupported\"}", SavePortPolicy.reply("s1", "unsupported"));
        assertEquals("{\"v\":1,\"id\":\"s1\",\"result\":\"failed\"}", SavePortPolicy.reply("s1", "anything"));
    }
}
