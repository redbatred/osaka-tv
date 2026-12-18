package com.osaka.launcher;

import android.accessibilityservice.AccessibilityService;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioManager;
import android.os.Build;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.accessibility.AccessibilityNodeInfo;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;
import java.security.SecureRandom;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * The phone link: a very small web server on the TV. It serves the remote page and
 * carries out what the phone asks for. It answers the same addresses as the LG
 * version, so one remote page and one phone app work with both TVs.
 */
class Remote implements Runnable {
    static final int PORT = 8686;
    static volatile String tv = "null";      // what OSaka last said about its wallpapers and settings
    static volatile String dock = "[]";      // the apps in the owner's row

    private final KeyService svc;
    private final ExecutorService pool = Executors.newFixedThreadPool(4);

    Remote(KeyService svc) {
        this.svc = svc;
    }

    static String pin(Context c) {
        SharedPreferences p = KeyService.prefs(c);
        String pin = p.getString("pin", "");
        if (pin.isEmpty()) {
            byte[] b = new byte[4];
            new SecureRandom().nextBytes(b);
            StringBuilder s = new StringBuilder();
            for (byte x : b) s.append(String.format("%02x", x));
            pin = s.toString();
            p.edit().putString("pin", pin).apply();
        }
        return pin;
    }

    static String address(Context c) {
        try {
            for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!n.isUp() || n.isLoopback()) continue;
                for (InetAddress a : Collections.list(n.getInetAddresses())) {
                    if (a instanceof Inet4Address && a.isSiteLocalAddress()) {
                        return "http://" + a.getHostAddress() + ":" + PORT + "/#" + pin(c);
                    }
                }
            }
        } catch (Exception ignored) {
        }
        return "";
    }

    @Override
    public void run() {
        while (true) {
            try {
                ServerSocket ss = new ServerSocket(PORT);
                while (true) {
                    final Socket s = ss.accept();
                    pool.execute(new Runnable() {
                        @Override
                        public void run() {
                            try {
                                handle(s);
                            } catch (Exception ignored) {
                            } finally {
                                try {
                                    s.close();
                                } catch (Exception ignored) {
                                }
                            }
                        }
                    });
                }
            } catch (Exception e) {
                try {
                    Thread.sleep(5000);
                } catch (Exception ignored) {
                }
            }
        }
    }

    private void handle(Socket s) throws Exception {
        s.setSoTimeout(8000);
        BufferedReader in = new BufferedReader(new InputStreamReader(s.getInputStream(), "UTF-8"));
        String first = in.readLine();
        if (first == null) return;
        for (String l; (l = in.readLine()) != null && !l.isEmpty(); ) { /* headers are not needed */ }
        String[] parts = first.split(" ");
        if (parts.length < 2) return;
        String target = parts[1], path = target, query = "";
        int at = target.indexOf('?');
        if (at >= 0) {
            path = target.substring(0, at);
            query = target.substring(at + 1);
        }
        Map<String, String> q = new HashMap<String, String>();
        for (String pair : query.split("&")) {
            int eq = pair.indexOf('=');
            if (eq > 0) q.put(pair.substring(0, eq), URLDecoder.decode(pair.substring(eq + 1), "UTF-8"));
        }
        OutputStream out = s.getOutputStream();
        String pin = pin(svc);
        boolean ok = pin.equals(q.get("k"));

        if (path.equals("/")) send(out, 200, "text/html; charset=utf-8", asset("remote/remote.html"));
        else if (path.equals("/font.woff2")) send(out, 200, "font/woff2", asset("ui/fonts/bricolage.woff2"));
        else if (path.equals("/app.png")) send(out, 200, "image/png", asset("remote/app.png"));
        else if (path.equals("/manifest.json")) {
            JSONObject icon = new JSONObject().put("src", "/app.png").put("sizes", "512x512").put("type", "image/png").put("purpose", "any maskable");
            JSONObject m = new JSONObject().put("name", "OSaka").put("short_name", "OSaka").put("display", "standalone")
                    .put("orientation", "portrait").put("background_color", "#000000").put("theme_color", "#000000")
                    .put("start_url", "/#" + (ok ? pin : "")).put("icons", new JSONArray().put(icon));
            send(out, 200, "application/manifest+json", m.toString().getBytes("UTF-8"));
        } else if (path.equals("/pair")) {
            // A phone on the home Wi-Fi asks to be the remote. No code to type: the TV says so on screen instead.
            MainActivity a = MainActivity.live;
            if (a != null) a.js("window.OSaka&&OSaka.note('A phone connected as your remote.')");
            send(out, 200, "application/json", new JSONObject().put("ok", true).put("pin", pin).toString().getBytes("UTF-8"));
        } else if (!ok) send(out, 403, "application/json", "{}".getBytes());
        else if (path.equals("/icon")) {
            MainActivity a = MainActivity.live;
            File f = null;
            try {
                f = a == null ? null : a.icon(new JSONArray(dock).getJSONObject(Integer.parseInt(q.get("i"))).getString("id"));
            } catch (Exception ignored) {
            }
            if (f == null) send(out, 404, "text/plain", new byte[0]);
            else send(out, 200, "image/png", read(new FileInputStream(f)));
        } else {
            JSONObject res = new JSONObject().put("ok", true);
            if (path.equals("/do")) res.put("ok", act(String.valueOf(q.get("a")), q.get("v") == null ? "" : q.get("v")));
            else if (path.equals("/tv")) res.put("tv", "null".equals(tv) ? JSONObject.NULL : new JSONObject(tv));
            else if (path.equals("/set")) res.put("ok", set(String.valueOf(q.get("key")), String.valueOf(q.get("value"))));
            else if (path.equals("/state")) {
                JSONArray list = new JSONArray(dock), shown = new JSONArray();
                for (int i = 0; i < list.length(); i++) {
                    JSONObject d = list.getJSONObject(i);
                    shown.put(new JSONObject().put("id", d.getString("id")).put("name", d.getString("name"))
                            .put("icon", "/icon?i=" + i + "&k=" + pin));
                }
                res.put("ready", true).put("dock", shown);
            }
            send(out, 200, "application/json", res.toString().getBytes("UTF-8"));
        }
    }

    private static void send(OutputStream out, int code, String type, byte[] body) throws Exception {
        String head = "HTTP/1.1 " + code + " OK\r\nContent-Type: " + type + "\r\nContent-Length: " + body.length
                + "\r\nAccess-Control-Allow-Origin: *\r\nCache-Control: no-cache\r\nConnection: close\r\n\r\n";
        out.write(head.getBytes("UTF-8"));
        out.write(body);
        out.flush();
    }

    private static byte[] read(InputStream in) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
        in.close();
        return out.toByteArray();
    }

    private byte[] asset(String name) throws Exception {
        return read(svc.getAssets().open(name));
    }

    // ---- carrying out what the phone asks ----

    private boolean set(String key, String value) {
        MainActivity a = MainActivity.live;
        if (a == null || !key.matches("[a-zA-Z]{2,12}")) return false;
        try {
            new JSONArray("[" + value + "]");        // must be one plain value
        } catch (Exception e) {
            return false;
        }
        a.js("window.OSaka&&OSaka.set(" + JSONObject.quote(key) + "," + value + ")");
        return true;
    }

    private boolean open(Intent i) {
        try {
            svc.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private boolean act(String a, String v) throws Exception {
        if (a.equals("key")) return key(v);
        if (a.equals("home")) return open(new Intent(svc, MainActivity.class).putExtra("go", "home"));
        if (a.equals("go") && v.equals("settings")) {
            svc.settingsKey();
            return true;
        }
        if (a.equals("go") && v.matches("apps|inputs")) return open(new Intent(svc, MainActivity.class).putExtra("go", v));
        if (a.equals("app")) {
            JSONArray list = new JSONArray(dock);
            for (int i = 0; i < list.length(); i++) {
                if (!list.getJSONObject(i).getString("id").equals(v)) continue;
                Intent in = svc.getPackageManager().getLeanbackLaunchIntentForPackage(v);
                if (in == null) in = svc.getPackageManager().getLaunchIntentForPackage(v);
                return in != null && open(in);
            }
            return false;
        }
        if (a.equals("off")) return svc.performGlobalAction(AccessibilityService.GLOBAL_ACTION_LOCK_SCREEN);
        if (a.equals("enter")) return key("ENTER");
        if (a.equals("text") || a.equals("erase")) {
            AccessibilityNodeInfo n = svc.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
            if (n == null || !n.isEditable()) return false;
            CharSequence had = n.isShowingHintText() || n.getText() == null ? "" : n.getText();
            String next = a.equals("text") ? had + (v.length() > 300 ? v.substring(0, 300) : v)
                    : had.length() > 0 ? had.subSequence(0, had.length() - 1).toString() : "";
            Bundle args = new Bundle();
            args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, next);
            return n.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args);
        }
        return false;
    }

    private boolean media(int code) {
        AudioManager am = (AudioManager) svc.getSystemService(Context.AUDIO_SERVICE);
        am.dispatchMediaKeyEvent(new KeyEvent(KeyEvent.ACTION_DOWN, code));
        am.dispatchMediaKeyEvent(new KeyEvent(KeyEvent.ACTION_UP, code));
        return true;
    }

    private boolean volume(int direction) {
        AudioManager am = (AudioManager) svc.getSystemService(Context.AUDIO_SERVICE);
        am.adjustStreamVolume(AudioManager.STREAM_MUSIC, direction, AudioManager.FLAG_SHOW_UI);
        return true;
    }

    private boolean key(String name) {
        if (name.equals("BACK")) return svc.performGlobalAction(AccessibilityService.GLOBAL_ACTION_BACK);
        if (name.equals("VOLUMEUP")) return volume(AudioManager.ADJUST_RAISE);
        if (name.equals("VOLUMEDOWN")) return volume(AudioManager.ADJUST_LOWER);
        if (name.equals("MUTE")) return volume(AudioManager.ADJUST_TOGGLE_MUTE);
        if (name.equals("PLAY")) return media(KeyEvent.KEYCODE_MEDIA_PLAY);
        if (name.equals("PAUSE")) return media(KeyEvent.KEYCODE_MEDIA_PAUSE);
        // Arrows and OK. Android 13 and later can press them in any app.
        // On older TVs they work inside OSaka only.
        int global = name.equals("UP") ? 16 : name.equals("DOWN") ? 17 : name.equals("LEFT") ? 18
                : name.equals("RIGHT") ? 19 : name.equals("ENTER") ? 20 : 0;
        if (global == 0) return false;
        if (Build.VERSION.SDK_INT >= 33) return svc.performGlobalAction(global);
        MainActivity a = MainActivity.live;
        if (a == null || !a.visible) return false;
        int code = name.equals("UP") ? 38 : name.equals("DOWN") ? 40 : name.equals("LEFT") ? 37 : name.equals("RIGHT") ? 39 : 13;
        a.js("['keydown','keyup'].forEach(function(t){document.dispatchEvent(new KeyboardEvent(t,{keyCode:" + code + "}))})");
        return true;
    }
}
