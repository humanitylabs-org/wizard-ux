package ai.wizards.os;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;

/** Does the phone have a network at all (wizard-ux issue 3140)? Airplane mode with Tailscale on leaves the VPN up, so
 *  the WebView's navigator.onLine stays true and the shell kept retrying "Can't reach your server". A VPN alone is no
 *  network: online means at least one network other than a VPN that carries the internet (Wi-Fi, mobile data,
 *  Ethernet). The shell reads it through WizardOSNative.deviceOnline() and is told of changes (WosPoll.net). */
final class DeviceNet {
    private DeviceNet() {}

    /** Each entry: {carries the internet, is a VPN}. */
    static boolean online(boolean[][] networks) {
        if (networks == null) return false;
        for (boolean[] n : networks) if (n != null && n.length >= 2 && n[0] && !n[1]) return true;
        return false;
    }

    /** "online", "offline", or "" when the phone can't say (the shell then falls back to navigator.onLine). */
    @SuppressWarnings("deprecation") // getAllNetworks: the one call that lists every network, on every API level we run
    static String state(Context c) {
        try {
            ConnectivityManager cm = c.getSystemService(ConnectivityManager.class);
            if (cm == null) return "";
            Network[] all = cm.getAllNetworks();
            boolean[][] nets = new boolean[all.length][];
            for (int i = 0; i < all.length; i++) {
                NetworkCapabilities nc = cm.getNetworkCapabilities(all[i]);
                nets[i] = new boolean[]{nc != null && nc.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET),
                        nc != null && nc.hasTransport(NetworkCapabilities.TRANSPORT_VPN)};
            }
            return online(nets) ? "online" : "offline";
        } catch (RuntimeException e) { return ""; }
    }

    /** The script that tells an open shell (core/poll-clock.js); a page without WosPoll ignores it. */
    static String js(String state) {
        String v = "online".equals(state) ? "true" : "offline".equals(state) ? "false" : "null";
        return "window.WosPoll&&window.WosPoll.net&&window.WosPoll.net(" + v + ")";
    }
}
