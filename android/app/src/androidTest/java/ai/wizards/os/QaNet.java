package ai.wizards.os;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.SystemClock;
import android.util.Log;

import static org.junit.Assert.assertFalse;

/** The CI emulator's network for the scenarios that turn Wi-Fi on (wizard-ux issue 3021). */
final class QaNet {
    private QaNet() { }

    /**
     * After {@code svc wifi enable}: waits until Wi-Fi is the phone's network. The emulator's cellular network is up at
     * once and Wi-Fi takes over seconds later (on Android 16 often in the middle of a scenario); that handover is a
     * network change, and the app then rightly shows Connecting over the page. So a scenario starts once Wi-Fi carries
     * the traffic. With no Wi-Fi after 30 s it goes on with whatever network there is, as before.
     */
    static void waitForWifi(Context c, String tag) {
        ConnectivityManager cm = c.getSystemService(ConnectivityManager.class);
        long end = SystemClock.uptimeMillis() + 30_000;
        while (SystemClock.uptimeMillis() < end) {
            Network n = cm.getActiveNetwork();
            NetworkCapabilities nc = n == null ? null : cm.getNetworkCapabilities(n);
            if (nc != null && nc.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) break;
            SystemClock.sleep(500);
        }
        while (SystemClock.uptimeMillis() < end && PinInstant.network(c).isEmpty()) SystemClock.sleep(500);
        Log.i(tag, "network " + PinInstant.network(c));
        assertFalse("the emulator has a network", PinInstant.network(c).isEmpty());
    }
}
