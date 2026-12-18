// Runs on the TV next to OSaka. Three jobs:
//  1. Whenever LG's own home screen shows up, put OSaka back in front.
//     (Pressing Home twice within three seconds leaves LG's home alone.)
//  2. Serve the phone remote: a small web page any phone on the Wi-Fi can open.
//  3. Hand OSaka the Developer Mode token so it can keep the session renewed.
var Service = require("webos-service");
var http = require("http"), fs = require("fs"), os = require("os"), path = require("path"), url = require("url");
var service = new Service("com.osaka.home.service");

var ME = "com.osaka.home", LG_HOME = "com.webos.app.home", PORT = 8686;
var st = { enabled: true, mode: "starting", link: "off", key: "", pin: "", front: "", lastReturn: 0, apps: [], dock: [], error: "" };
var keepAlive = null, sock = null, ptr = null, server = null, started = false, n = 0, waiting = {};
var tv = null, listeners = [];   // what OSaka last told us about itself, and OSaka pages listening for changes

function launch(id, params) {
  service.call("luna://com.webos.applicationManager/launch", { id: id, params: params || {} }, function () {});
}
function onFront(appId) {
  if (!appId || appId === st.front) return;
  st.front = appId;
  if (appId !== LG_HOME || !st.enabled) return;
  var now = Date.now();
  if (now - st.lastReturn < 3000) return;          // second press: the owner wants LG's home
  st.lastReturn = now;
  launch(ME);
}

// ---- watching which app is in front ----

// Way 1: ask webOS directly. Many TVs refuse this to sideloaded apps.
function watchDirect() {
  var sub = service.subscribe("luna://com.webos.applicationManager/getForegroundAppInfo", { subscribe: true });
  var answered = false;
  sub.on("response", function (m) {
    var p = m.payload || {};
    if (!answered) {
      answered = true;
      if (p.returnValue === false) return sub.cancel();
      st.mode = "direct";
    }
    onFront(p.appId);
  });
}

// Way 2, also used by the phone remote: the TV's own remote-control port, reached
// from inside the TV. The first time, the TV asks once whether OSaka may connect.
function ask(uri, payload, cb, type) {
  if (!sock || sock.readyState !== 1) return false;
  var id = "o" + (++n);
  if (cb) waiting[id] = cb;
  sock.send(JSON.stringify({ type: type || "request", id: id, uri: uri, payload: payload || {} }));
  return true;
}
function connect(plain) {
  var WebSocket;
  // Older LG models run a much older Node, which cannot load the current library, so an older copy is carried too.
  try { WebSocket = require("ws"); } catch (e) {
    try { WebSocket = require("ws-legacy"); } catch (e2) { st.link = "off"; st.error = "ws missing"; return; }
  }
  st.link = "pairing";
  waiting = {};
  sock = plain ? new WebSocket("ws://127.0.0.1:3000") : new WebSocket("wss://127.0.0.1:3001", { rejectUnauthorized: false });
  var opened = false, mine = sock;
  sock.on("open", function () {
    opened = true;
    var reg = { forcePairing: false, pairingType: "PROMPT", manifest: { manifestVersion: 1, appVersion: "1.0",
      permissions: ["LAUNCH", "READ_RUNNING_APPS", "READ_INSTALLED_APPS", "CONTROL_INPUT_TEXT", "CONTROL_MOUSE_AND_KEYBOARD",
        "CONTROL_AUDIO", "CONTROL_POWER", "CONTROL_INPUT_MEDIA_PLAYBACK"] } };
    if (st.key) reg["client-key"] = st.key;
    sock.send(JSON.stringify({ type: "register", id: "reg", payload: reg }));
  });
  sock.on("message", function (raw) {
    var m = {};
    try { m = JSON.parse(String(raw)); } catch (e) { return; }
    var p = m.payload || {};
    if (m.type === "registered") {
      st.key = p["client-key"] || st.key;
      st.link = "on";
      if (st.mode !== "direct") st.mode = "remote";
      ask("ssap://com.webos.applicationManager/getForegroundAppInfo", {}, function (r) { onFront(r.appId); }, "subscribe");
      ask("ssap://com.webos.applicationManager/listApps", {}, function (r) {
        if (r.apps) st.installed = r.apps.filter(function (a) { return a.visible !== false; }).map(function (a) { return a.id; });
      });
      ask("ssap://com.webos.applicationManager/listLaunchPoints", {}, function (r) {
        if (r.launchPoints) st.apps = r.launchPoints.map(function (a) { return { id: a.id, name: a.title, icon: a.largeIcon || a.icon || "" }; });
      });
      // The TV announces when it goes to sleep and when it wakes. On waking, put OSaka back in front.
      var power = "";
      ask("ssap://com.webos.service.tvpower/power/getPowerState", {}, function (r) {
        var now = String(r.state || "");
        if (now === "Active" && power && power !== "Active" && st.enabled) {
          setTimeout(function () { launch(ME); }, 2000);
          setTimeout(function () { if (st.front !== ME) launch(ME); }, 6500);
        }
        if (now) power = now;
      }, "subscribe");
      ask("ssap://com.webos.service.networkinput/getPointerInputSocket", {}, function (r) {
        if (!r.socketPath) return;
        ptr = new WebSocket(r.socketPath, { rejectUnauthorized: false });
        ptr.on("error", function () {});
        ptr.on("close", function () { ptr = null; });
      });
    } else if (m.type === "error" && m.id === "reg") st.error = String(m.error || "refused");
    else if (waiting[m.id]) waiting[m.id](p);
  });
  sock.on("error", function (e) { st.error = String(e && e.message || e); });
  sock.on("close", function () {
    if (sock === mine) sock = null;
    if (!opened && !plain) return connect(true);       // secure port closed: try the plain one
    st.link = "retrying";
    setTimeout(function () { if (!sock) connect(false); }, 8000);
  });
}

