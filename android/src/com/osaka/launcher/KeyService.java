package com.osaka.launcher;

import android.accessibilityservice.AccessibilityService;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.view.KeyEvent;
import android.view.accessibility.AccessibilityEvent;

import org.json.JSONObject;

import java.util.Iterator;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Sees remote button presses before the TV acts on them, whatever app is in front,
 * and sends the ones the owner has set up to OSaka instead. It does one lookup per
 * key press and nothing else, so it adds no noticeable delay.
 */
public class KeyService extends AccessibilityService {
    interface Learner {
        void onKey(String id, String name);
    }

    static volatile KeyService live;
    static volatile Learner learner;
    static volatile String locked = "[]";
    /** When the sleep timer turns the TV off, in clock time. 0 means no timer. */
    static volatile long sleepAt;
    private static final android.os.Handler MAIN = new android.os.Handler(android.os.Looper.getMainLooper());
    private static final Runnable NAP = new Runnable() {
        @Override
        public void run() {
            sleepAt = 0;
            KeyService s = live;
            // Same as pressing the power button: the TV goes to standby, whatever app is in front.
            if (s != null && android.os.Build.VERSION.SDK_INT >= 28) s.performGlobalAction(GLOBAL_ACTION_LOCK_SCREEN);
        }
    };

    static void sleep(int minutes) {
        MAIN.removeCallbacks(NAP);
        sleepAt = 0;
        if (minutes <= 0) return;
        long ms = Math.min(minutes, 240) * 60000L;
        sleepAt = System.currentTimeMillis() + ms;
        MAIN.postDelayed(NAP, ms);
    }

    private final Map<String, String> map = new ConcurrentHashMap<String, String>();
    private volatile String swallowUp = "";
    private Panel panel;
    private SharedPreferences prefs;
    private final SharedPreferences.OnSharedPreferenceChangeListener watch =
            new SharedPreferences.OnSharedPreferenceChangeListener() {
                @Override
                public void onSharedPreferenceChanged(SharedPreferences p, String key) {
                    reload();
                }
            };

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("keys", MODE_PRIVATE);
    }

    @Override
    protected void onServiceConnected() {
        prefs = prefs(this);
        if (!prefs.contains("map")) {
            // Out of the box: the remote's Settings button opens OSaka's settings.
            prefs.edit().putString("map", "{\"k176\":\"osaka:settings\",\"k178\":\"osaka:inputs\"}")
                    .putString("names", "{\"k176\":\"Settings\",\"k178\":\"Input\"}").putBoolean("inputKey", true).apply();
        }
        if (!prefs.getBoolean("inputKey", false)) {
            // Added later: the remote's Input button opens OSaka's list of inputs, unless it was already given a job.
            try {
                org.json.JSONObject m = new org.json.JSONObject(prefs.getString("map", "{}"));
                org.json.JSONObject n = new org.json.JSONObject(prefs.getString("names", "{}"));
                if (!m.has("k178")) { m.put("k178", "osaka:inputs"); n.put("k178", "Input"); }
                prefs.edit().putString("map", m.toString()).putString("names", n.toString()).putBoolean("inputKey", true).apply();
            } catch (Exception ignored) {
            }
        }
        reload();
        prefs.registerOnSharedPreferenceChangeListener(watch);
        panel = new Panel(this);
        live = this;
        // This service is always running, so it also hosts the phone link.
        Thread t = new Thread(new Remote(this), "osaka-remote");
        t.setDaemon(true);
        t.start();
    }

    @Override
    public boolean onUnbind(Intent intent) {
        live = null;
        return super.onUnbind(intent);
    }

    private void reload() {
        map.clear();
        try {
            JSONObject o = new JSONObject(prefs.getString("map", "{}"));
            for (Iterator<String> it = o.keys(); it.hasNext(); ) {
                String k = it.next();
                map.put(k, o.getString(k));
            }
        } catch (Exception ignored) {
        }
    }

    /** Buttons OSaka never takes over: without them the TV could not be operated. */
    private static boolean reserved(int c) {
        return c == KeyEvent.KEYCODE_DPAD_UP || c == KeyEvent.KEYCODE_DPAD_DOWN || c == KeyEvent.KEYCODE_DPAD_LEFT
                || c == KeyEvent.KEYCODE_DPAD_RIGHT || c == KeyEvent.KEYCODE_DPAD_CENTER || c == KeyEvent.KEYCODE_ENTER
                || c == KeyEvent.KEYCODE_BACK || c == KeyEvent.KEYCODE_HOME || c == KeyEvent.KEYCODE_POWER
                || c == KeyEvent.KEYCODE_VOLUME_UP || c == KeyEvent.KEYCODE_VOLUME_DOWN || c == KeyEvent.KEYCODE_VOLUME_MUTE;
    }

    private static String name(KeyEvent e) {
        if (e.getKeyCode() == 0) return "Button " + e.getScanCode();
        String s = KeyEvent.keyCodeToString(e.getKeyCode()).replace("KEYCODE_", "").replace('_', ' ').toLowerCase();
        return s.substring(0, 1).toUpperCase() + s.substring(1);
    }

    @Override
    protected boolean onKeyEvent(KeyEvent e) {
        int code = e.getKeyCode();
        if (reserved(code)) return false;
        String id = code != 0 ? "k" + code : "s" + e.getScanCode();
        boolean down = e.getAction() == KeyEvent.ACTION_DOWN;

        Learner l = learner;
        if (l != null) {
            if (down && e.getRepeatCount() == 0) {
                learner = null;
                swallowUp = id;
                l.onKey(id, name(e));
            }
            return true;
        }
        if (!down && id.equals(swallowUp)) {
            swallowUp = "";
            return true;
        }
        String action = map.get(id);
        if (action == null) return false;
        if (down && e.getRepeatCount() == 0) run(action);
        return true;
    }

    /**
     * The Settings button. On OSaka's home it opens OSaka's settings. Anywhere else it opens
     * the quick panel over what is playing, and pressing it again closes the panel.
     */
    void settingsKey() {
        MainActivity a = MainActivity.live;
        if ((panel == null || !panel.showing()) && a != null && a.visible) {
            startActivity(new Intent(this, MainActivity.class).putExtra("go", "settings").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } else if (panel != null) panel.toggle();
    }

    private void run(String action) {
        try {
            Intent i;
            if (action.startsWith("app:")) {
                String pkg = action.substring(4);
                if (locked.contains("\"" + pkg + "\"")) {
                    if (panel != null) panel.close();
                    startActivity(new Intent(this, MainActivity.class).putExtra("go", "open:" + pkg).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                    return;
                }
                i = getPackageManager().getLeanbackLaunchIntentForPackage(pkg);
                if (i == null) i = getPackageManager().getLaunchIntentForPackage(pkg);
                if (i == null) return;
            } else {
                String target = action.substring(action.indexOf(':') + 1);
                if (target.equals("settings")) {
                    settingsKey();
                    return;
                }
                if (panel != null) panel.close();
                i = new Intent(this, MainActivity.class).putExtra("go", target);
            }
            startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (Exception ignored) {
        }
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
    }

    @Override
    public void onInterrupt() {
    }
}
