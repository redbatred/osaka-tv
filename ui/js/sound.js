// Interface sounds. Nothing is downloaded: each sound is a fraction of a second, worked out once in memory.
// The audio line is closed again a few seconds after the last sound, so the TV is not kept busy while idle.
// Sound.set(level, night) and Sound.play(name).
(function () {
  var AC = window.AudioContext || window.webkitAudioContext;
  var ctx = null, bufs = {}, gain = 0.1, off = false, idle = 0, last = 0;
  var TWO = Math.PI * 2;
  var MAKE = {
    // A soft wooden tick for each step.
    move: [0.05, function (t) { return Math.sin(TWO * 1250 * t) * Math.exp(-t * 115) + 0.4 * Math.sin(TWO * 2500 * t) * Math.exp(-t * 170); }, 0.55],
    // Two warm notes, a fifth apart, for OK.
    ok: [0.2, function (t) {
      var a = Math.sin(TWO * 587 * t) * Math.exp(-t * 26), u = t - 0.055;
      return a + (u > 0 ? Math.sin(TWO * 880 * u) * Math.exp(-u * 24) * Math.min(1, u / 0.004) : 0);
    }, 0.8],
    // A short falling note for Back.
    back: [0.13, function (t) { return Math.sin(TWO * (620 * t - 800 * t * t)) * Math.exp(-t * 30); }, 0.7],
    // A low rising breath when a page opens.
    open: [0.18, function (t) { return Math.sin(TWO * (230 * t + 420 * t * t)) * Math.exp(-t * 20) * Math.min(1, t / 0.012); }, 0.9],
    // A dull knock at the end of a row.
    bump: [0.09, function (t) { return Math.sin(TWO * 150 * t) * Math.exp(-t * 50); }, 1]
  };
  function buffer(name) {
    if (bufs[name]) return bufs[name];
    var m = MAKE[name], rate = ctx.sampleRate, n = Math.floor(m[0] * rate);
    var b = ctx.createBuffer(1, n, rate), d = b.getChannelData(0);
    for (var i = 0; i < n; i++) {
      var t = i / rate;
      d[i] = m[1](t) * m[2] * Math.min(1, t / 0.002) * Math.min(1, (n - i) / (rate * 0.008));   // no click at either end
    }
    return bufs[name] = b;
  }
  window.Sound = {
    set: function (level, night) {
      off = level === "off" || (!AC && !(window.Host && Host.sfx));
      gain = (level === "full" ? 0.22 : 0.1) * (night ? 0.55 : 1);
    },
    play: function (name) {
      if (off || !MAKE[name]) return;
      var now = Date.now();
      if (name === "move" && now - last < 55) return;
      last = now;
      // On Android TV the TV's own sound player does it: instant, and no work for the page.
      if (window.Host && Host.sfx) { try { return Host.sfx(name, gain); } catch (e) {} }
      try {
        if (!ctx) ctx = new AC();
        var go = function () {
          var src = ctx.createBufferSource(), g = ctx.createGain();
          src.buffer = buffer(name);
          g.gain.value = gain;
          src.connect(g); g.connect(ctx.destination);
          src.start(0);
        };
        // A sleeping audio line is woken first, then the sound plays, so the first sound is never lost.
        if (ctx.state === "suspended" && ctx.resume) { var p = ctx.resume(); if (p && p.then) p.then(go, function () {}); else go(); }
        else go();
        clearTimeout(idle);
        idle = setTimeout(function () { if (ctx.suspend) ctx.suspend(); }, 45000);
      } catch (e) { off = true; }
    }
  };
})();
