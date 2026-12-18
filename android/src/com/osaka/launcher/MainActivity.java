package com.osaka.launcher;

import android.app.Activity;
import android.app.WallpaperManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.Drawable;
import android.media.tv.TvContract;
import android.media.tv.TvInputInfo;
import android.media.tv.TvInputManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Process;
import android.provider.Settings;
import android.media.MediaPlayer;
import android.view.KeyEvent;
import android.view.SurfaceHolder;
import android.view.SurfaceView;
import android.widget.FrameLayout;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/** The whole launcher: one WebView showing the shared UI, plus a small bridge to the TV. */
public class MainActivity extends Activity {
    private static final String HOST = "osaka.local";
    private static final String STORE = "com.android.vending";
    private static final long IDLE_AFTER_MS = 10000;

    private WebView web;
    private File iconDir;
    private final Handler handler = new Handler();
    private final Map<String, ResolveInfo> known = new ConcurrentHashMap<String, ResolveInfo>();
    private volatile boolean warming;
    private volatile String pendingGo = "";
    static volatile MainActivity live;

    // Filmed wallpapers are played by the TV's own video hardware on a layer behind the home
    // screen, the same way a film app plays. That is what makes 4K possible without stutter:
    // the home screen above it is see-through, and the picture never passes through the browser.
    private FrameLayout root;
    private SurfaceView filmView;
    private MediaPlayer player;
    private volatile String filmNow;
    private boolean surfaceReady;

    private void openPlayer() {
        closePlayer();
        final String id = filmNow;
        File f = id == null ? null : filmFile(id);
        if (f == null || f.length() == 0 || !surfaceReady) return;
        try {
            player = new MediaPlayer();
            player.setDataSource(f.getPath());
            player.setSurface(filmView.getHolder().getSurface());
            player.setLooping(true);
            player.setVolume(0f, 0f);
            player.setOnPreparedListener(new MediaPlayer.OnPreparedListener() {
                @Override
                public void onPrepared(MediaPlayer mp) {
                    mp.start();
                }
            });
            player.setOnInfoListener(new MediaPlayer.OnInfoListener() {
                @Override
                public boolean onInfo(MediaPlayer mp, int what, int extra) {
                    if (what == MediaPlayer.MEDIA_INFO_VIDEO_RENDERING_START) js("window.OSaka&&OSaka.filmShown(" + JSONObject.quote(id) + ")");
                    return false;
                }
            });
            player.setOnErrorListener(new MediaPlayer.OnErrorListener() {
                @Override
                public boolean onError(MediaPlayer mp, int what, int extra) {
                    closePlayer();
                    js("window.OSaka&&OSaka.filmBroke(" + JSONObject.quote(id) + ")");
                    return true;
                }
            });
            player.prepareAsync();
        } catch (Exception e) {
            closePlayer();
            js("window.OSaka&&OSaka.filmBroke(" + JSONObject.quote(id) + ")");
        }
    }

    private void closePlayer() {
        if (player == null) return;
        try {
            player.release();
        } catch (Exception ignored) {
        }
        player = null;
    }

