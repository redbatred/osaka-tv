// Live wallpapers. Flowing light drawn on the GPU at low resolution, so it is
// cheap, always moving and mostly dark: kind to OLED, no files, no network.
// Wallpapers.list, .set(id), .pause(), .resume()
(function () {
  var sky = document.getElementById("sky");
  var starCv = document.getElementById("stars");
  var photosEl = document.getElementById("photos");
  var cfg = window.OSAKA_CONFIG || {};
  var current = null, raf = 0, paused = false, last = 0, photoTimer = 0;
  var FRAME = 1000 / 24, RES = [[480, 270], [384, 216], [320, 180]], res = 0;
  var slow = 0, slept = false, sleepTimer = 0, flowTime = Math.random() * 600000, covered = false;
  if (window.Host && window.Host.kind === "android") res = 1;   // a TV with a small graphics chip starts lighter

  // ---------- flowing light (WebGL) ----------
  var FRAG = [
    "#ifdef GL_FRAGMENT_PRECISION_HIGH", "precision highp float;", "#else", "precision mediump float;", "#endif",
    "#define OCT " + (window.Host && window.Host.kind === "android" ? 3 : 4),
    "uniform vec2 r; uniform float t; uniform vec3 a; uniform vec3 b; uniform vec3 c;",
    "float h(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x);}",
    "float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);",
    " return mix(mix(h(i),h(i+vec2(1.,0.)),f.x),mix(h(i+vec2(0.,1.)),h(i+vec2(1.,1.)),f.x),f.y);}",
    "float fbm(vec2 p){float v=0.,s=.5;for(int i=0;i<OCT;i++){v+=s*n(p);p=p*2.03+vec2(1.7,9.2);s*=.5;}return v;}",
    "void main(){",
    " vec2 uv=gl_FragCoord.xy/r; vec2 p=vec2(uv.x*r.x/r.y,uv.y)*1.35+vec2(t*.004,t*.0026); float T=t*.022;",
    " vec2 q=vec2(fbm(p+T),fbm(p+vec2(5.2,1.3)-T));",
    " vec2 w=vec2(fbm(p+2.6*q+vec2(1.7,9.2)+T*.7),fbm(p+2.6*q+vec2(8.3,2.8)-T*.5));",
    " float f=fbm(p+2.8*w);",
    " vec3 col=mix(a,b,smoothstep(.28,.78,f));",
    " col=mix(col,c,smoothstep(.55,1.05,length(w))*.85);",
    " col*=smoothstep(.3,.9,f)*1.35;",
    " col*=.34+.66*smoothstep(0.,.46,uv.y);",
    " col=min(col,vec3(.88));",
    " col+=(h(gl_FragCoord.xy+fract(t)*61.)-.5)/128.;",
    " gl_FragColor=vec4(col,1.);}"
  ].join("\n");
  var gl = null, uni = null, glReady = false, loseExt = null;

  function glInit() {
    try { gl = sky.getContext("webgl", { antialias: false, alpha: false, powerPreference: "low-power" }); } catch (e) {}
    if (!gl) return false;
    loseExt = gl.getExtension("WEBGL_lose_context") || loseExt;   // must be kept: it cannot be fetched once the context is lost
    function sh(type, src) { var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; }
    var prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}"));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return false;
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    var loc = gl.getAttribLocation(prog, "p");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    uni = {};
    ["r", "t", "a", "b", "c"].forEach(function (k) { uni[k] = gl.getUniformLocation(prog, k); });
    resize();
    return true;
  }
  function resize() {
    sky.width = RES[res][0]; sky.height = RES[res][1];
    gl.viewport(0, 0, sky.width, sky.height);
    gl.uniform2f(uni.r, sky.width, sky.height);
  }
  var canGL = !!window.WebGLRenderingContext, glTried = false;
  function ensureGL() {
    if (glReady) return true;
    if (glTried) return false;
    glTried = true;
    glReady = glInit();
    return glReady;
  }
  sky.addEventListener("webglcontextlost", function (e) { e.preventDefault(); glReady = false; });
  sky.addEventListener("webglcontextrestored", function () { glReady = glInit(); if (current && current.pal && !slept) { current.init(); start(); } });

  function flow(id, name, a, b, c, seed) {
    return {
      id: id, name: name, pal: true, tint: [a, b].map(function (c) {
        return "rgb(" + c.map(function (v) { return Math.round(v * 255); }).join(",") + ")";
      }),
      init: function () {
        sky.hidden = false;
        gl.uniform3fv(uni.a, a); gl.uniform3fv(uni.b, b); gl.uniform3fv(uni.c, c);
      },
      draw: function (now) {
        if (!glReady) return;
        gl.uniform1f(uni.t, seed + now / 1000);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      },
      stop: function () { sky.hidden = true; }
    };
  }

  // ---------- Drift: a slow field of stars (2D) ----------
  var sx = starCv.getContext("2d"), stars = [];
  var drift = {
    id: "drift", name: "Stars",
    init: function () {
      starCv.hidden = false;
      starCv.width = 1280; starCv.height = 720;
      stars = [];
      for (var i = 0; i < 260; i++) {
        stars.push({ x: Math.random() * 1280, y: Math.random() * 720, z: 0.2 + Math.random() * 0.8, tw: Math.random() * 6.28 });
      }
    },
    draw: function (t, dt) {
      sx.clearRect(0, 0, 1280, 720);
      sx.fillStyle = "#e6ebff";
      for (var i = 0; i < stars.length; i++) {
        var s = stars[i];
        s.x -= s.z * 3 * dt / 1000;
        s.y += s.z * 0.6 * dt / 1000;
        if (s.x < -2) s.x = 1282;
        if (s.y > 722) s.y = -2;
        sx.globalAlpha = s.z * (0.55 + 0.45 * Math.sin(t * 0.0009 + s.tw));
        var r = s.z > 0.85 ? 2 : 1;
        sx.fillRect(s.x, s.y, r, r);
      }
    },
    stop: function () { starCv.hidden = true; }
  };

  // ---------- Filmed wallpapers: real 4K footage, streamed from free-licence libraries ----------
  // Mixkit (mixkit.co, Mixkit License) and Pexels (pexels.com, Pexels License). Nothing is bundled:
  // the TV fetches the one that is chosen. Each clip is short, so the end is dissolved into the
  // start with a second player, and the loop has no visible cut.
  var MIX = "https://assets.mixkit.co/videos/", PEX = "https://videos.pexels.com/video-files/";
  // 4K only. Each scene was checked frame by frame for a locked-off camera: nothing pans, zooms or drifts.
  function pex(id, fps) { return PEX + id + "/" + id + "-uhd_3840_2160_" + fps + "fps.mp4"; }
  // The last number is the frame rate of the small 360p copy, played inside the thumbnail while browsing.
  // A lighter copy of the same film, streamed across the whole screen while you browse the picker:
  // 720p on a strong TV, 540p on Android TVs and older LGs. The 4K file is only used once a film is chosen.
  function pexView(url, fps) {
    if (!/pexels/.test(url)) return "";
    var light = !dissolve || /\/5197762\//.test(url);      // that one has no 720p copy
    return light ? url.replace(/-uhd_3840_2160_\d+fps/, "-sd_960_540_" + fps + "fps") : url.replace("-uhd_3840_2160_", "-hd_1280_720_");
  }
  var FILMS = [
    ["fire-hearth", "Brick hearth", "Fireplaces", pex(13270910, 60), 47, 30],
    ["fire-log", "Log flame", "Fireplaces", pex(1717998, 25), 56, 25],
    ["fire-coals", "Glowing coals", "Fireplaces", pex(4586154, 25), 21, 25],
    ["fire-night", "Night fire", "Fireplaces", pex(14158004, 24), 89, 24],
    ["aqua-reef", "Reef tank", "Aquariums", pex(16010599, 30), 180, 30],
    ["aqua-wall", "Fish wall", "Aquariums", pex(16010600, 30), 175, 30],
    ["jelly-blue", "Blue jellyfish", "Aquariums", pex(13195056, 25), 41, 25],
    ["jelly-white", "White jellyfish", "Aquariums", pex(16526944, 60), 21, 30],
    ["jelly-drift", "Drifting jellyfish", "Aquariums", pex(2863432, 24), 21, 24],
    ["xmas-glow", "Christmas tree", "Christmas", pex(19403779, 30), 46, 30],
    ["xmas-lights", "Festive lights", "Christmas", pex(19496560, 25), 20, 25],
    ["snow-forest", "Falling snow", "Christmas", pex(19887145, 24), 224, 24],
    ["snow-pine", "Snowy pine", "Christmas", pex(6868563, 24), 205, 24],
    ["rain-night", "Night rain", "Rain", pex(15161525, 24), 48, 24],
    ["rain-window", "Rainy window", "Rain", pex(8549580, 25), 65, 25],
    ["rain-garden", "Garden rain", "Rain", pex(13619802, 60), 53, 30],
    ["rain-dusk", "Dusk rain", "Rain", pex(5197762, 25), 110, 25]
  ];
  var film = document.getElementById("film"), reel = film.getElementsByTagName("video");
  var peekTimer = 0;
  var reelAt = 0, reelTimer = 0, reelSrc = "", quality = "light", waitingFor = "";
  // Two players dissolving into each other need a strong TV. Android TVs and older LGs use one player that loops.
  var host = window.Host || {};
  var dissolve = host.kind !== "android" && !!(window.CSS && CSS.supports && CSS.supports("aspect-ratio", "1"));
  function reelSrcFull() { var a = document.createElement("a"); a.href = reelSrc; return a.href; }
  function play(v) { var p = v.play(); if (p && p.catch) p.catch(function () {}); }
  function reelStop() {
    clearInterval(reelTimer);
    for (var i = 0; i < reel.length; i++) { reel[i].pause(); reel[i].removeAttribute("src"); reel[i].load(); reel[i].classList.remove("on"); }
  }
  function reelStart(src) {
    reelStop();
    reelSrc = src; reelAt = 0;
    for (var i = 0; i < (dissolve ? reel.length : 1); i++) { reel[i].muted = true; reel[i].preload = "auto"; reel[i].loop = !dissolve; reel[i].src = src; }
    // The player only shows once it is really playing. Until then the still picture is what you see.
    play(reel[0]);
    if (!dissolve) return;
    reelTimer = setInterval(function () {
      var v = reel[reelAt];
      if (paused || !v.duration || v.paused) return;
      if (v.duration - v.currentTime > 1.2) return;
      // Nearly at the end: start the other player from the beginning and dissolve across.
      var next = reel[reelAt ^ 1];
      try { next.currentTime = 0; } catch (e) {}
      play(next);
      next.classList.add("on"); v.classList.remove("on");
      reelAt ^= 1;
      setTimeout(function () { v.pause(); }, 1300);
    }, 250);
  }
  reel[0].addEventListener("playing", function () { if (reelAt === 0 && !reel[1].classList.contains("on")) this.classList.add("on"); });
  for (var r = 0; r < reel.length; r++) {
    reel[r].addEventListener("ended", function () { if (this.loop) return; this.currentTime = 0; play(this); });      // safety net if the dissolve was missed
    // Only a real playback error counts. Clearing a player to load the next film also fires this event, with no error set.
    reel[r].addEventListener("error", function () { if (current && current.film && this.error && this.src && this.src === reelSrcFull()) failed(); });
  }
  function failed() {
    // No connection, or the TV cannot play this file: fall back to the first wallpaper instead of a black screen.
    var back = list[0];
    if (current === back) return;
    window.Wallpapers.set(back.id);
  }
  function filmed(f) {
    return { id: f[0], name: f[1], group: f[2], film: true, mb: f[4], thumb: "posters/" + f[0] + ".jpg", view: f[5] ? pexView(f[3], f[5]) : "",
      init: function () {
        // A still from the scene is shown at once, so there is never an empty or loading screen.
        film.hidden = false; film.classList.remove("gone");
        film.style.backgroundImage = 'url("posters/' + f[0] + '.jpg")';
        if (!host.film) return reelStart(f[3]);
        // Android TV: the 4K file is fetched once, kept on the TV, and played by the TV's video hardware
        // on a layer behind the home screen.
        if (host.film.has(f[0])) return host.film.play(f[0]);
        waitingFor = f[0];
        host.film.fetch(f[0], f[3]);
        if (window.OSaka && window.OSaka.note) window.OSaka.note("Fetching " + f[1] + " in 4K, " + f[4] + " MB, once. It starts by itself.");
      },
      stop: function () {
        waitingFor = "";
        if (host.film) host.film.stop();
        document.documentElement.classList.remove("tvwall");
        reelStop(); film.hidden = true; film.classList.remove("gone"); film.style.backgroundImage = "";
      } };
  }

  // ---------- Photos: your own pictures, slowly panning and changing ----------
  var photoIdx = 0;
  function nextPhoto() {
    var list = cfg.photos || [];
    if (!list.length || (list.length === 1 && photoIdx > 0)) return;
    var layers = photosEl.children;
    var show = layers[photoIdx % 2], hide = layers[(photoIdx + 1) % 2];
    var src = list[photoIdx % list.length];
    show.textContent = "";
    show.style.backgroundImage = "";
    if (/\.(mp4|webm|m4v)$/i.test(src)) {
      var v = document.createElement("video");
      v.muted = true; v.loop = true; v.autoplay = true; v.playsInline = true;
      v.src = src;
      show.appendChild(v);
      var p = v.play && v.play();
      if (p && p.catch) p.catch(function () {});
    } else show.style.backgroundImage = 'url("' + src + '")';
    show.classList.add("on");
    hide.classList.remove("on");
    setTimeout(function () { if (!hide.classList.contains("on")) hide.textContent = ""; }, 4500);
    photoIdx++;
  }
  function videos(play) {
    var all = photosEl.querySelectorAll("video");
    for (var i = 0; i < all.length; i++) {
      if (!play) all[i].pause();
      else { var p = all[i].play(); if (p && p.catch) p.catch(function () {}); }
    }
  }
  var photos = {
    id: "photos", name: "My wallpapers",
    init: function () { photosEl.hidden = false; nextPhoto(); photoTimer = setInterval(nextPhoto, 2 * 60 * 1000); },
    stop: function () { clearInterval(photoTimer); photosEl.hidden = true; photosEl.children[0].textContent = photosEl.children[1].textContent = ""; }
  };

  // Whatever wallpaper the TV itself is showing, set by any wallpaper app.
  var tvwall = {
    id: "tv", name: "TV wallpaper",
    init: function () { document.documentElement.classList.add("tvwall"); window.Host.showTvWallpaper(true); },
    stop: function () { document.documentElement.classList.remove("tvwall"); window.Host.showTvWallpaper(false); }
  };

  var black = { id: "black", name: "Black", init: function () {} };

  var list = [];
  if (canGL) {
    list.push(
      flow("dusk", "Dusk", [0.34, 0.08, 0.46], [0.98, 0.42, 0.30], [0.16, 0.18, 0.78], 11),
      flow("aurora", "Aurora", [0.02, 0.36, 0.30], [0.22, 0.92, 0.58], [0.42, 0.22, 0.86], 47),
      flow("deep", "Deep", [0.02, 0.10, 0.42], [0.10, 0.50, 0.95], [0.08, 0.78, 0.74], 83),
      flow("ember", "Ember", [0.46, 0.06, 0.03], [1.0, 0.46, 0.10], [0.86, 0.12, 0.30], 129)
    );
  }
  list.push(drift);
  FILMS.forEach(function (f) { list.push(filmed(f)); });
  if (cfg.photos && cfg.photos.length) list.push(photos);
  if (window.Host && window.Host.tvWallpaper) list.push(tvwall);
  list.push(black);
  sky.hidden = starCv.hidden = true;

  function tick(now) {
    raf = requestAnimationFrame(tick);
    var dt = now - last;
    // While a page covers the wallpaper it only needs a few frames a second.
    var want = document.body.classList.contains("page") ? 125 : FRAME;
    if (dt < want - 2 || covered) return;
    last = now;
    // The wallpaper runs on its own clock that only advances while it is being drawn.
    // After any pause it carries on from exactly where it was, instead of jumping ahead.
    flowTime += Math.min(dt, 100);
    // If the TV cannot keep up, draw fewer pixels rather than drop frames.
    if (current.pal && want === FRAME && dt < 400 && res < RES.length - 1) {
      slow = dt > FRAME * 1.6 ? slow + 1 : Math.max(0, slow - 1);
      if (slow > 40) { slow = 0; res++; resize(); }
    }
    current.draw(flowTime, Math.min(dt, 100));
  }
  function start() {
    cancelAnimationFrame(raf);
    if (!paused && current && current.draw) { last = performance.now(); raf = requestAnimationFrame(tick); }
  }
  // Hidden behind another app for a while: hand back the graphics memory and any video.
  function sleep() {
    if (!paused || slept || !current) return;
    slept = true;
    if (current.stop) current.stop();
    if (loseExt && glReady) loseExt.loseContext();
  }
  function wakeUp() {
    if (!slept) return;
    slept = false;
    if (current.pal && loseExt && gl && gl.isContextLost()) return loseExt.restoreContext();   // init runs when the context is back
    current.init();
  }

  window.Wallpapers = {
    list: list,
    // While browsing the picker: show the wallpaper, but for a film show only its still.
    // Nothing large is fetched until it is actually chosen.
    peek: function (id) {
      var w = list.filter(function (x) { return x.id === id; })[0];
      if (!w || !w.film) return this.set(id);
      // A film that is already on the TV plays for real straight away.
      if (host.film && host.film.has(id)) return this.set(id);
      if (current && current.stop) current.stop();
      cancelAnimationFrame(raf);
      document.body.classList.remove("baked");
      clearTimeout(peekTimer);
      current = { id: "peek", stop: function () { clearTimeout(peekTimer); reelStop(); film.hidden = true; film.style.backgroundImage = ""; } };
      reelStop();
      film.hidden = false; film.classList.remove("gone");
      film.style.backgroundImage = 'url("' + w.thumb + '")';
      // The still is there at once. After a short pause on it, the film itself starts and fades in over the still.
      var me = current;
      if (w.view) peekTimer = setTimeout(function () {
        if (current !== me || paused) return;
        reelSrc = w.view; reelAt = 0;
        reel[0].muted = true; reel[0].loop = true; reel[0].preload = "auto"; reel[0].src = w.view;
        play(reel[0]);
      }, 450);
      return w;
    },
    set: function (id) {
      var next = list.filter(function (w) { return w.id === id; })[0] || list[0];
      if (next.pal && !ensureGL()) next = drift;
      if (current === next) return next;
      if (current && current.stop) current.stop();
      cancelAnimationFrame(raf);
      current = next;
      document.body.classList.toggle("baked", !!current.pal);
      current.init();
      start();
      return current;
    },
    pause: function (now) {
      if (now) { paused = true; cancelAnimationFrame(raf); videos(false); clearTimeout(sleepTimer); return sleep(); }
      paused = true; cancelAnimationFrame(raf); videos(false);
      if (current && current.film) reel[reelAt].pause();
      clearTimeout(sleepTimer); sleepTimer = setTimeout(sleep, 8000);
    },
    cover: function (on) { covered = on; },
    resume: function () {
      clearTimeout(sleepTimer); paused = false; wakeUp(); start(); videos(true);
      if (current && current.film && reel[reelAt].src) play(reel[reelAt]);
    },
    // A film the TV was fetching has arrived, or could not be fetched.
    filmDone: function (key, ok) {
      if (key !== waitingFor || !current || !current.film) return;
      waitingFor = "";
      if (ok && host.film.play(key)) return;
      failed();
    },
    // The TV's video hardware has started showing the film: let it through, and fade the still away.
    filmShown: function (key) {
      if (!current || !current.film || current.id !== key) return;
      document.documentElement.classList.add("tvwall");
      film.classList.add("gone");
    },
    filmBroke: function (key) { if (current && current.film && current.id === key) failed(); },
    // Kept so older saved settings do not break anything. Every film is 4K now.
    quality: function (q) {
      if (q === quality) return;
      quality = q;
      if (current && current.film && !slept) { current.stop(); current.init(); }
    }
  };

  document.addEventListener("visibilitychange", function () {
    if (document.hidden) window.Wallpapers.pause(); else window.Wallpapers.resume();
  });
})();
