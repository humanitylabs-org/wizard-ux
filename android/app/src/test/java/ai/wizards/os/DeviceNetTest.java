package ai.wizards.os;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

/** wizard-ux issue 3140: airplane mode with Tailscale on is offline, even though the VPN network stays up. */
public class DeviceNetTest {
    @Test
    public void aVpnAloneIsNoNetwork() {
        assertFalse(DeviceNet.online(new boolean[][]{}));                       // airplane mode
        assertFalse(DeviceNet.online(new boolean[][]{{true, true}}));           // airplane mode, Tailscale still up
        assertFalse(DeviceNet.online(new boolean[][]{{false, false}}));         // Wi-Fi joined, no internet capability
        assertFalse(DeviceNet.online(null));
    }

    @Test
    public void wifiOrDataIsOnlineWithOrWithoutTheVpn() {
        assertTrue(DeviceNet.online(new boolean[][]{{true, false}}));
        assertTrue(DeviceNet.online(new boolean[][]{{true, true}, {true, false}}));
    }

    @Test
    public void theShellIsToldInOneCall() {
        assertEquals("window.WosPoll&&window.WosPoll.net&&window.WosPoll.net(false)", DeviceNet.js("offline"));
        assertEquals("window.WosPoll&&window.WosPoll.net&&window.WosPoll.net(true)", DeviceNet.js("online"));
        assertEquals("window.WosPoll&&window.WosPoll.net&&window.WosPoll.net(null)", DeviceNet.js(""));
    }
}