    private void showFilm(final String id) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                filmNow = id;
                if (id == null) {
                    closePlayer();
                    filmView.setVisibility(android.view.View.GONE);
                    web.setBackgroundColor(Color.BLACK);
                } else {
                    web.setBackgroundColor(Color.TRANSPARENT);
                    filmView.setVisibility(android.view.View.VISIBLE);
                    openPlayer();
                }
            }
        });
    }
    private volatile boolean pageReady;
    private int loadTries;
    private boolean backHeld;

    /** If the home screen has not come up a few seconds after loading, load it again. */
    private final Runnable checkStarted = new Runnable() {
        @Override
        public void run() {
            if (pageReady || web == null) return;
            if (++loadTries <= 3) {
                web.loadUrl("https://" + HOST + "/index.html");
                handler.postDelayed(this, 7000);
            }
        }
    };

    /**
     * Whatever state OSaka is in, holding Back for two seconds opens the TV's own settings.
     * This is handled here, outside the page, so it works even if the page does not.
     */
    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        if (e.getKeyCode() == KeyEvent.KEYCODE_BACK) {
            if (e.getAction() == KeyEvent.ACTION_UP) {
                boolean was = backHeld;
                backHeld = false;
                if (was) return true;
            } else if (!backHeld && e.getRepeatCount() > 0 && e.getEventTime() - e.getDownTime() > 2000) {
                backHeld = true;
                open(new Intent(Settings.ACTION_SETTINGS));
                return true;
            } else if (backHeld) return true;
        }
        return super.dispatchKeyEvent(e);
    }
    volatile boolean visible;

    /** Once OSaka has been out of sight for a while, stop every timer in the page: zero background work. */
    private final Runnable goIdle = new Runnable() {
        @Override
        public void run() {
            if (web != null) web.pauseTimers();
        }
    };

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        iconDir = new File(getCacheDir(), "icons");
        iconDir.mkdirs();
        root = new FrameLayout(this);
        filmView = new SurfaceView(this);
        filmView.setVisibility(android.view.View.GONE);
        filmView.getHolder().addCallback(new SurfaceHolder.Callback() {
            @Override
            public void surfaceCreated(SurfaceHolder h) {
                surfaceReady = true;
                if (filmNow != null) openPlayer();
            }

            @Override
            public void surfaceChanged(SurfaceHolder h, int format, int w, int height) {
            }

            @Override
            public void surfaceDestroyed(SurfaceHolder h) {
                surfaceReady = false;
                closePlayer();
            }
        });
        root.addView(filmView, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);
        pendingGo = go(getIntent());
        pin(getIntent());
        live = this;
        buildWeb();
    }

    private void buildWeb() {
        web = new WebView(this);
        web.setBackgroundColor(Color.BLACK);
        web.setOverScrollMode(WebView.OVER_SCROLL_NEVER);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        Sfx.init(getApplicationContext());
        // With the TV's USB debugging switched on, the page can be inspected from a computer. Off otherwise.
        try {
            WebView.setWebContentsDebuggingEnabled(Settings.Global.getInt(getContentResolver(), Settings.Global.ADB_ENABLED, 0) == 1);
        } catch (Exception ignored) {
        }
        s.setMediaPlaybackRequiresUserGesture(false);   // filmed wallpapers start by themselves, always silent
        // Tell the page when the TV has no connection, so it can say so and catch up when it returns.
        try {
            final android.net.ConnectivityManager cm = (android.net.ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
            web.setNetworkAvailable(cm.getActiveNetwork() != null);
            cm.registerDefaultNetworkCallback(new android.net.ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(android.net.Network n) { net(true); }

                @Override
                public void onLost(android.net.Network n) { net(cm.getActiveNetwork() != null); }

                private void net(final boolean up) {
                    runOnUiThread(new Runnable() {
                        @Override
                        public void run() { if (web != null) web.setNetworkAvailable(up); }
                    });
                }
            });
        } catch (Exception e) { /* the page then simply assumes it is online */ }
        web.addJavascriptInterface(new Bridge(), "OSakaHost");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest req) {
                if (!HOST.equals(req.getUrl().getHost())) return null;
                String path = req.getUrl().getPath();
                if (path != null && path.startsWith("/film/")) return film(path.substring(6), req.getRequestHeaders().get("Range"));
                return serve(path);
            }

            /** If Android reclaims the page's memory, rebuild it quietly instead of crashing the home screen. */
            @Override
            public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail detail) {
                if (v == web) {
                    web.destroy();
                    buildWeb();
                }
                return true;
            }
        });
        // Android draws a grey "video" icon until a film's first frame arrives. Replace it with nothing.
        web.setWebChromeClient(new android.webkit.WebChromeClient() {
            @Override
            public Bitmap getDefaultVideoPoster() {
                return Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888);
            }
        });
        if (root.getChildCount() > 1) root.removeViewAt(1);
        root.addView(web, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        pageReady = false;
        web.loadUrl("https://" + HOST + "/index.html");
        web.requestFocus();
        handler.removeCallbacks(checkStarted);
        handler.postDelayed(checkStarted, 7000);
    }

    @Override
    protected void onResume() {
        super.onResume();
        visible = true;
        handler.removeCallbacks(goIdle);
        web.resumeTimers();
        web.onResume();
        web.requestFocus();
        if (filmNow != null && surfaceReady && player == null) openPlayer();
        js("window.OSaka&&OSaka.resume()");
    }

    @Override
    protected void onPause() {
        visible = false;
        closePlayer();      // hand the video hardware back to whichever app is opening
        js("window.OSaka&&OSaka.pause()");
        web.onPause();
        handler.postDelayed(goIdle, IDLE_AFTER_MS);
        super.onPause();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        pin(intent);
        String go = go(intent);
        js(go.isEmpty() ? "window.OSaka&&OSaka.back()" : "window.OSaka&&OSaka.go('" + go + "')");
    }

    @Override
    public void onBackPressed() {
        js("window.OSaka&&OSaka.back()");
    }

    /** A remote button sent us here with somewhere to go: settings, apps, inputs or home. */
    private static String go(Intent i) {
        String g = i == null ? null : i.getStringExtra("go");
        return g != null && g.matches("[a-z]+") ? g : "";
    }

    /** The phone app hands over the code it will use for this TV when it installs OSaka. */
    private void pin(Intent i) {
        String p = i == null ? null : i.getStringExtra("pin");
        if (p != null && p.matches("[a-f0-9]{8}")) KeyService.prefs(this).edit().putString("pin", p).apply();
    }

    void js(final String code) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (web != null) web.evaluateJavascript(code, null);
            }
        });
    }

    // ---- serving the UI and app icons ----

    // ---- filmed wallpapers: fetched once, kept on the TV, played from there ----

    private File filmFile(String id) {
        if (id == null || !id.matches("[a-z0-9-]{3,40}(\\.mp4)?")) return null;
        File dir = new File(getFilesDir(), "films");
        dir.mkdirs();
        return new File(dir, id.endsWith(".mp4") ? id : id + ".mp4");
    }

    /** Serves a kept film, including the "give me bytes a to b" requests a video player makes when it loops or seeks. */
    private WebResourceResponse film(String name, String range) {
        try {
            File f = filmFile(name);
            if (f == null || f.length() == 0) return missing();
            long size = f.length(), from = 0, to = size - 1;
            if (range != null && range.startsWith("bytes=")) {
                String[] p = range.substring(6).split("-", 2);
                if (!p[0].isEmpty()) from = Long.parseLong(p[0].trim());
                if (p.length > 1 && !p[1].trim().isEmpty()) to = Math.min(size - 1, Long.parseLong(p[1].trim()));
            }
            if (from > to || from >= size) return missing();
            final long count = to - from + 1;
            final FileInputStream in = new FileInputStream(f);
            long skipped = 0;
            while (skipped < from) skipped += in.skip(from - skipped);
            InputStream part = new InputStream() {
                long left = count;

                @Override
                public int read() throws java.io.IOException {
                    if (left <= 0) return -1;
                    left--;
                    return in.read();
                }

                @Override
                public int read(byte[] b, int off, int len) throws java.io.IOException {
                    if (left <= 0) return -1;
                    int n = in.read(b, off, (int) Math.min(len, left));
                    if (n > 0) left -= n;
                    return n;
                }

                @Override
                public void close() throws java.io.IOException {
                    in.close();
                }
            };
            Map<String, String> head = new HashMap<String, String>();
            head.put("Accept-Ranges", "bytes");
            head.put("Content-Length", String.valueOf(count));
            if (range != null) head.put("Content-Range", "bytes " + from + "-" + to + "/" + size);
            return new WebResourceResponse("video/mp4", null, range != null ? 206 : 200, range != null ? "Partial Content" : "OK", head, part);
        } catch (Exception e) {
            return missing();
        }
    }

    private final Map<String, Boolean> fetching = new ConcurrentHashMap<String, Boolean>();

    private void fetchFilm(final String id, final String url) {
        final File f = filmFile(id);
        if (f == null || fetching.containsKey(id)) return;
        // Only the two free-licence libraries OSaka's wallpapers come from.
        if (!url.startsWith("https://assets.mixkit.co/") && !url.startsWith("https://videos.pexels.com/")) return;
        fetching.put(id, true);
        new Thread(new Runnable() {
            @Override
            public void run() {
                Process.setThreadPriority(Process.THREAD_PRIORITY_BACKGROUND);
                File tmp = new File(f.getPath() + ".part");
                boolean ok = false;
                try {
                    java.net.HttpURLConnection c = (java.net.HttpURLConnection) new java.net.URL(url).openConnection();
                    c.setRequestProperty("User-Agent", "Mozilla/5.0");
                    c.setConnectTimeout(15000);
                    c.setReadTimeout(30000);
                    InputStream in = c.getInputStream();
                    FileOutputStream out = new FileOutputStream(tmp);
                    byte[] buf = new byte[65536];
                    for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
                    out.close();
                    in.close();
                    ok = tmp.length() > 100000 && tmp.renameTo(f);
                    // Keep the newest few; drop the oldest once they pass 600 MB together.
                    File[] all = f.getParentFile().listFiles();
                    if (all != null) {
                        java.util.Arrays.sort(all, new java.util.Comparator<File>() {
                            @Override
                            public int compare(File a, File b) {
                                return Long.compare(b.lastModified(), a.lastModified());
                            }
                        });
                        long total = 0;
                        for (File x : all) {
                            total += x.length();
                            if (total > 900L * 1024 * 1024 && !x.equals(f)) x.delete();
                        }
                    }
                } catch (Exception e) {
                    tmp.delete();
                }
                fetching.remove(id);
                js("window.OSaka&&OSaka.film(" + JSONObject.quote(id) + "," + ok + ")");
            }
        }).start();
    }

    private WebResourceResponse serve(String path) {
        try {
            if (path.startsWith("/icon/")) {
                File f = icon(path.substring(6));
                if (f == null) return missing();
                return new WebResourceResponse("image/png", null, new FileInputStream(f));
            }
            InputStream in = getAssets().open("ui" + path);
            return new WebResourceResponse(mime(path), isText(path) ? "utf-8" : null, in);
        } catch (Exception e) {
            return missing();
        }
    }

    private WebResourceResponse missing() {
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found",
                new HashMap<String, String>(), new ByteArrayInputStream(new byte[0]));
    }

    private static boolean isText(String p) {
        return p.endsWith(".html") || p.endsWith(".css") || p.endsWith(".js") || p.endsWith(".json");
    }

    private static String mime(String p) {
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".js")) return "application/javascript";
        if (p.endsWith(".json")) return "application/json";
        if (p.endsWith(".woff2")) return "font/woff2";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".webp")) return "image/webp";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".mp4") || p.endsWith(".m4v")) return "video/mp4";
        if (p.endsWith(".webm")) return "video/webm";
        return "application/octet-stream";
    }

    /**
     * App artwork is drawn once and kept on disk, named after the app and when it was last updated.
     * After that every start, and every return home, reads a small file instead of drawing again.
     */
    File icon(String pkg) {
        PackageManager pm = getPackageManager();
        long stamp = 0;
        try {
            stamp = pm.getPackageInfo(pkg, 0).lastUpdateTime;
        } catch (Exception ignored) {
        }
        File f = new File(iconDir, pkg + "_" + stamp + ".png");
        if (f.length() > 0) return f;
        synchronized (this) {
            if (f.length() > 0) return f;
            // On a cold start the page asks for artwork before it has asked for the app list.
            ResolveInfo r = known.get(pkg);
            for (String cat : new String[]{Intent.CATEGORY_LEANBACK_LAUNCHER, Intent.CATEGORY_LAUNCHER}) {
                if (r != null) break;
                List<ResolveInfo> found = pm.queryIntentActivities(
                        new Intent(Intent.ACTION_MAIN).addCategory(cat).setPackage(pkg), 0);
                if (!found.isEmpty()) r = found.get(0);
            }
            if (r == null) return null;
            Drawable d = r.activityInfo.loadBanner(pm);
            int w = 320, h = 180;
            if (d == null) {
                d = r.loadIcon(pm);
                w = 192;
                h = 192;
            }
            if (d == null) return null;
            Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
            d.setBounds(0, 0, w, h);
            d.draw(new Canvas(bmp));
            File tmp = new File(iconDir, pkg + ".tmp");
            try {
                FileOutputStream out = new FileOutputStream(tmp);
                bmp.compress(Bitmap.CompressFormat.PNG, 100, out);
                out.close();
                tmp.renameTo(f);
            } catch (Exception e) {
                return null;
            } finally {
                bmp.recycle();
            }
            return f;
        }
    }

    /** Draw any missing artwork quietly in the background so All apps opens with everything ready. */
    private void warmIcons() {
        if (warming) return;
        warming = true;
        final List<String> pkgs = new ArrayList<String>(known.keySet());
        Thread t = new Thread(new Runnable() {
            @Override
            public void run() {
                Process.setThreadPriority(Process.THREAD_PRIORITY_BACKGROUND);
                for (String pkg : pkgs) {
                    try {
                        icon(pkg);
                    } catch (Exception ignored) {
                    }
                }
                warming = false;
            }
        });
        t.start();
    }

    /** The part of the TV's own settings that matches a name used by OSaka. */
    static Intent settingsIntent(String panel) {
        String action = Settings.ACTION_SETTINGS;
        if ("network".equals(panel)) action = Settings.ACTION_WIFI_SETTINGS;
        else if ("picture".equals(panel)) action = Settings.ACTION_DISPLAY_SETTINGS;
        else if ("sound".equals(panel)) action = Settings.ACTION_SOUND_SETTINGS;
        else if ("bluetooth".equals(panel)) action = Settings.ACTION_BLUETOOTH_SETTINGS;
        else if ("apps".equals(panel)) action = Settings.ACTION_APPLICATION_SETTINGS;
        else if ("storage".equals(panel)) action = Settings.ACTION_INTERNAL_STORAGE_SETTINGS;
        else if ("date".equals(panel)) action = Settings.ACTION_DATE_SETTINGS;
        else if ("accessibility".equals(panel)) action = Settings.ACTION_ACCESSIBILITY_SETTINGS;
        else if ("about".equals(panel)) action = Settings.ACTION_DEVICE_INFO_SETTINGS;
        else if ("developer".equals(panel)) action = Settings.ACTION_APPLICATION_DEVELOPMENT_SETTINGS;
        return new Intent(action);
    }

    static String inputsJson(android.content.Context c) {
        JSONArray out = new JSONArray();
        try {
            TvInputManager tim = (TvInputManager) c.getSystemService(TV_INPUT_SERVICE);
            for (TvInputInfo info : tim.getTvInputList()) {
                if (!info.isPassthroughInput()) continue;
                out.put(new JSONObject().put("id", info.getId()).put("name", String.valueOf(info.loadLabel(c))));
            }
        } catch (Exception ignored) {
        }
        return out.toString();
    }

    static Intent inputIntent(String id) {
        return new Intent(Intent.ACTION_VIEW, TvContract.buildChannelUriForPassthroughInput(id));
    }

    private boolean open(Intent i) {
        try {
            startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    // ---- what the UI can ask the TV to do ----

    private class Bridge {
        @JavascriptInterface
        public String getApps() {
            PackageManager pm = getPackageManager();
            JSONArray out = new JSONArray();
            String[] cats = {Intent.CATEGORY_LEANBACK_LAUNCHER, Intent.CATEGORY_LAUNCHER};
            Map<String, Boolean> seen = new HashMap<String, Boolean>();
            for (String cat : cats) {
                List<ResolveInfo> found = pm.queryIntentActivities(new Intent(Intent.ACTION_MAIN).addCategory(cat), 0);
                for (ResolveInfo r : found) {
                    String pkg = r.activityInfo.packageName;
                    if (seen.containsKey(pkg) || pkg.equals(getPackageName())) continue;
                    seen.put(pkg, true);
                    known.put(pkg, r);
                    try {
                        JSONObject o = new JSONObject();
                        o.put("id", pkg);
                        o.put("name", String.valueOf(r.loadLabel(pm)));
                        o.put("banner", r.activityInfo.banner != 0 || r.activityInfo.applicationInfo.banner != 0);
                        out.put(o);
                    } catch (Exception ignored) {
                    }
                }
            }
            for (String pkg : new ArrayList<String>(known.keySet())) {
                if (!seen.containsKey(pkg)) known.remove(pkg);
            }
            // Google TV hides the Play Store from the app list. Put it back, so apps can be installed from OSaka.
            try {
                if (!seen.containsKey(STORE) && pm.getApplicationInfo(STORE, 0).enabled) {
                    out.put(new JSONObject().put("id", STORE).put("name", "Play Store").put("banner", false));
                }
            } catch (Exception ignored) {
            }
            warmIcons();
            return out.toString();
        }

        @JavascriptInterface
        public boolean launch(String pkg) {
            PackageManager pm = getPackageManager();
            Intent i = pm.getLeanbackLaunchIntentForPackage(pkg);
            if (i == null) i = pm.getLaunchIntentForPackage(pkg);
            if (i != null) return open(i);
            if (!STORE.equals(pkg)) return false;
            return open(new Intent(Intent.ACTION_MAIN).setClassName(STORE, "com.google.android.finsky.tvmainactivity.TvMainActivity"))
                    || open(new Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps")).setPackage(STORE))
                    || open(new Intent(Intent.ACTION_VIEW, Uri.parse("market://search?q=apps")));
        }

        @JavascriptInterface
        public void openSettings(String panel) {
            if (!open(settingsIntent(panel))) open(new Intent(Settings.ACTION_SETTINGS));
        }

        @JavascriptInterface
        public String getInputs() {
            return inputsJson(MainActivity.this);
        }

        @JavascriptInterface
        public boolean openInput(String id) {
            return open(inputIntent(id));
        }

        /** True once the Home button opens OSaka. On a TV set up without a computer the owner does this in the TV's settings. */
        @JavascriptInterface
        public boolean isHome() {
            ResolveInfo r = getPackageManager().resolveActivity(
                    new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME), PackageManager.MATCH_DEFAULT_ONLY);
            return r != null && r.activityInfo != null && getPackageName().equals(r.activityInfo.packageName);
        }

        @JavascriptInterface
        public void sfx(String name, double volume) {
            Sfx.play(name, (float) volume);
        }

        @JavascriptInterface
        public void sleep(int minutes) {
            KeyService.sleep(minutes);
        }

        @JavascriptInterface
        public String sleepAt() {
            return String.valueOf(KeyService.sleepAt);
        }

        @JavascriptInterface
        public void openSetup(String what) {
            Intent i = new Intent("keys".equals(what) ? Settings.ACTION_ACCESSIBILITY_SETTINGS : Settings.ACTION_HOME_SETTINGS);
            if (!open(i)) open(new Intent(Settings.ACTION_SETTINGS));
        }

        @JavascriptInterface
        public void ready() {
            pageReady = true;
            loadTries = 0;
        }

        /** Plays a kept film on the hardware layer behind the home screen. False if it has not been fetched yet. */
        @JavascriptInterface
        public boolean playFilm(String id) {
            File f = filmFile(id);
            if (f == null || f.length() == 0) return false;
            f.setLastModified(System.currentTimeMillis());
            showFilm(id);
            return true;
        }

        @JavascriptInterface
        public void stopFilm() {
            showFilm(null);
        }

        @JavascriptInterface
        public String filmUrl(String id) {
            File f = filmFile(id);
            if (f == null || f.length() == 0) return "";
            f.setLastModified(System.currentTimeMillis());
            return "https://" + HOST + "/film/" + f.getName();
        }

        @JavascriptInterface
        public void fetchFilm(String id, String url) {
            MainActivity.this.fetchFilm(id, url);
        }

        @JavascriptInterface
        public void publish(String state) {
            Remote.tv = state;
        }

        /** Apps that need the owner's code. A remote button for one of them goes through OSaka instead of straight to the app. */
        @JavascriptInterface
        public void setLocked(String ids) {
            KeyService.locked = ids == null ? "[]" : ids;
        }

        @JavascriptInterface
        public void setDock(String list) {
            Remote.dock = list;
        }

        @JavascriptInterface
        public String remoteUrl() {
            return KeyService.live == null ? "" : Remote.address(MainActivity.this);
        }

        @JavascriptInterface
        public String remotePin() {
            return Remote.pin(MainActivity.this);
        }

        @JavascriptInterface
        public String takeGo() {
            String g = pendingGo;
            pendingGo = "";
            return g;
        }

        @JavascriptInterface
        public boolean keysReady() {
            return KeyService.live != null;
        }

        @JavascriptInterface
        public String getKeys() {
            android.content.SharedPreferences p = KeyService.prefs(MainActivity.this);
            return "{\"map\":" + p.getString("map", "{}") + ",\"names\":" + p.getString("names", "{}") + "}";
        }

        @JavascriptInterface
        public void setKey(String id, String name, String action) {
            try {
                android.content.SharedPreferences p = KeyService.prefs(MainActivity.this);
                JSONObject map = new JSONObject(p.getString("map", "{}"));
                JSONObject names = new JSONObject(p.getString("names", "{}"));
                if (action == null || action.isEmpty()) {
                    map.remove(id);
                    names.remove(id);
                } else {
                    map.put(id, action);
                    names.put(id, name);
                }
                p.edit().putString("map", map.toString()).putString("names", names.toString()).apply();
            } catch (Exception ignored) {
            }
        }

        @JavascriptInterface
        public void learnKey() {
            KeyService.learner = new KeyService.Learner() {
                @Override
                public void onKey(final String id, final String name) {
                    runOnUiThread(new Runnable() {
                        @Override
                        public void run() {
                            js("window.OSaka&&OSaka.learned(" + JSONObject.quote(id) + "," + JSONObject.quote(name) + ")");
                        }
                    });
                }
            };
        }

        @JavascriptInterface
        public void cancelLearn() {
            KeyService.learner = null;
        }

        @JavascriptInterface
        public boolean hasWallpaper() {
            try {
                return WallpaperManager.getInstance(MainActivity.this).isWallpaperSupported();
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public void showWallpaper(final boolean on) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    int flag = WindowManager.LayoutParams.FLAG_SHOW_WALLPAPER;
                    if (on) getWindow().addFlags(flag);
                    else getWindow().clearFlags(flag);
                    getWindow().setBackgroundDrawable(new ColorDrawable(on ? Color.TRANSPARENT : Color.BLACK));
                    web.setBackgroundColor(on ? Color.TRANSPARENT : Color.BLACK);
                }
            });
        }

        @JavascriptInterface
        public boolean pickWallpaper() {
            return open(new Intent(WallpaperManager.ACTION_LIVE_WALLPAPER_CHOOSER))
                    || open(Intent.createChooser(new Intent(Intent.ACTION_SET_WALLPAPER), "Wallpaper"));
        }

        @JavascriptInterface
        public boolean openUrl(String url) {
            return open(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
        }

        @JavascriptInterface
        public void appInfo(String pkg) {
            open(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + pkg)));
        }

        @JavascriptInterface
        public void uninstall(String pkg) {
            open(new Intent(Intent.ACTION_DELETE, Uri.parse("package:" + pkg)));
        }
    }
}