// ---- the phone remote ----

var BUTTONS = { UP: 1, DOWN: 1, LEFT: 1, RIGHT: 1, ENTER: 1, BACK: 1, MENU: 1, INFO: 1, EXIT: 1, MUTE: 1, VOLUMEUP: 1, VOLUMEDOWN: 1,
  CHANNELUP: 1, CHANNELDOWN: 1, PLAY: 1, PAUSE: 1, STOP: 1, REWIND: 1, FASTFORWARD: 1 };
function button(name) {
  if (!BUTTONS[name] || !ptr || ptr.readyState !== 1) return false;
  ptr.send("type:button\nname:" + name + "\n\n");
  return true;
}
function act(a, v) {
  if (a === "key") return button(v);
  if (a === "home") { launch(ME, { go: "home" }); return true; }
  if (a === "go" && /^(settings|apps|inputs)$/.test(v)) { launch(ME, { go: v }); return true; }
  if (a === "app" && st.dock.some(function (d) { return d.id === v; })) { launch(v); return true; }
  if (a === "text") return ask("ssap://com.webos.service.ime/insertText", { text: String(v).slice(0, 300), replace: 0 });
  if (a === "erase") return ask("ssap://com.webos.service.ime/deleteCharacters", { count: 1 });
  if (a === "enter") return ask("ssap://com.webos.service.ime/sendEnterKey");
  if (a === "off") return ask("ssap://system/turnOff");
  return false;
}
function address() {
  var nets = os.networkInterfaces(), ip = "";
  Object.keys(nets).forEach(function (k) {
    (nets[k] || []).forEach(function (i) { if (!ip && i.family === "IPv4" && !i.internal) ip = i.address; });
  });
  return ip ? "http://" + ip + ":" + PORT + "/#" + st.pin : "";
}
function file(res, name, type) {
  fs.readFile(path.join(__dirname, name), function (err, data) {
    res.writeHead(err ? 404 : 200, { "Content-Type": type, "Cache-Control": "no-cache" });
    res.end(err ? "" : data);
  });
}
function serve() {
  if (server) return;
  server = http.createServer(function (req, res) {
    var u = url.parse(req.url, true), q = u.query;
    res.setHeader("Access-Control-Allow-Origin", "*");
    if (u.pathname === "/") return file(res, "remote.html", "text/html; charset=utf-8");
    if (u.pathname === "/font.woff2") return file(res, "font.woff2", "font/woff2");
    if (u.pathname === "/pair") {
      // A phone on the home Wi-Fi asks to be the remote. No code to type: the TV says so on screen instead.
      res.writeHead(200, { "Content-Type": "application/json" });
      if (!st.pin) return res.end(JSON.stringify({ ok: false }));
      listeners.forEach(function (m) { try { m.respond({ returnValue: true, note: "A phone connected as your remote." }); } catch (e) {} });
      return res.end(JSON.stringify({ ok: true, pin: st.pin }));
    }
    if (u.pathname === "/app.png") return file(res, "app.png", "image/png");
    if (u.pathname === "/manifest.json") {
      res.writeHead(200, { "Content-Type": "application/manifest+json" });
      return res.end(JSON.stringify({ name: "OSaka", short_name: "OSaka", display: "standalone", orientation: "portrait",
        background_color: "#000000", theme_color: "#000000", start_url: "/#" + (q.k === st.pin ? st.pin : ""),
        icons: [{ src: "/app.png", sizes: "512x512", type: "image/png", purpose: "any maskable" }] }));
    }
    if (q.k !== st.pin) { res.writeHead(403); return res.end("{}"); }
    if (u.pathname === "/appicon") {
      // A picture file belonging to an installed app. Only picture files in the TV's app folders are served.
      var want = String(q.p || "");
      var okPath = /^\/(usr\/palm|media\/cryptofs|mnt\/lg|media\/developer|usr\/share)\/[^\0]*\.(png|jpg|jpeg|bmp)$/i.test(want) && want.indexOf("..") < 0;
      if (!okPath) { res.writeHead(404); return res.end(); }
      return fs.readFile(want, function (err, data) { res.writeHead(err ? 404 : 200, { "Cache-Control": "max-age=86400" }); res.end(err ? "" : data); });
    }
    if (u.pathname === "/icon") {
      var app = st.dock[+q.i];
      if (!app || !app.icon || app.icon.charAt(0) !== "/") { res.writeHead(404); return res.end(); }
      return fs.readFile(app.icon, function (err, data) { res.writeHead(err ? 404 : 200, { "Cache-Control": "max-age=86400" }); res.end(err ? "" : data); });
    }
    var out = { ok: true };
    if (u.pathname === "/do") out.ok = !!act(String(q.a || ""), String(q.v || ""));
    else if (u.pathname === "/tv") out.tv = tv;
    else if (u.pathname === "/set") {
      // A change made on the phone: pass it to OSaka on the TV, which applies it at once.
      var value = null;
      try { value = JSON.parse(String(q.value)); } catch (e) { out.ok = false; }
      if (out.ok && /^[a-zA-Z]{2,12}$/.test(String(q.key))) {
        if (!listeners.length) launch(ME);
        listeners.forEach(function (m) { try { m.respond({ returnValue: true, set: { key: String(q.key), value: value } }); } catch (e) {} });
        if (tv && tv.values) tv.values[q.key] = value;
      } else out.ok = false;
    }
    else if (u.pathname === "/state") {
      out.ready = !!ptr;
      out.dock = st.dock.map(function (d, i) { return { id: d.id, name: d.name, icon: d.icon && d.icon.charAt(0) === "/" ? "/icon?i=" + i + "&k=" + st.pin : "" }; });
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(out));
  });
  server.on("error", function (e) { st.error = "remote: " + e.message; server = null; });
  server.listen(PORT);
}

