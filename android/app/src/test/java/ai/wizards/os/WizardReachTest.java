package ai.wizards.os;

import static org.junit.Assert.*;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.json.JSONObject;
import org.junit.Test;

/** wizard-ux issue 3118: the switcher's background check asks only Wizards it could switch to, and says yes or no. */
public class WizardReachTest {
    static final String HERE = "https://archimedes.tail1234.ts.net";

    @Test public void asksOnlyOneTapSwitchTargets() {
        List<String> t = WizardReach.targets(HERE, "[\"https://forum.tail1234.ts.net\",\"https://forum.tail1234.ts.net/\",\"" + HERE
            + "\",\"https://evil.example\",\"https://other.tail9999.ts.net\",\"http://plain.tail1234.ts.net\",42,\"javascript:alert(1)\"]", false);
        assertEquals(Arrays.asList("https://forum.tail1234.ts.net"), t);
        assertTrue(WizardReach.targets(HERE, "not json", false).isEmpty());
        assertTrue(WizardReach.targets(HERE, null, false).isEmpty());
        StringBuilder many = new StringBuilder("[");
        for (int i = 0; i < 40; i++) many.append(i == 0 ? "" : ",").append("\"https://w").append(i).append(".tail1234.ts.net\"");
        assertEquals(WizardReach.MAX, WizardReach.targets(HERE, many.append("]").toString(), false).size());
    }

    @Test public void forgetListIsNormalizedOrigins() {
        assertEquals(Arrays.asList("https://forum.tail1234.ts.net"), WizardReach.origins("[\"https://forum.tail1234.ts.net\",\"https://forum.tail1234.ts.net\",\"nope\",7]", false));
        assertTrue(WizardReach.origins("{}", false).isEmpty());
    }

    @Test public void tellsThePageYesOrNoPerOrigin() throws Exception {
        Map<String, Boolean> r = new LinkedHashMap<>();
        r.put("https://forum.tail1234.ts.net", false); r.put("https://keep.tail1234.ts.net", true);
        String s = WizardReach.script(r);
        assertTrue(s.startsWith("window.dispatchEvent(new CustomEvent('wos-wizard-reach',{detail:"));
        String detail = s.substring(s.indexOf("{detail:") + 8, s.length() - 3);
        JSONObject res = new JSONObject(detail).getJSONObject("results");
        assertFalse(res.getBoolean("https://forum.tail1234.ts.net"));
        assertTrue(res.getBoolean("https://keep.tail1234.ts.net"));
    }
}
