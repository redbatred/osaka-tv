// The only place that knows which TV we are on.
// Host.kind, Host.apps(), Host.launch(id), Host.settings()
(function () {
  var cfg = window.OSAKA_CONFIG || {};
  var SELF = ["com.osaka.launcher", "com.osaka.home"];

  // Sources are not apps. HDMI ports, the aerial and the like belong under Inputs, never in the app list.
  var SOURCE_ID = /^com\.webos\.app\.(hdmi\d*|livetv|externalinput.*|inputcommon|inputmgr|av\d*|component\d*|scart\d*|composite\d*)$|^mock\.(hdmi\d|livetv)$/i;
  var SOURCE_NAME = /^(hdmi[ -]?\d*( .*)?|av ?\d*|component|composite|scart|live tv|antenna|aerial|cable|satellite|tv inputs?|inputs?|sources?)$/i;
  function isSource(a) { return SOURCE_ID.test(a.id) || SOURCE_NAME.test(String(a.name).trim()); }
  function clean(list) {
    var seen = {};
    return list.filter(function (a) {
      if (!a || !a.id || !a.name || seen[a.id] || SELF.indexOf(a.id) >= 0 || isSource(a) || a.id === "osaka:bookmarks") return false;
      seen[a.id] = 1;
      return true;
    });
  }

  // ---------- Android / Google TV ----------
  function android(native) {
    return {
      kind: "android",
      keys: {
        ready: function () { return native.keysReady(); },
        all: function () { return JSON.parse(native.getKeys() || '{"map":{},"names":{}}'); },
        set: function (id, name, action) { native.setKey(id, name, action || ""); },
        learn: function () { native.learnKey(); },
        cancel: function () { native.cancelLearn(); }
      },
      takeGo: function () { return native.takeGo(); },
      film: { has: function (id) { return !!native.filmUrl(id); }, fetch: function (id, url) { native.fetchFilm(id, url); },
        play: function (id) { return native.playFilm(id); }, stop: function () { native.stopFilm(); } },
      setup: { isHome: function () { return native.isHome(); }, open: function (what) { native.openSetup(what); } },
      sfx: native.sfx ? function (n, v) { native.sfx(n, v); } : null,
      sleep: function (m) { try { native.sleep(m); } catch (e) {} },
      sleepAt: function () { try { return Number(native.sleepAt()) || 0; } catch (e) { return 0; } },
      ready: function () { native.ready(); },
      publish: function (state) { native.publish(JSON.stringify(state)); },
      setLocked: function (ids) { try { native.setLocked(JSON.stringify(ids)); } catch (e) {} },
      setDock: function (list) { native.setDock(JSON.stringify(list.map(function (a) { return { id: a.id, name: a.name }; }))); },
      remote: function () { return Promise.resolve(native.remoteUrl()); },
      pin: function () { return native.remotePin(); },
      tvWallpaper: !!native.hasWallpaper(),
      pickWallpaper: function () { return native.pickWallpaper(); },
      showTvWallpaper: function (on) { native.showWallpaper(!!on); },
      apps: function () {
        var list = JSON.parse(native.getApps() || "[]");
        return Promise.resolve(clean(list.map(function (a) {
          return { id: a.id, name: a.name, icon: "https://osaka.local/icon/" + a.id, wide: !!a.banner };
        })));
      },
      launch: function (id) {
        return native.launch(id) ? Promise.resolve() : Promise.reject(new Error("not installed"));
      },
      settings: function (panel) { native.openSettings(panel || "all"); },
      inputs: function () { return Promise.resolve(JSON.parse(native.getInputs() || "[]")); },
      openInput: function (id) { native.openInput(id); },
      openLink: function (url) { return Promise.resolve(native.openUrl(url)); },
      appInfo: function (id) { native.appInfo(id); },
      uninstall: function (id) { native.uninstall(id); }
    };
  }

  // ---------- LG webOS ----------
  var COMMON = [
    ["netflix", "Netflix"], ["youtube.leanback.v4", "YouTube"], ["amazon", "Prime Video"],
    ["com.disney.disneyplus-prod", "Disney+"], ["com.apple.appletv", "Apple TV"],
    ["spotify-beehive", "Spotify"], ["io.strem.tv", "Stremio"], ["cdp-30", "Plex"],
    ["com.webos.app.browser", "Browser"], ["com.webos.app.livetv", "Live TV"],
    ["com.webos.app.hdmi1", "HDMI 1"], ["com.webos.app.hdmi2", "HDMI 2"],
    ["com.webos.app.hdmi3", "HDMI 3"], ["com.webos.app.hdmi4", "HDMI 4"],
    ["com.webos.app.mediadiscovery", "Media Player"]
  ];

  function webos(Bridge) {
    // "patient" is for opening apps: a slow TV may take a long time to answer, and silence is not a refusal.
    function luna(uri, params, patient) {
      return new Promise(function (resolve, reject) {
        var b = new Bridge();
        b.onservicecallback = function (msg) {
          var r = {};
          try { r = JSON.parse(msg); } catch (e) {}
          if (r.returnValue === false) reject(new Error(r.errorText || "refused")); else resolve(r);
        };
        b.call(uri, JSON.stringify(params || {}));
        setTimeout(function () { if (patient) resolve({}); else reject(new Error("timeout")); }, 4000);
      });
    }

    // Keep the Developer Mode session alive. Unofficial LG endpoint.
    // The token comes from the installer when it built this copy, or from the TV itself.
    function renew(token) {
      try {
        var last = +localStorage.getItem("osaka.renewed") || 0;
        if (!token || Date.now() - last < 20 * 3600e3) return;
        new Image().src = "https://developer.lge.com/secure/ResetDevModeSession.dev?sessionToken=" +
          encodeURIComponent(token) + "&t=" + Date.now();
        localStorage.setItem("osaka.renewed", String(Date.now()));
      } catch (e) {}
    }
    renew(cfg.devToken);

    var ME = "com.osaka.home", noop = function () {};
    var APPS = "luna://com.webos.applicationManager/launch";

    // Keep LG's own screensaver away: OSaka looks after the panel itself.
    try {
      var saver = new Bridge();
      saver.onservicecallback = function (msg) {
        var r = {};
        try { r = JSON.parse(msg); } catch (e) {}
        if (r.timestamp) luna("luna://com.webos.service.tvpower/power/responseScreenSaverRequest",
          { clientName: ME, ack: false, timestamp: r.timestamp }).catch(noop);
      };
      saver.call("luna://com.webos.service.tvpower/power/registerScreenSaverRequest",
        JSON.stringify({ subscribe: true, clientName: ME }));
    } catch (e) {}

    // Home button: webOS always opens LG's home. If OSaka was pushed aside without
    // having opened anything itself, it brings itself straight back to the front.
    // Pressing Home twice within three seconds stays on LG's home.
    var SVC = "luna://com.osaka.home.service/", watching = false, svcApps = [], svcInstalled = null;
    var dock = [], remoteUrl = "", pendingGo = "", tvState = null, events = null, launchPin = "", sessionInfo = null;
    function saved(k) { try { return localStorage.getItem(k) || ""; } catch (e) { return ""; } }
    function watcher(method) {
      return luna(SVC + method, { enabled: api.homeReturns, key: saved("osaka.tvkey"), pin: saved("osaka.pin") || launchPin || cfg.pin || "", dock: dock, tv: tvState }).then(function (r) {
        watching = r.mode === "direct" || r.mode === "remote";
        if (r.apps && r.apps.length) svcApps = r.apps;
        if (r.installed && r.installed.length) { svcInstalled = {}; r.installed.forEach(function (id) { svcInstalled[id] = 1; }); }
        remoteUrl = r.remote || "";
        if (r.session) sessionInfo = r.session;
        helperInfo = { mode: r.mode, link: r.link, error: r.error || "" };
        try {
          if (r.key) localStorage.setItem("osaka.tvkey", r.key);
          if (r.pin) localStorage.setItem("osaka.pin", r.pin);
        } catch (e) {}
        renew(r.devToken);
        if (!r.listening) listen();
        return r;
      }).catch(noop);
    }
    // Changes made on the phone arrive here the moment they are made.
    function listen() {
      try {
        events = new Bridge();
        events.onservicecallback = function (msg) {
          var r = {};
          try { r = JSON.parse(msg); } catch (e) {}
          if (r.set && api.onSet) api.onSet(r.set.key, r.set.value);
          if (r.note && window.OSaka) window.OSaka.note(r.note);
        };
        events.call(SVC + "events", JSON.stringify({ subscribe: true }));
      } catch (e) {}
    }
    // The phone remote, or a relaunch, can ask OSaka to open a particular place.
    try {
      var lp = JSON.parse((window.PalmSystem && window.PalmSystem.launchParams) || "{}") || {};
      pendingGo = lp.go || "";
      launchPin = /^[a-f0-9]{8}$/.test(lp.pin || "") ? lp.pin : "";
    } catch (e) {}
    document.addEventListener("webOSRelaunch", function (e) {
      var go = e && e.detail && e.detail.go;
      if (go && window.OSaka) window.OSaka.go(go);
    });
    setTimeout(function () { watcher("start"); }, 0);
    setInterval(function () { if (!document.hidden) watcher("start"); }, 20000);

    var leftOnPurpose = 0, lastBounce = 0;
    function leaving() { leftOnPurpose = Date.now(); }
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden || !api.homeReturns || watching) return;   // the watcher handles it when it is running
      var now = Date.now();
      if (now - leftOnPurpose < 2500 || now - lastBounce < 3000) return;
      lastBounce = now;
      setTimeout(function () { luna(APPS, { id: ME }).catch(noop); }, 120);
    });

    // App pictures. A sideloaded app is often not allowed to read other apps' picture files directly,
    // so each tile gets several places to try, in order: the file itself, the same file read by
    // OSaka's helper, and the address the TV's own remote-control service gives out.
    var bookmarks = [], sources = [], helperInfo = null, tvPictures = {};
    try { tvPictures = JSON.parse(localStorage.getItem("osaka.pictures") || "{}"); } catch (e) {}
    function pictures(p) {
      var out = [], file = p.largeIcon || p.icon || "", pin = saved("osaka.pin");
      if (file && file.charAt(0) === "/") {
        out.push("file://" + file);
        if (pin) out.push("http://127.0.0.1:8686/appicon?k=" + pin + "&p=" + encodeURIComponent(file));
      } else if (file) out.push(file);
      if (tvPictures[p.id]) out.push(tvPictures[p.id]);
      return out;
    }
    var asked = false;
    function askTvForPictures() {
      if (asked || !window.WebSocket) return;
      asked = true;
      try {
        var ws = new WebSocket("ws://127.0.0.1:3000"), got = false;
        ws.onopen = function () {
          var reg = { forcePairing: false, pairingType: "PROMPT", manifest: { manifestVersion: 1, appVersion: "1.0", permissions: ["LAUNCH", "READ_INSTALLED_APPS"] } };
          if (saved("osaka.pagekey")) reg["client-key"] = saved("osaka.pagekey");
          ws.send(JSON.stringify({ type: "register", id: "reg", payload: reg }));
        };
        ws.onmessage = function (e) {
          var m = {};
          try { m = JSON.parse(e.data); } catch (err) { return; }
          var p = m.payload || {};
          if (m.type === "registered") {
            try { localStorage.setItem("osaka.pagekey", p["client-key"] || ""); } catch (err) {}
            ws.send(JSON.stringify({ type: "request", id: "apps", uri: "ssap://com.webos.applicationManager/listLaunchPoints", payload: {} }));
          } else if (m.id === "apps" && p.launchPoints && !got) {
            got = true;
            var map = {};
            p.launchPoints.forEach(function (a) {
              var u = String(a.largeIcon || a.icon || "");
              if (/^https?:/.test(u) && !map[a.id]) map[a.id] = u.replace(/^https?:\/\/[^/]+/, "http://127.0.0.1:3000");
            });
            tvPictures = map;
            try { localStorage.setItem("osaka.pictures", JSON.stringify(map)); } catch (err) {}
            ws.close();
            if (api.onChange) api.onChange();
          }
        };
        ws.onerror = function () {};
      } catch (e) {}
    }

    // A last check, one app at a time, with a question every app is allowed to ask the TV:
    // "is this app here?". Anything the TV says is absent is dropped. Answers are remembered
    // for six hours so the home screen does not wait on them.
    var seen = {};
    try { seen = JSON.parse(localStorage.getItem("osaka.present") || "{}"); } catch (e) {}
    function present(list) {
      var now = Date.now(), fresh = seen.at && now - seen.at < 6 * 3600e3;
      if (!fresh) seen = { at: now, ids: {} };
      return Promise.all(list.map(function (a) {
        if (/^osaka:/.test(a.id)) return a;
        if (seen.ids[a.id] !== undefined) return seen.ids[a.id] ? a : null;
        return luna("luna://com.webos.applicationManager/getAppLoadStatus", { appId: a.id }).then(function (r) {
          seen.ids[a.id] = r.exist !== false;
          return seen.ids[a.id] ? a : null;
        }, function () { return a; });       // no answer: keep it, opening it will tell
      })).then(function (all) {
        try { localStorage.setItem("osaka.present", JSON.stringify(seen)); } catch (e) {}
        return all.filter(Boolean);
      });
    }

    // The TV's own web browser always has a place in OSaka, even when the TV leaves it out of its list.
    function withBrowser(list) {
      var has = list.some(function (a) { return a.id === "com.webos.app.browser"; });
      return has ? list : list.concat([{ id: "com.webos.app.browser", name: "Web Browser", icon: "", wide: false }]);
    }
    // Turning the TV on. With Quick Start+ the TV only sleeps and OSaka sleeps with it. A jump in the
    // clock between two ticks means the TV has just woken; if OSaka is not in front, it comes forward.
    // This works from the page alone, so it does not depend on the helper running.
    var tick = Date.now();
    setInterval(function () {
      var now = Date.now(), gap = now - tick;
      tick = now;
      if (gap < 30000 || !api.homeReturns) return;
      [2500, 7000].forEach(function (ms) {
        setTimeout(function () { if (document.hidden) luna(APPS, { id: ME }).catch(noop); }, ms);
      });
    }, 4000);

    function fallback() {
      if (svcApps.length) return svcApps.map(function (a) {
        return { id: a.id, name: a.name, icon: a.icon && a.icon.charAt(0) === "/" ? "file://" + a.icon : a.icon };
      });
      if (cfg.webosApps && cfg.webosApps.length) return cfg.webosApps;
      return COMMON.map(function (p) { return { id: p[0], name: p[1] }; });
    }

    var api = {
      kind: "webos",
      homeReturns: true,
      sleep: function (m) { luna(SVC + "sleep", { minutes: m }); },
      syncWatcher: function () { watcher("start"); },
      setDock: function (list) {
        var next = list.map(function (a) { return { id: a.id, name: a.name, icon: a.icon || "" }; });
        if (JSON.stringify(next) === JSON.stringify(dock)) return;
        dock = next; watcher("start");
      },
      takeGo: function () { var g = pendingGo; pendingGo = ""; return g; },
      publish: function (state) {
        var next = JSON.stringify(state);
        if (next === JSON.stringify(tvState)) return;
        tvState = state; watcher("start");
      },
      pin: function () { return saved("osaka.pin"); },
      session: function () { return sessionInfo; },
      remote: function () { return watcher("start").then(function () { return remoteUrl; }); },
      apps: function () {
        // Two lists from the TV: what its home screen shows, and what is actually installed. The home
        // screen list also holds adverts for apps you do not have, so it is checked against the other.
        var installed = luna("luna://com.webos.applicationManager/listApps").then(function (a) {
          var ok = {};
          (a.apps || []).forEach(function (x) { if (x.visible !== false && x.removed !== true && x.disabled !== true) ok[x.id] = x; });
          return Object.keys(ok).length ? ok : null;
        }, function () { return svcInstalled; });
        return Promise.all([luna("luna://com.webos.applicationManager/listLaunchPoints"), installed]).then(function (both) {
          var r = both[0], have = both[1];
          var list = [], marks = [], found = [], listed = {};
          (r.launchPoints || []).forEach(function (p) {
            // Apps the TV itself marks as hidden or switched off are left out.
            if (p.visible === false || p.hidden === true || p.disabled === true || p.removed === true) return;
            if (have && !have[p.id]) return;
            if (isSource({ id: p.id, name: p.title })) { found.push({ id: p.id, name: p.title }); return; }
            listed[p.id] = 1;
            var params = p.params || {};
            if (typeof params === "string") { try { params = JSON.parse(params); } catch (e) { params = {}; } }
            var link = "";
            Object.keys(params).forEach(function (k) { if (!link && typeof params[k] === "string" && /^https?:\/\//.test(params[k])) link = params[k]; });
            // The browser lists each bookmark as if it were an app. Those are gathered into one Bookmarks tile.
            if (p.id === "com.webos.app.browser" && (link || p.lptype === "bookmark" || /bookmark/i.test(String(p.launchPointId || "")))) {
              marks.push({ id: String(p.launchPointId || link), title: p.title, link: link, params: params, icons: pictures(p) });
              return;
            }
            var pics = pictures(p);
            list.push({ id: p.id, name: p.title, icon: pics[0] || "", alt: pics.slice(1), wide: false, color: p.iconColor || p.bgColor || "" });
          });
          // An app that is installed and meant to be seen, but that the TV's home screen list left out, is added too.
          if (have) Object.keys(have).forEach(function (id) {
            var x = have[id];
            if (listed[id] || !x || x.visible !== true || !x.title) return;
            if (isSource({ id: id, name: x.title })) { found.push({ id: id, name: x.title }); return; }
            var pic = x.icon ? (x.icon.charAt(0) === "/" || /^https?:/.test(x.icon) ? x.icon : (x.folderPath || "") + "/" + x.icon) : "";
            list.push({ id: id, name: x.title, icon: pic, alt: [], wide: false, color: x.iconColor || x.bgColor || "" });
          });
          bookmarks = marks;
          if (found.length) sources = found;
          return present(withBrowser(list.length ? clean(list) : clean(fallback())));
        }, function () { return present(withBrowser(clean(fallback()))); });
      },
      bookmarks: function () { return bookmarks; },
      // Open one bookmark exactly as the TV would: the browser, with what the TV stored for that bookmark.
      openBookmark: function (id) {
        var m = bookmarks.filter(function (x) { return x.id === id; })[0];
        if (!m) return;
        leaving();
        var params = {}, has = false;
        Object.keys(m.params || {}).forEach(function (k) { params[k] = m.params[k]; has = true; });
        if (m.link && !params.target) params.target = m.link;
        luna(APPS, has || m.link ? { id: "com.webos.app.browser", params: params } : { id: "com.webos.app.browser", launchPointId: m.id }, true).catch(noop);
      },
      // A tile could not load its picture: ask the TV for pictures another way (see below).
      picturesMissing: function () { askTvForPictures(); },
      helper: function () { return helperInfo; },
      launch: function (id) {
        leaving();
        return luna(APPS, { id: id }, true);
      },
      settings: function (panel) {
        leaving();
        if (panel === "developer") return luna(APPS, { id: "com.palmdts.devmode" }).catch(noop);
        var target = { network: "network", picture: "picture", sound: "sound", about: "general" }[panel];
        luna("luna://com.webos.applicationManager/launch",
          { id: "com.palm.app.settings", params: target ? { target: target } : {} }).catch(function () {});
      },
      inputs: function () {
        // The TV's own names for its inputs when it gave them, such as "HDMI 2 (PlayStation)".
        if (sources.length) return Promise.resolve(sources);
        return Promise.resolve([1, 2, 3, 4].map(function (n) { return { id: "com.webos.app.hdmi" + n, name: "HDMI " + n }; })
          .concat([{ id: "com.webos.app.livetv", name: "Live TV" }]));
      },
      openInput: function (id) { leaving(); luna(APPS, { id: id }).catch(noop); },
      openLink: function (url, appId) {
        leaving();
        return luna("luna://com.webos.applicationManager/launch", { id: appId, params: { contentTarget: url, target: url } }).then(function () { return true; });
      }
    };
    return api;
  }

  // ---------- Browser preview ----------
  function mock() {
    var names = ["Netflix", "YouTube", "Stremio", "Prime Video", "Disney+", "Spotify", "Plex", "Apple TV",
      "Browser", "HDMI 1", "HDMI 2", "Live TV", "Media Player", "Twitch", "Kodi", "VLC", "Jellyfin"];
    return {
      kind: "web",
      apps: function () {
        return Promise.resolve(clean(names.map(function (n) { return { id: "mock." + n.toLowerCase().replace(/\W+/g, ""), name: n }; })));
      },
      launch: function (id) {
        return id === "mock.kodi" ? Promise.reject(new Error("not installed")) : Promise.resolve();
      },
      settings: function () {},
      bookmarks: function () { return [{ id: "b1", title: "YouTube", link: "https://www.youtube.com/" }, { id: "b2", title: "Wikipedia", link: "https://en.wikipedia.org/" }]; },
      openBookmark: function () {},
      inputs: function () { return Promise.resolve([{ id: "h1", name: "HDMI 1" }, { id: "h2", name: "HDMI 2" }, { id: "h3", name: "HDMI 3" }]); },
      openInput: function () {},
      openLink: function () { return Promise.resolve(true); },
      appInfo: function () {},
      uninstall: function () {}
    };
  }

  var Bridge = window.WebOSServiceBridge || window.PalmServiceBridge;
  window.Host = window.OSakaHost ? android(window.OSakaHost) : Bridge ? webos(Bridge) : mock();
})();