// ---- talking to OSaka itself ----

function devToken() {
  try { return fs.readFileSync("/var/luna/preferences/devmode_enabled", "utf8").trim(); } catch (e) { return ""; }
}
// LG removes sideloaded apps when the Developer Mode session runs out (about 40 days).
// Renew it from here a few times a day, and remember how long LG says is left.
var session = { left: "", ok: false, at: 0, checked: 0 };
function ask2(path, token, cb) {
  var body = "", done = false;
  function finish(text) { if (!done) { done = true; cb(text); } }
  try {
    var req = require("https").get({ host: "developer.lge.com", path: "/secure/" + path + ".dev?sessionToken=" + encodeURIComponent(token),
      rejectUnauthorized: false, headers: { "User-Agent": "Mozilla/5.0" } }, function (res) {
      res.on("data", function (d) { body += d; });
      res.on("end", function () { finish(body); });
    });
    req.on("error", function () { finish(""); });
    setTimeout(function () { try { req.abort(); } catch (e) {} finish(""); }, 20000);
  } catch (e) { finish(""); }
}
function renew() {
  var token = devToken();
  if (!token || Date.now() - session.at < 6 * 3600e3) return;
  session.at = Date.now();
  ask2("ResetDevModeSession", token, function () {
    ask2("CheckDevModeSession", token, function (text) {
      try {
        var j = JSON.parse(text);
        session.ok = j.result === "success";
        session.left = session.ok ? String(j.errorMsg || "") : "";
        session.checked = Date.now();
      } catch (e) { session.ok = false; session.at = Date.now() - 5.5 * 3600e3; }   // try again in half an hour
    });
  });
}

