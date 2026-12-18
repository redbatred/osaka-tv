package com.osaka.launcher;

import android.content.Context;
import android.content.Intent;
import android.graphics.PixelFormat;
import android.os.Handler;
import android.os.Looper;
import android.view.KeyEvent;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.FrameLayout;

import java.io.File;

/**
 * The quick panel. It is drawn on top of whatever is on screen, so pressing the
 * Settings button during a film opens it over the film instead of leaving the app.
 * It only exists while it is open: nothing is kept in memory once it is closed.
 */
class Panel {
    private final KeyService svc;
    private final Handler main = new Handler(Looper.getMainLooper());
    private FrameLayout root;
    private WebView web;

    Panel(KeyService svc) {
        this.svc = svc;
    }

    boolean showing() {
        return root != null;
    }

    void toggle() {
        main.post(new Runnable() {
            @Override
            public void run() {
                if (root != null) hide();
                else show();
            }
        });
    }

    void close() {
        main.post(new Runnable() {
            @Override
            public void run() {
                hide();
            }
        });
    }

    private void show() {
        try {
            web = new WebView(svc);
            web.setBackgroundColor(0);
            web.setOverScrollMode(WebView.OVER_SCROLL_NEVER);
            WebSettings s = web.getSettings();
            s.setJavaScriptEnabled(true);
            s.setAllowFileAccess(true);
            web.addJavascriptInterface(new Bridge(), "PanelHost");
            web.loadUrl("file:///android_asset/ui/panel.html");
            root = new FrameLayout(svc) {
                @Override
                public boolean dispatchKeyEvent(KeyEvent e) {
                    if (e.getKeyCode() == KeyEvent.KEYCODE_BACK) {
                        if (e.getAction() == KeyEvent.ACTION_UP && web != null) web.evaluateJavascript("window.PanelUI&&PanelUI.back()", null);
                        return true;
                    }
                    return super.dispatchKeyEvent(e);
                }
            };
            root.addView(web, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
            WindowManager.LayoutParams lp = new WindowManager.LayoutParams(
                    WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.MATCH_PARENT,
                    WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                    WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN | WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
                    PixelFormat.TRANSLUCENT);
            ((WindowManager) svc.getSystemService(Context.WINDOW_SERVICE)).addView(root, lp);
            web.requestFocus();
        } catch (Exception e) {
            root = null;
            web = null;
            // If the panel cannot be drawn on this TV, fall back to OSaka's own settings.
            svc.startActivity(new Intent(svc, MainActivity.class).putExtra("go", "settings").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        }
    }

    private void hide() {
        if (root == null) return;
        try {
            ((WindowManager) svc.getSystemService(Context.WINDOW_SERVICE)).removeView(root);
        } catch (Exception ignored) {
        }
        root.removeAllViews();
        if (web != null) web.destroy();
        root = null;
        web = null;
    }

    private void start(Intent i) {
        close();
        try {
            if (i != null) svc.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (Exception ignored) {
        }
    }

    private class Bridge {
        @JavascriptInterface
        public String dock() {
            return Remote.dock;
        }

        @JavascriptInterface
        public String iconPath(String id) {
            MainActivity a = MainActivity.live;
            File f = a == null ? null : a.icon(id);
            return f == null ? "" : f.getAbsolutePath();
        }

        @JavascriptInterface
        public void launch(String id) {
            Intent i = svc.getPackageManager().getLeanbackLaunchIntentForPackage(id);
            if (i == null) i = svc.getPackageManager().getLaunchIntentForPackage(id);
            start(i);
        }

        @JavascriptInterface
        public void settings(String panel) {
            start(MainActivity.settingsIntent(panel));
        }

        @JavascriptInterface
        public void sleep(int minutes) {
            KeyService.sleep(minutes);
        }

        @JavascriptInterface
        public int sleepLeft() {
            long at = KeyService.sleepAt;
            return at > System.currentTimeMillis() ? (int) Math.ceil((at - System.currentTimeMillis()) / 60000.0) : 0;
        }

        @JavascriptInterface
        public void go(String target) {
            start(new Intent(svc, MainActivity.class).putExtra("go", target));
        }

        @JavascriptInterface
        public String inputs() {
            return MainActivity.inputsJson(svc);
        }

        @JavascriptInterface
        public void openInput(String id) {
            start(MainActivity.inputIntent(id));
        }

        @JavascriptInterface
        public void close() {
            Panel.this.close();
        }
    }
}
