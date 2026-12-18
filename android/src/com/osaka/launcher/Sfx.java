package com.osaka.launcher;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.SoundPool;

import java.io.File;
import java.io.FileOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * The interface sounds, played by the TV's own low-latency sound player instead of the web page.
 * Each sound is a fraction of a second, worked out once and kept ready in memory, so a press is heard
 * at once and playing it costs the page nothing.
 */
final class Sfx {
    private static final int RATE = 44100;
    private static final double TWO = Math.PI * 2;
    private static volatile SoundPool pool;
    private static final Map<String, Integer> IDS = new ConcurrentHashMap<String, Integer>();

    private Sfx() {
    }

    static void init(final Context c) {
        if (pool != null) return;
        Thread t = new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    SoundPool p = new SoundPool.Builder().setMaxStreams(3).setAudioAttributes(new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()).build();
                    String[] names = {"move", "ok", "back", "open", "bump"};
                    for (String n : names) {
                        File f = new File(c.getCacheDir(), "sfx-" + n + ".wav");
                        write(f, make(n));
                        IDS.put(n, p.load(f.getPath(), 1));
                    }
                    pool = p;
                } catch (Exception ignored) {
                }
            }
        }, "osaka-sfx");
        t.setDaemon(true);
        t.start();
    }

    static void play(String name, float volume) {
        SoundPool p = pool;
        Integer id = IDS.get(name);
        if (p == null || id == null) return;
        float v = Math.max(0f, Math.min(1f, volume));
        p.play(id, v, v, 1, 0, 1f);
    }

    private static double tone(String n, double t) {
        if (n.equals("move")) return 0.55 * (Math.sin(TWO * 1250 * t) * Math.exp(-t * 115) + 0.4 * Math.sin(TWO * 2500 * t) * Math.exp(-t * 170));
        if (n.equals("ok")) {
            double u = t - 0.055;
            return 0.8 * (Math.sin(TWO * 587 * t) * Math.exp(-t * 26)
                    + (u > 0 ? Math.sin(TWO * 880 * u) * Math.exp(-u * 24) * Math.min(1, u / 0.004) : 0));
        }
        if (n.equals("back")) return 0.7 * Math.sin(TWO * (620 * t - 800 * t * t)) * Math.exp(-t * 30);
        if (n.equals("open")) return 0.9 * Math.sin(TWO * (230 * t + 420 * t * t)) * Math.exp(-t * 20) * Math.min(1, t / 0.012);
        return Math.sin(TWO * 150 * t) * Math.exp(-t * 50);
    }

    private static short[] make(String n) {
        double len = n.equals("move") ? 0.05 : n.equals("ok") ? 0.2 : n.equals("back") ? 0.13 : n.equals("open") ? 0.18 : 0.09;
        int count = (int) (len * RATE);
        short[] out = new short[count];
        for (int i = 0; i < count; i++) {
            double t = i / (double) RATE;
            double v = tone(n, t) * Math.min(1, t / 0.002) * Math.min(1, (count - i) / (RATE * 0.008));
            out[i] = (short) Math.max(-32767, Math.min(32767, Math.round(v * 30000)));
        }
        return out;
    }

    private static void write(File f, short[] pcm) throws Exception {
        int bytes = pcm.length * 2;
        ByteBuffer b = ByteBuffer.allocate(44 + bytes).order(ByteOrder.LITTLE_ENDIAN);
        b.put("RIFF".getBytes("US-ASCII")).putInt(36 + bytes).put("WAVEfmt ".getBytes("US-ASCII"));
        b.putInt(16).putShort((short) 1).putShort((short) 1).putInt(RATE).putInt(RATE * 2).putShort((short) 2).putShort((short) 16);
        b.put("data".getBytes("US-ASCII")).putInt(bytes);
        for (short s : pcm) b.putShort(s);
        FileOutputStream o = new FileOutputStream(f);
        try {
            o.write(b.array());
        } finally {
            o.close();
        }
    }
}
