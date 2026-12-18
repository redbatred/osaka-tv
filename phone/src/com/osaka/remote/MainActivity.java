package com.osaka.remote;

import android.app.Activity;
import android.content.Context;
import android.graphics.Color;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import com.tananaev.adblib.AdbBase64;
import com.tananaev.adblib.AdbConnection;
import com.tananaev.adblib.AdbCrypto;
import com.tananaev.adblib.AdbStream;

import com.jcraft.jsch.ChannelExec;
import com.jcraft.jsch.JSch;
import com.jcraft.jsch.Session;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.Socket;
import java.net.URL;
import java.util.Arrays;
import java.util.Collections;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

/**
 * The OSaka phone app. The screens are a small web page; this class adds the three
 * things a web page cannot do: look for TVs on the Wi-Fi, fetch the LG's install key,
 * and install OSaka on the LG over its developer connection.
 */
public class MainActivity extends Activity {
    private static final String HOME = "file:///android_asset/ui/index.html";
    private WebView web;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.setBackgroundColor(Color.BLACK);
        web.setOverScrollMode(WebView.OVER_SCROLL_NEVER);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        web.addJavascriptInterface(new Bridge(), "Phone");
        web.setWebViewClient(new WebViewClient());
        setContentView(web);
        web.loadUrl(HOME);
    }

    /** Back from a TV's remote returns to the list of TVs. Back from the list leaves the app. */
    @Override
    public void onBackPressed() {
        String url = web.getUrl();
        if (url != null && !url.startsWith("file:")) web.loadUrl(HOME);
        else super.onBackPressed();
    }

    private void js(final String fn, final Object... args) {
        final StringBuilder b = new StringBuilder("window.App&&App.").append(fn).append('(');
        for (int i = 0; i < args.length; i++) {
            if (i > 0) b.append(',');
            b.append(args[i] instanceof String ? JSONObject.quote((String) args[i]) : String.valueOf(args[i]));
        }
        b.append(')');
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                web.evaluateJavascript(b.toString(), null);
            }
        });
    }

    private static boolean open(String ip, int port, int ms) {
        Socket s = new Socket();
        try {
            s.connect(new InetSocketAddress(ip, port), ms);
            return true;
        } catch (Exception e) {
            return false;
        } finally {
            try {
                s.close();
            } catch (Exception ignored) {
            }
        }
    }

    private static String localPrefix() {
        try {
            for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!n.isUp() || n.isLoopback()) continue;
                for (InetAddress a : Collections.list(n.getInetAddresses())) {
                    String h = a.getHostAddress();
                    if (a.isSiteLocalAddress() && h != null && h.indexOf(':') < 0) return h.substring(0, h.lastIndexOf('.') + 1);
                }
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    private static byte[] read(InputStream in) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
        return out.toByteArray();
    }

    /** Runs one command on the TV. Optional input is streamed to it; reading stops at the first of the given words. */
    private static String exec(Session s, String cmd, InputStream input, int seconds, String... until) throws Exception {
        ChannelExec ch = (ChannelExec) s.openChannel("exec");
        ch.setCommand(cmd);
        InputStream out = ch.getInputStream();
        OutputStream in = ch.getOutputStream();
        ByteArrayOutputStream errors = new ByteArrayOutputStream();
        ch.setErrStream(errors);
        ch.connect(15000);
        if (input != null) {
            byte[] buf = new byte[16384];
            for (int n; (n = input.read(buf)) > 0; ) in.write(buf, 0, n);
            in.flush();
            in.close();     // tells the TV the file is complete
        }
        // With nothing to send, the input stays open. A command that keeps listening for answers
        // (like the installer's) quits at once, without printing anything, if its input is closed.
        StringBuilder got = new StringBuilder();
        long end = System.currentTimeMillis() + seconds * 1000L;
        byte[] buf = new byte[4096];
        outer:
        while (System.currentTimeMillis() < end) {
            while (out.available() > 0) {
                int n = out.read(buf);
                if (n < 0) break outer;
                got.append(new String(buf, 0, n, "UTF-8"));
                for (String word : until) if (got.indexOf(word) >= 0) break outer;
            }
            if (ch.isClosed() && out.available() == 0) break;
            Thread.sleep(120);
        }
        ch.disconnect();
        if (errors.size() > 0) got.append(' ').append(errors.toString("UTF-8"));
        return got.toString();
    }

    /**
     * Gets the install key from the TV's Key Server. Older LG models answer in an older, looser way
     * that the usual download method rejects, so this reads the reply directly and tries a few times.
     */
    private byte[] fetchKey(String ip) throws Exception {
        String why = "";
        boolean told = false;
        long until = System.currentTimeMillis() + 45000;
        // Keep trying for 45 seconds. On some models the Key Server only starts answering after it
        // has been switched off and on again, so the owner is asked to do that while the app waits.
        while (System.currentTimeMillis() < until) {
            Socket sock = new Socket();
            try {
                sock.connect(new InetSocketAddress(ip, 9991), 4000);
                sock.setSoTimeout(8000);
                sock.getOutputStream().write(("GET /webos_rsa HTTP/1.0\r\nHost: " + ip + ":9991\r\nConnection: close\r\n\r\n").getBytes("UTF-8"));
                sock.getOutputStream().flush();
                ByteArrayOutputStream got = new ByteArrayOutputStream();
                byte[] buf = new byte[4096];
                try {
                    for (int n; (n = sock.getInputStream().read(buf)) > 0; ) got.write(buf, 0, n);
                } catch (java.net.SocketTimeoutException slow) {
                    // keep whatever arrived
                }
                String all = got.toString("ISO-8859-1");
                int begin = all.indexOf("-----BEGIN"), end = all.lastIndexOf("-----END");
                if (begin >= 0 && end > begin) {
                    int stop = all.indexOf("-----", end + 8);
                    return all.substring(begin, stop < 0 ? all.length() : stop + 5).concat("\n").getBytes("ISO-8859-1");
                }
                why = all.isEmpty() ? "answered with nothing" : "answered without a key: " + all.substring(0, Math.min(60, all.length())).replace('\n', ' ').replace('\r', ' ');
            } catch (java.net.SocketTimeoutException e) {
                why = "did not answer in time";
            } catch (Exception e) {
                why = e.getClass().getSimpleName().replace("Exception", "") + ": " + e.getMessage();
            } finally {
                try {
                    sock.close();
                } catch (Exception ignored) {
                }
            }
            if (!told) {
                told = true;
                js("progress", "Waiting for Key Server. On the TV, turn Key Server off and on again now, and keep the Developer Mode app open");
            }
            Thread.sleep(2000);
        }
        // Say exactly what the phone saw, so the cause can be worked out from the message alone.
        String dev = open(ip, 9922, 1500) ? "open" : "closed";
        throw new Exception("The TV's Key Server did not give a key. Seen from this phone, at " + ip + ": developer port 9922 is " + dev
                + ", Key Server port 9991 " + why + ". Keep the Developer Mode app open on the TV with Key Server on, then try again.");
    }

    private void install(String ip, String pass, String pin) {
        Session s = null;
        try {
            js("progress", "Getting the key from the TV");
            // An update reuses the key kept from the first install, so Key Server and the passphrase are not needed again.
            android.content.SharedPreferences kept = getSharedPreferences("lg", MODE_PRIVATE);
            byte[] key;
            if (pass.isEmpty()) {
                String k = kept.getString("key_" + ip, "");
                pass = kept.getString("pass_" + ip, "");
                if (k.isEmpty() || pass.isEmpty()) throw new Exception("This TV needs its passphrase once more. Go back and choose Install.");
                key = android.util.Base64.decode(k, android.util.Base64.NO_WRAP);
            } else {
                key = fetchKey(ip);
            }

            js("progress", "Connecting to the TV");
            // LG's developer connection still uses older settings that are off by default.
            JSch.setConfig("server_host_key", JSch.getConfig("server_host_key") + ",ssh-rsa");
            JSch.setConfig("PubkeyAcceptedAlgorithms", JSch.getConfig("PubkeyAcceptedAlgorithms") + ",ssh-rsa");
            JSch.setConfig("kex", JSch.getConfig("kex") + ",diffie-hellman-group14-sha1,diffie-hellman-group1-sha1");
            // Older LG models only speak older ciphers and checksums.
            for (String k : new String[]{"cipher.s2c", "cipher.c2s"}) JSch.setConfig(k, JSch.getConfig(k) + ",aes128-cbc,aes256-cbc,3des-cbc");
            for (String k : new String[]{"mac.s2c", "mac.c2s"}) JSch.setConfig(k, JSch.getConfig(k) + ",hmac-sha1,hmac-md5");
            JSch jsch = new JSch();
            try {
                jsch.addIdentity("tv", key, null, pass.getBytes("UTF-8"));
                s = jsch.getSession("prisoner", ip, 9922);
                s.setConfig("StrictHostKeyChecking", "no");
                s.connect(15000);
            } catch (Exception e) {
                String why = String.valueOf(e.getMessage());
                boolean wrongPass = why.contains("Auth") || why.contains("auth") || why.contains("passphrase") || why.contains("invalid privatekey") || why.contains("decrypt");
                throw new Exception(wrongPass ? "The TV did not accept the passphrase. Check it against the Developer Mode app and try again."
                        : "Could not open the TV's developer connection (" + why + ").");
            }

            js("progress", "Sending OSaka to the TV");
            String file = "/media/developer/temp/osaka.ipk";
            exec(s, "/bin/mkdir -p /media/developer/temp && /bin/cat > " + file, getAssets().open("osaka.ipk"), 90);

            // Make sure the whole file arrived before asking the TV to install it.
            int size = getAssets().openFd("osaka.ipk").getLength() > 0 ? (int) getAssets().openFd("osaka.ipk").getLength() : -1;
            String listed = exec(s, "ls -l " + file, null, 10);
            if (size > 0 && listed.indexOf(String.valueOf(size)) < 0) {
                throw new Exception("The file did not arrive whole on the TV (" + listed.trim() + "). The TV may be out of space.");
            }

            js("progress", "Installing");
            String args = "'{\"id\":\"com.ares.defaultName\",\"ipkUrl\":\"" + file + "\",\"subscribe\":true}'";
            // The command that talks to the TV's installer lives in different places on different models,
            // and the short name is not always found. Look for it, then try each one found, the public one first.
            String seen = exec(s, "ls /usr/bin/luna-send-pub /usr/sbin/luna-send-pub /bin/luna-send-pub /usr/bin/luna-send /usr/sbin/luna-send 2>/dev/null", null, 10);
            java.util.List<String> tries = new java.util.ArrayList<String>();
            for (String line : seen.split("\\s+")) if (line.endsWith("luna-send-pub")) tries.add(line);
            tries.add("luna-send-pub");
            for (String line : seen.split("\\s+")) if (line.endsWith("luna-send")) tries.add(line);
            String luna = "luna-send-pub", out = "";
            StringBuilder all = new StringBuilder();
            search:
            for (String cmd : tries) {
                // Two ways of asking for the running commentary: keep listening, or take the next several answers.
                for (String mode : new String[]{" -i ", " -n 12 "}) {
                    luna = cmd;
                    out = exec(s, cmd + mode + "'luna://com.webos.appInstallService/dev/install' " + args, null, 180,
                            "\"installed\"", "SUCCESS", "FAILED", "returnValue\":false", "returnValue\": false", "not found", "denied");
                    all.append('[').append(cmd).append(mode.trim()).append("] ").append(out.trim()).append("  ");
                    if (out.indexOf("\"installed\"") >= 0 || out.indexOf("SUCCESS") >= 0 || out.indexOf("FAILED") >= 0) break search;
                    if (out.indexOf("not found") >= 0 || out.indexOf("denied") >= 0) break;   // this command is no use on this TV
                }
            }
            if (out.indexOf("\"installed\"") < 0 && out.indexOf("SUCCESS") < 0) out = all.toString();
            if (out.indexOf("\"installed\"") < 0 && out.indexOf("SUCCESS") < 0) {
                // Pull out the TV's own explanation if it gave one, otherwise show what it said.
                String why = "";
                for (String field : new String[]{"\"reason\":\"", "\"errorText\":\"", "\"state\":\""}) {
                    int at = out.lastIndexOf(field);
                    if (at >= 0) {
                        int end = out.indexOf('"', at + field.length());
                        if (end > at) { why = out.substring(at + field.length(), end); break; }
                    }
                }
                String tail = out.trim().replace('\n', ' ');
                if (tail.length() > 700) tail = tail.substring(tail.length() - 700);
                throw new Exception("The TV refused the install" + (why.isEmpty() ? "." : ": " + why + ".") + " Full answer: " + (tail.isEmpty() ? "nothing" : tail));
            }

            js("progress", "Opening OSaka on the TV");
            exec(s, luna + " -n 1 -f 'luna://com.webos.applicationManager/dev/launch' "
                    + "'{\"id\":\"com.osaka.home\",\"params\":{\"pin\":\"" + pin + "\"}}'", null, 15);
            exec(s, "/bin/rm -f " + file, null, 10);
            kept.edit().putString("key_" + ip, android.util.Base64.encodeToString(key, android.util.Base64.NO_WRAP)).putString("pass_" + ip, pass).apply();
            js("installed", true, "");
        } catch (Exception e) {
            js("installed", false, String.valueOf(e.getMessage()));
        } finally {
            if (s != null) s.disconnect();
        }
    }

    // ---- Any Android TV (Xiaomi, Fuego and others), over its debugging connection ----

    private static final String TV_APP = "com.osaka.launcher";
    private static final String[] STOCK_HOME = {"com.google.android.apps.tv.launcherx", "com.google.android.tungsten.setupwraith"};
    /** This phone's own debugging identity. The TV remembers it after you allow it once. */
    private AdbCrypto identity() throws Exception {
        AdbBase64 b64 = new AdbBase64() {
            @Override
            public String encodeToString(byte[] data) {
                return android.util.Base64.encodeToString(data, android.util.Base64.NO_WRAP);
            }
        };
        File priv = new File(getFilesDir(), "adbkey"), pub = new File(getFilesDir(), "adbkey.pub");
        if (priv.exists() && pub.exists()) {
            try {
                return AdbCrypto.loadAdbKeyPair(b64, priv, pub);
            } catch (Exception ignored) {
            }
        }
        AdbCrypto c = AdbCrypto.generateAdbKeyPair(b64);
        c.saveAdbKeyPair(priv, pub);
        return c;
    }

    private static String drain(AdbStream st) throws Exception {
        StringBuilder out = new StringBuilder();
        try {
            while (true) out.append(new String(st.read(), "UTF-8"));
        } catch (IOException closed) {
            return out.toString();
        }
    }

    /** Runs one command on the TV, and gives up on it after the given time instead of waiting forever. */
    private static String sh(AdbConnection c, String cmd, int seconds) throws Exception {
        final AdbStream st = c.open("shell:" + cmd);
        Thread guard = new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    Thread.sleep(seconds * 1000L);
                    st.close();
                } catch (Exception ignored) {
                }
            }
        });
        guard.setDaemon(true);
        guard.start();
        try {
            return drain(st);
        } finally {
            guard.interrupt();
        }
    }

    private static String sh(AdbConnection c, String cmd) throws Exception {
        return sh(c, cmd, 20);
    }

    /** A step that is nice to have. If it fails, the install still counts, and the owner is told which step. */
    private static void extra(AdbConnection c, StringBuilder skipped, String what, int seconds, String... cmds) {
        try {
            for (String cmd : cmds) sh(c, cmd, seconds);
        } catch (Exception e) {
            skipped.append(skipped.length() > 0 ? ", " : "").append(what);
        }
    }

    private void installAndroid(String ip, String pin) {
        AdbConnection c = null;
        try {
            js("progress", "Connecting to the TV");
            Socket sock = new Socket();
            try {
                sock.connect(new InetSocketAddress(ip, 5555), 6000);
            } catch (Exception e) {
                throw new Exception("No answer. On the TV turn on USB debugging in Settings, System, Developer options.");
            }
            c = AdbConnection.create(sock, identity());
            js("progress", "Look at the TV: choose Always allow, then OK");
            if (!c.connect(90, TimeUnit.SECONDS, false)) throw new Exception("The TV did not allow the connection. Try again and choose Allow on the TV.");

            js("progress", "Sending OSaka to the TV");
            byte[] apk = read(getAssets().open("osaka.apk"));
            AdbStream st = c.open("exec:cmd package install -r -S " + apk.length);
            int step = Math.max(1024, Math.min(c.getMaxData(), 65536));
            for (int at = 0; at < apk.length; at += step) st.write(Arrays.copyOfRange(apk, at, Math.min(apk.length, at + step)));
            String result = drain(st);
            if (result.indexOf("Success") < 0 && sh(c, "pm path " + TV_APP).indexOf("package:") < 0) {
                throw new Exception("The TV refused the install. " + result.trim());
            }

            js("progress", "Making OSaka the home screen");
            String check = "cmd package resolve-activity --brief -c android.intent.category.HOME -a android.intent.action.MAIN";
            String setHome = "cmd package set-home-activity " + TV_APP + "/.MainActivity";
            sh(c, setHome);
            String have = sh(c, "pm list packages -e");
            for (String p : STOCK_HOME) if (have.indexOf("package:" + p) >= 0) sh(c, "pm disable-user --user 0 " + p);
            // Every brand ships a different home screen. If this TV did not accept OSaka as the one the
            // Home button opens, put back anything that was switched off and let the owner choose OSaka
            // on the TV itself, in OSaka's own "Finish setting up". The install still counts.
            String finish = "";
            if (sh(c, check).indexOf(TV_APP) < 0) {
                sh(c, setHome);
                if (sh(c, check).indexOf(TV_APP) < 0) {
                    for (String p : STOCK_HOME) if (have.indexOf("package:" + p) >= 0) sh(c, "pm enable " + p);
                    finish = "One step is left on the TV: open OSaka, go to Settings, and choose Make OSaka the home screen. ";
                }
            }

            // Open OSaka first, so the TV is usable even if a later step does not finish.
            js("progress", "Opening OSaka on the TV");
            sh(c, "am start -n " + TV_APP + "/.MainActivity --es pin " + pin);

            // Nothing else on the TV is switched off from the phone. Only the stock home screen.
            js("progress", "Connecting the remote");
            StringBuilder skipped = new StringBuilder();
            String keys = TV_APP + "/" + TV_APP + ".KeyService";
            try {
                String cur = sh(c, "settings get secure enabled_accessibility_services").trim();
                if (cur.equals("null")) cur = "";
                if (cur.indexOf(keys) < 0) sh(c, "settings put secure enabled_accessibility_services " + (cur.isEmpty() ? keys : cur + ":" + keys));
                sh(c, "settings put secure accessibility_enabled 1");
            } catch (Exception e) {
                skipped.append("the phone remote");
            }
            js("progress", "Tuning for speed");
            extra(c, skipped, "shorter animations", 20, "settings put global window_animation_scale 0.5",
                    "settings put global transition_animation_scale 0.5", "settings put global animator_duration_scale 0.5");
            extra(c, skipped, "pre-compiling OSaka", 90, "cmd package compile -m speed -f " + TV_APP);
            js("installed", true, finish + (skipped.length() > 0 ? "These extras did not finish: " + skipped + "." : ""));
        } catch (Exception e) {
            js("installed", false, String.valueOf(e.getMessage()));
        } finally {
            try {
                if (c != null) c.close();
            } catch (Exception ignored) {
            }
        }
    }

    /**
     * Newer Android TVs may only offer "wireless debugging", which works differently and which this
     * app cannot use. They announce themselves on the Wi-Fi, so they can at least be recognised and
     * the owner told what to do instead.
     */
    private void findWireless() {
        try {
            final NsdManager nsd = (NsdManager) getSystemService(Context.NSD_SERVICE);
            final String mine = localPrefix();
            final NsdManager.DiscoveryListener listener = new NsdManager.DiscoveryListener() {
                public void onDiscoveryStarted(String type) { }
                public void onDiscoveryStopped(String type) { }
                public void onStartDiscoveryFailed(String type, int code) { }
                public void onStopDiscoveryFailed(String type, int code) { }
                public void onServiceLost(NsdServiceInfo info) { }
                public void onServiceFound(NsdServiceInfo info) {
                    try {
                        nsd.resolveService(info, new NsdManager.ResolveListener() {
                            public void onResolveFailed(NsdServiceInfo i, int code) { }
                            public void onServiceResolved(NsdServiceInfo i) {
                                String ip = i.getHost() == null ? null : i.getHost().getHostAddress();
                                if (ip == null || ip.indexOf(':') >= 0 || mine == null || !ip.startsWith(mine)) return;
                                if (ip.equals(ownAddress()) || open(ip, 5555, 400)) return;   // this phone itself, or a TV the normal way works on
                                js("found", "wireless", ip, false, false);
                            }
                        });
                    } catch (Exception ignored) {
                    }
                }
            };
            nsd.discoverServices("_adb-tls-connect._tcp", NsdManager.PROTOCOL_DNS_SD, listener);
            new android.os.Handler(getMainLooper()).postDelayed(new Runnable() {
                @Override
                public void run() {
                    try {
                        nsd.stopServiceDiscovery(listener);
                    } catch (Exception ignored) {
                    }
                }
            }, 8000);
        } catch (Exception ignored) {
        }
    }

    private static String ownAddress() {
        try {
            for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!n.isUp() || n.isLoopback()) continue;
                for (InetAddress a : Collections.list(n.getInetAddresses())) {
                    String h = a.getHostAddress();
                    if (a.isSiteLocalAddress() && h != null && h.indexOf(':') < 0) return h;
                }
            }
        } catch (Exception ignored) {
        }
        return "";
    }

    private class Bridge {
        /** True when this phone still holds the key from an earlier install on that LG. */
        @JavascriptInterface
        public boolean hasLgKey(String ip) {
            return !getSharedPreferences("lg", MODE_PRIVATE).getString("key_" + ip, "").isEmpty();
        }

        @JavascriptInterface
        public void installAndroid(final String ip, final String pin) {
            if (!ip.matches("\\d{1,3}(\\.\\d{1,3}){3}") || !pin.matches("[a-f0-9]{8}")) {
                js("installed", false, "That does not look like a TV address.");
                return;
            }
            new Thread(new Runnable() {
                @Override
                public void run() {
                    MainActivity.this.installAndroid(ip, pin);
                }
            }).start();
        }

        /** Looks at every address on this Wi-Fi for a TV that already has OSaka, or an LG ready to receive it. */
        @JavascriptInterface
        public void scan() {
            findWireless();
            new Thread(new Runnable() {
                @Override
                public void run() {
                    final String prefix = localPrefix();
                    if (prefix != null) {
                        ExecutorService pool = Executors.newFixedThreadPool(48);
                        for (int i = 1; i < 255; i++) {
                            final String ip = prefix + i;
                            pool.execute(new Runnable() {
                                @Override
                                public void run() {
                                    boolean has = open(ip, 8686, 400);
                                    String kind = open(ip, 9922, 400) ? "lg" : open(ip, 5555, 400) ? "android" : "";
                                    boolean ready = !kind.isEmpty();
                                    // Every Google TV answers on 6466 even with debugging off, so it can
                                    // still be shown, with the steps to switch debugging on.
                                    if (!ready && open(ip, 6466, 400)) kind = "android";
                                    if (has || !kind.isEmpty()) js("found", kind, ip, has, ready);
                                }
                            });
                        }
                        pool.shutdown();
                        try {
                            pool.awaitTermination(20, TimeUnit.SECONDS);
                        } catch (Exception ignored) {
                        }
                    }
                    js("scanDone", prefix != null);
                }
            }).start();
        }

        @JavascriptInterface
        public void install(final String ip, final String pass, final String pin) {
            if (!ip.matches("\\d{1,3}(\\.\\d{1,3}){3}") || !pin.matches("[a-f0-9]{8}")) {
                js("installed", false, "That does not look like a TV address.");
                return;
            }
            new Thread(new Runnable() {
                @Override
                public void run() {
                    MainActivity.this.install(ip, pass, pin);
                }
            }).start();
        }
    }
}