function status() {
  return { returnValue: true, mode: st.mode, link: st.link, enabled: st.enabled, key: st.key, pin: st.pin, front: st.front,
    apps: st.apps, installed: st.installed || [], session: session, listening: listeners.length, remote: address(), devToken: devToken(), error: st.error };
}
service.register("start", function (msg) {
  var p = msg.payload || {};
  if (typeof p.enabled === "boolean") st.enabled = p.enabled;
  if (p.key && !st.key) st.key = p.key;
  if (p.dock) st.dock = p.dock.map(function (d) {
    return { id: String(d.id), name: String(d.name), icon: String(d.icon || "").replace(/^file:\/\//, "") };
  });
  if (p.tv) tv = p.tv;
  renew();
  if (!st.pin) st.pin = /^[a-f0-9]{8}$/.test(p.pin || "") ? p.pin : Math.random().toString(16).slice(2, 10);
  if (!started) {
    started = true;
    // Without this webOS stops the service a few seconds after the last request.
    service.activityManager.create("osaka-watch", function (a) { keepAlive = a; });
    // Turning the TV on. With Quick Start+ the TV only sleeps, and this service sleeps with it.
    // A jump in the clock between two ticks means the TV has just woken, so OSaka is put back in front.
    var lastTick = Date.now();
    setInterval(function () {
      var now = Date.now(), gap = now - lastTick;
      lastTick = now;
      if (gap > 30000 && st.enabled) {
        st.woke = now;
        setTimeout(function () { launch(ME); }, 2500);
        setTimeout(function () { if (st.front !== ME) launch(ME); }, 7000);   // once more, in case the TV was still settling
      }
    }, 5000);
    watchDirect();
    connect(false);
    serve();
  }
  msg.respond(status());
});
// Sleep timer: lives here, not in the page, so it still fires while a film or another app is in front.
var napTimer = null;
service.register("sleep", function (msg) {
  var m = Number(msg.payload && msg.payload.minutes) || 0;
  clearTimeout(napTimer); napTimer = null;
  if (m > 0) napTimer = setTimeout(function () { napTimer = null; ask("ssap://system/turnOff"); }, Math.min(m, 240) * 60000);
  msg.respond({ returnValue: true, minutes: m });
});
service.register("status", function (msg) { msg.respond(status()); });
service.register("events", function (msg) {
  if (msg.isSubscription) listeners.push(msg);
  msg.respond({ returnValue: true, subscribed: true });
}, function (msg) {
  listeners = listeners.filter(function (m) { return m !== msg; });
});
