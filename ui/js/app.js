(function () {
  var $ = function (id) { return document.getElementById(id); };
  var body = document.body;
  var el = { cards: $("cards"), shelf: $("shelf"), backdrop: $("backdrop"), link: $("link"), dock: $("dock"), grid: $("grid"), top: $("top"), all: $("all"), picker: $("picker"),
    papers: $("papers"), code: $("code"), settings: $("settings"), rows: $("rows"), menu: $("menu"), toast: $("toast"),
    hint: $("hint"), time: $("time"), date: $("date"), clock: $("clock"), stage: $("stage") };

  // ---------- saved state ----------
  var store = { dock: null, hidden: [], dead: [], paper: "dusk", clock: "24", rest: 30, wall: 100, size: "regular", seen: 0, film: "light",
    long: "dim", homeBack: true, night: "auto", daily: "off", paperDay: "", fx: "", hShelf: "on", hTop: "names", hNames: "focus", hClock: "on", hCorner: "soft", hGlow: "on", locked: [], code: "", sortAll: "az", lStyle: "thin", lSize: "regular", lColor: "ink", lMove: "drift", lWall: "same", lDate: true, lWx: true, lMore: true, lMsg: "off", lText: "", big: "no", sound: "soft", order: "mine", uses: {}, sleepAt: 0, sleepPick: 0, wDate: true, wWeather: true, wForecast: true, wSun: true, unit: "c" };
  try { Object.assign(store, JSON.parse(localStorage.getItem("osaka") || "{}")); } catch (e) {}
  store.seen++;
  // Earlier versions hid an app if it was slow to open. Bring those back once.
  if (!store.v2) { store.dead = []; store.v2 = true; }
  if (!store.v3) { store.film = "light"; store.v3 = true; }
  function save() { try { localStorage.setItem("osaka", JSON.stringify(store)); } catch (e) {} }

  var apps = [];
  var zone = "dock";
  var at = { shelf: 0, dock: 0, top: 0, all: 0, picker: 0, settings: 0, menu: 0 };
  var moving = false, showHidden = false, menuItems = [], menuBack = "dock", paperBefore = null;
  var COLS = 6;

  function byId(id) { for (var i = 0; i < apps.length; i++) if (apps[i].id === id) return apps[i]; return null; }
  function usable(a) { return a && store.dead.indexOf(a.id) < 0; }
  function dockApps() {
    var list = store.dock.map(byId).filter(usable);
    if (store.order !== "used") return list;
    // Most used first: the row arranges itself around what is actually opened. Ties keep your own order.
    var u = store.uses || {};
    return list.map(function (a, i) { return [a, i]; })
      .sort(function (x, y) { return (u[y[0].id] || 0) - (u[x[0].id] || 0) || x[1] - y[1]; })
      .map(function (p) { return p[0]; });
  }
  function gridApps() {
    return apps.filter(function (a) {
      return usable(a) && (showHidden || store.hidden.indexOf(a.id) < 0);
    }).sort(function (a, b) {
      var u = store.uses || {};
      return (store.sortAll === "used" ? (u[b.id] || 0) - (u[a.id] || 0) : 0) || a.name.localeCompare(b.name);
    });
  }

  // ---------- tiles ----------
  var LOGOS = window.OSAKA_LOGOS || [];
  function logoFor(app) {
    var best = null;
    LOGOS.forEach(function (l) {
      if (new RegExp(l[0], "i").test(app.name) && (!best || l[0].length > best[0].length)) best = l;
    });
    return best;
  }
  // Used when the TV gives no artwork: a real brand mark if we know the app, else its initial.
  // A shelf of books: the Bookmarks folder.
  var BOOKS = '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">' +
    '<rect x="7" y="9" width="8.5" height="30" rx="1.8"/><path d="M7 16h8.5M7 32h8.5"/>' +
    '<rect x="18.5" y="14" width="8" height="25" rx="1.8"/><path d="M18.5 21h8"/>' +
    '<path d="M30.2 15.6l6.9-1.9a1.8 1.8 0 0 1 2.2 1.3l5.4 20.2a1.8 1.8 0 0 1-1.3 2.2l-6.9 1.9a1.8 1.8 0 0 1-2.2-1.3L28.9 17.8a1.8 1.8 0 0 1 1.3-2.2zM30.6 22.2l10.4-2.8"/>' +
    '<path d="M4 41.5h40"/></svg>';
  // Each tile carries its own colour, used for the soft glow behind it while it is in focus.
  var TINTS = {};
  try { TINTS = JSON.parse(localStorage.getItem("osaka.tint") || "{}"); } catch (e) {}
  var dot = null;
  function tint(t, c) { if (c) t.style.setProperty("--tint", c); }
  // Reads the strongest colour out of an app picture. Done once per app, on a 8 by 8 copy, then remembered.
  function learnTint(img, app, t) {
    img.addEventListener("load", function () {
      setTimeout(function () {
        try {
          if (!dot) { dot = document.createElement("canvas"); dot.width = dot.height = 8; }
          var g = dot.getContext("2d");
          g.clearRect(0, 0, 8, 8); g.drawImage(img, 0, 0, 8, 8);
          var d = g.getImageData(0, 0, 8, 8).data, best = -1, c = "";
          for (var i = 0; i < d.length; i += 4) {
            if (d[i + 3] < 200) continue;
            var mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]);
            var score = (mx - mn) / (mx || 1) * (0.3 + mx / 255);
            if (score > best) { best = score; c = "rgb(" + d[i] + "," + d[i + 1] + "," + d[i + 2] + ")"; }
          }
          if (best < 0.2) c = "none";                          // a grey picture keeps the plain glow
          TINTS[app.id] = c;
          localStorage.setItem("osaka.tint", JSON.stringify(TINTS));
          if (c !== "none") tint(t, c);
        } catch (e) {}
      }, 600);
    });
  }
  function mono(face, app) {
    face.textContent = "";
    if (app.id === "osaka:bookmarks") {
      face.style.background = "linear-gradient(150deg, #2a2f3b, #17191f)";
      face.innerHTML = BOOKS;
      face.className += " folder";
      return;
    }
    var l = logoFor(app);
    if (l) {
      var n = parseInt(l[1].slice(1), 16);
      var lum = ((n >> 16) * 299 + (n >> 8 & 255) * 587 + (n & 255) * 114) / 1000;
      face.style.background = lum < 30 ? "#1b1c20" : l[1];
      face.innerHTML = '<svg viewBox="0 0 24 24" fill="' + (lum > 165 ? "#111" : "#fff") + '"><path d="' + l[2] + '"/></svg>';
      return lum < 30 ? "" : l[1];
    }
    // No picture and no known logo: show the app's name on its own colour, so the tile still says what it is.
    var own = "";
    if (app.color && /^#[0-9a-f]{6}$/i.test(app.color)) face.style.background = own = app.color;
    else {
      // Its own quiet colour, always the same for the same name.
      var h = 0;
      for (var i = 0; i < app.name.length; i++) h = (h * 31 + app.name.charCodeAt(i)) % 360;
      face.style.background = "linear-gradient(150deg, hsl(" + h + ",30%,25%), hsl(" + (h + 28) % 360 + ",32%,13%))";
      own = "hsl(" + h + ",45%,48%)";
    }
    var m = document.createElement("span");
    m.className = "mono word";
    m.textContent = app.name;
    face.appendChild(m);
    return own;
  }
  function tile(app, pinned, lazy) {
    var t = document.createElement("div");
    t.className = "app";
    t.setAttribute("role", "listitem");
    var face = document.createElement("div");
    face.className = "face";
    if (app.icon) {
      // A square app picture sits on the app's own colour, the way the TV itself shows it.
      if (!app.wide && app.color && /^#[0-9a-f]{6}$/i.test(app.color)) face.style.background = app.color;
      var img = new Image();
      img.decoding = "async";
      if (lazy) img.loading = "lazy";
      if (!app.wide) img.className = "icon";
      // Try each place the picture might be. If none works, say so once, so the TV can be asked another way.
      var others = (app.alt || []).slice();
      img.onerror = function () {
        var next = others.shift();
        if (next) { img.src = next; return; }
        tint(t, mono(face, app));
        if (Host.picturesMissing) Host.picturesMissing();
      };
      var known = TINTS[app.id];
      if (known) { if (known !== "none") tint(t, known); }
      else if (!app.wide && app.color && /^#[0-9a-f]{6}$/i.test(app.color)) tint(t, app.color);
      else learnTint(img, app, t);
      img.src = app.icon;
      face.appendChild(img);
    } else tint(t, mono(face, app));
    var name = document.createElement("div");
    name.className = "name";
    name.textContent = app.name;
    t.appendChild(face);
    t.appendChild(name);
    if (pinned) { var p = document.createElement("i"); p.className = "pin"; t.appendChild(p); }
    if (store.hidden.indexOf(app.id) >= 0) t.classList.add("hidden-app");
    if (store.locked.indexOf(app.id) >= 0) { var lk = document.createElement("i"); lk.className = "lk"; lk.innerHTML = Icons.for("Lock screen"); t.appendChild(lk); }
    return t;
  }
  function fill(box, list, pinMarks) {
    box.textContent = "";
    list.forEach(function (a) { box.appendChild(tile(a, pinMarks && store.dock.indexOf(a.id) >= 0, pinMarks)); });
  }
  function renderDock() {
    var list = dockApps();
    fill(el.dock, list);
    el.hint.textContent = !list.length ? "Your row is empty. Press down, then hold OK on an app to add it."
      : Host.setup && !Host.setup.isHome() ? "OSaka is not the home screen yet. Open Settings to finish setting up."
      : store.seen <= 3 ? "Hold OK on an app for options." : "";
    at.dock = Math.min(at.dock, Math.max(0, list.length - 1));
    // Locked apps are left out of what the quick panel and the phone can open directly.
    if (Host.setLocked) Host.setLocked(store.code ? store.locked : []);
    if (Host.setDock) Host.setDock(list.filter(function (a) { return store.locked.indexOf(a.id) < 0; }));
  }
  function renderGrid() {
    fill(el.grid, gridApps(), true);
    $("allCount").textContent = el.grid.children.length || "";
    at.all = Math.min(at.all, Math.max(0, el.grid.children.length - 1));
  }

  // ---------- focus ----------
  function boxFor(z) {
    return { shelf: el.cards, link: el.link, dock: el.dock, top: el.top, all: el.grid, picker: el.papers, settings: el.rows, menu: el.menu, code: $("codeDots") }[z];
  }
  function items(z) {
    var kids = boxFor(z).children, out = [];
    for (var i = 0; i < kids.length; i++) if (!kids[i].classList.contains("title") && !kids[i].classList.contains("glide") && !kids[i].hidden) out.push(kids[i]);
    return out;
  }
  function slide(box, cur) {
    var g = box.querySelector(".glide");
    if (!cur) { if (g) g.style.opacity = "0"; return; }
    var fresh = !g;
    if (fresh) { g = document.createElement("div"); g.className = "glide"; box.appendChild(g); g.style.transition = "none"; }
    g.style.transform = "translate(" + cur.offsetLeft + "px," + cur.offsetTop + "px)";
    g.style.width = cur.offsetWidth + "px";
    g.style.height = cur.offsetHeight + "px";
    g.style.opacity = "1";
    if (fresh) { g.offsetWidth; g.style.transition = ""; }      // placed without sliding in from the corner
  }
  // Pages come in and go out with a short move, never a hard cut.
  function show(node) { clearTimeout(node._t); node.classList.remove("out"); node.hidden = false; }
  function leave(node) {
    if (node.hidden) return;
    node.classList.add("out");
    clearTimeout(node._t);
    node._t = setTimeout(function () { node.hidden = true; node.classList.remove("out"); }, 170);
  }
  function paint() {
    syncLockView();
    syncShelf();
    var old = document.querySelectorAll(".is-focused, .moving");
    for (var i = 0; i < old.length; i++) old[i].classList.remove("is-focused", "moving");
    var list = items(zone), cur = list[at[zone]];
    if (cur) {
      cur.classList.add("is-focused");
      if (moving) cur.classList.add("moving");
    }
    slide(el.top, zone === "top" ? cur : null);
    if (!el.settings.hidden) slide(el.rows, zone === "settings" ? cur : null);
    if (!el.menu.hidden) slide(el.menu, zone === "menu" ? cur : null);
    var d = items("dock")[at.dock];
    el.dock.style.transform = "translateX(" + -(d ? Math.max(0, d.offsetLeft - innerWidth * 0.62) : 0) + "px)";
    if (zone === "picker") paintPicker(cur);
    if (zone === "settings" && cur) {
      el.rows.style.transform = "translateY(" + -Math.max(0, cur.offsetTop - innerHeight * 0.55) + "px)";
      $("listDesc").textContent = listRows[at.settings] ? listRows[at.settings].desc || "" : "";
    }
    if (zone === "all" && cur) {
      el.grid.style.transform = "translateY(" + -Math.max(0, cur.offsetTop - cur.offsetHeight * 1.3) + "px)";
    }
  }
  function go(z) { zone = z; paint(); }

  // ---------- actions ----------
  var toastTimer = 0;
  function toast(msg) {
    el.toast.textContent = msg;
    show(el.toast);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { leave(el.toast); }, 3500);
  }
  // ---------- continue watching ----------
  var shelfItems = [], shelfOf = null;
  function provider() { return store.hShelf === "off" ? null : Shelves.forApp(dockApps()[at.dock]); }
  var shelfTimer = 0, shelfDue = false, shelfReady = false, shelfFlip = false;
  function syncShelf() {
    var p = zone === "dock" || zone === "shelf" ? provider() : null;
    var list = p ? p.items() : [];
    // The first time an app with a shelf is in focus, fetch its titles. They appear as soon as they arrive.
    if (p && p !== shelfOf) p.refresh().then(function (changed) { if (changed) paint(); });
    shelfOf = p;
    if (zone === "shelf" && !list.length) zone = "dock";
    if (list !== shelfItems && zone === "dock" && shelfReady && !shelfDue) {
      // Moving along the apps: the shelf is rebuilt a moment after you stop, never in the middle of the move.
      clearTimeout(shelfTimer);
      shelfTimer = setTimeout(function () { shelfDue = true; paint(); shelfDue = false; }, 320);
      body.classList.remove("watching"); Wallpapers.cover(false); cover(null);
      return;
    }
    el.shelf.hidden = !list.length;
    if (list !== shelfItems) {
      shelfReady = true;
      shelfFlip = !shelfFlip; el.shelf.className = shelfFlip ? "sa" : "sb";
      shelfItems = list; at.shelf = 0;
      $("shelfTitle").textContent = p ? p.title : "";
      while (el.cards.firstChild) el.cards.removeChild(el.cards.firstChild);
      // A shelf seen before is put back as it was: its pictures are already drawn, so nothing is redone.
      if (list._cards) list._cards.forEach(function (c) { c.classList.remove("is-focused"); el.cards.appendChild(c); });
      else { list._cards = []; list.forEach(function (it) {
        var c = document.createElement("div"); c.className = "card";
        var art = document.createElement("div"); art.className = "art";
        if (it.art) art.style.backgroundImage = 'url("' + it.art + '")';
        if (it.progress != null) {
          var bar = document.createElement("i"); bar.style.width = Math.round(it.progress * 100) + "%";
          var track = document.createElement("div"); track.className = "track"; track.appendChild(bar);
          art.appendChild(track);
        }
        var t = document.createElement("div"); t.className = "t"; t.textContent = it.title;
        var m = document.createElement("div"); m.className = "m"; m.textContent = [it.sub, it.left].filter(Boolean).join(", ");
        c.appendChild(art); c.appendChild(t); c.appendChild(m);
        el.cards.appendChild(c);
        list._cards.push(c);
      }); }
    }
    var cur = zone === "shelf" ? list[at.shelf] : null;
    body.classList.toggle("watching", !!cur);
    Wallpapers.cover(!!cur);
    cover(cur);
    var card = el.cards.children[at.shelf];
    el.cards.style.transform = "translateX(" + -(card && zone === "shelf" ? Math.max(0, card.offsetLeft - innerWidth * 0.55) : 0) + "px)";
  }
  // The cover behind the shelf. The small picture from the card is already loaded, so it is shown
  // at once on the spare layer and faded in over the old one. The sharp picture replaces it only if
  // you stay on a title for a moment, so moving quickly never waits on a download.
  var coverId = "", coverLayer = 0, coverTimer = 0;
  function cover(it) {
    var layers = el.backdrop.children;
    if (!it) {
      if (!coverId) return;
      coverId = ""; clearTimeout(coverTimer);
      layers[0].classList.remove("on"); layers[1].classList.remove("on");
      return;
    }
    if (it.id === coverId) return;
    coverId = it.id; clearTimeout(coverTimer);
    var prev = layers[coverLayer], next = layers[coverLayer ^= 1];
    next.style.backgroundImage = 'url("' + (it.art || it.big) + '")';
    next.classList.add("on"); prev.classList.remove("on");
    heroFlip = !heroFlip; $("hero").className = heroFlip ? "a" : "b";
    $("heroTitle").textContent = it.title;
    $("heroMeta").textContent = [it.sub, it.left, it.genres, it.rating ? "IMDb " + it.rating : ""].filter(Boolean).join(", ");
    $("heroDesc").textContent = it.desc || "";
    if (!it.big || it.big === it.art) return;
    coverTimer = setTimeout(function () {
      var img = new Image();
      img.decoding = "async";
      img.onload = function () {
        var show = function () { if (coverId === it.id) next.style.backgroundImage = 'url("' + it.big + '")'; };
        if (img.decode) img.decode().then(show, show); else show();
      };
      img.src = it.big;
    }, 500);
  }
  function openItem(it) {
    var app = dockApps()[at.dock];
    if (!it || !app) return;
    if (Host.kind === "web") return toast("Opens " + it.title + " in " + app.name + " on the TV.");
    if (it.mark && Host.openBookmark) return Host.openBookmark(it.id);
    Promise.resolve(it.link ? Host.openLink(it.link, app.id) : false).then(function (ok) { if (!ok) launch(app); }, function () { launch(app); });
  }
  function refreshShelves(force) {
    Shelves.stremio.refresh(force).then(function (changed) { if (changed) paint(); });
  }

  // ---------- connect an account with a code on your phone ----------
  var linkTimer = 0;
  function openLink() {
    Shelves.stremio.startLink().then(function (l) {
      $("linkTitle").textContent = "Connect Stremio";
      $("linkDesc").textContent = "Scan the code with your phone, or open the address shown and type the code. This page closes by itself when it is done.";
      $("linkQr").src = l.qr; $("linkCode").textContent = l.code; $("linkUrl").textContent = l.link.replace(/^https?:\/\//, "");
      el.settings.hidden = true; el.link.hidden = false; body.classList.remove("panel"); body.classList.add("page");
      zone = "link"; paint();
      var tries = 0;
      linkTimer = setInterval(function () {
        if (++tries > 100) return closeLink();
        Shelves.stremio.checkLink(l.code).then(function (ok) {
          if (!ok || zone !== "link") return;
          closeLink(); toast("Stremio is connected."); refreshShelves(true);
        });
      }, 3000);
    }, function () { toast("Could not reach Stremio. Check the TV's internet connection."); });
  }
  // The phone remote: a page served by the TV itself. Scan and it opens on the phone.
  function openRemote() {
    Host.remote().then(function (addr) {
      if (!addr) return toast(Host.kind === "android" ? "The phone remote is not switched on yet. Install OSaka once more from the phone app or the Mac." : "The phone remote is not ready yet. Choose Yes if the TV asks whether OSaka may connect, then try again.");
      var q = qrcode(0, "M"); q.addData(addr); q.make();
      $("linkTitle").textContent = "Phone remote";
      $("linkDesc").textContent = "Scan the code with your phone while it is on the same Wi-Fi, or type the letters below into the OSaka phone app. From the phone you can move around, type, and change the wallpaper and settings.";
      $("linkQr").src = q.createDataURL(8, 2);
      $("linkCode").textContent = Host.pin ? Host.pin() : "";
      $("linkUrl").textContent = addr.replace(/^https?:\/\//, "").replace(/#.*/, "");
      el.settings.hidden = true; el.link.hidden = false; body.classList.remove("panel"); body.classList.add("page");
      zone = "link"; paint();
    });
  }
  function closeLink() {
    clearInterval(linkTimer);
    el.link.hidden = true; el.settings.hidden = false; body.classList.remove("page"); body.classList.add("panel");
    renderList(); go("settings");
  }

  function openBookmarks() {
    openList("Bookmarks", function () {
      var list = Host.bookmarks ? Host.bookmarks() : [];
      if (!list.length) return [{ label: "No bookmarks yet", value: "", desc: "Bookmarks you save in the TV's web browser appear here.", act: function () {} }];
      return list.map(function (b) {
        var site = String(b.link || "").replace(/^https?:\/\/(www\.)?/, "").replace(/\/.*$/, "");
        return { label: b.title, value: site, desc: "Opens " + (b.link || b.title) + " in the TV's web browser.", act: function () { Host.openBookmark(b.id); } };
      });
    });
  }
  var goingTimer = 0;
  // ---------- app lock: four arrow presses ----------
  var codeBuf = "", codeMode = "", codeThen = null, codeFrom = "dock";
  var ARROWS = { u: "\u2191", d: "\u2193", l: "\u2190", r: "\u2192" };
  function paintCode(note) {
    var dots = $("codeDots").children;
    for (var i = 0; i < 4; i++) {
      dots[i].className = i < codeBuf.length ? "on" : "";
      dots[i].textContent = codeMode === "new" && i < codeBuf.length ? ARROWS[codeBuf.charAt(i)] : "";
    }
    if (note != null) $("codeNote").textContent = note;
  }
  function askCode(mode, title, then) {
    codeMode = mode; codeBuf = ""; codeThen = then;
    if (zone !== "code") codeFrom = zone;
    $("codeTitle").textContent = title;
    paintCode(mode === "new" ? "Press four arrows on the remote. Remember them: they open every locked app." : "Press your four arrows. Back cancels.");
    show(el.code);
    go("code");
  }
  function closeCode() { leave(el.code); go(codeFrom); if (zone === "settings") { renderList(); paint(); } }
  function codeKey(ch) {
    if (codeBuf.length >= 4) return;
    codeBuf += ch; paintCode();
    Sound.play("move");
    if (codeBuf.length < 4) return;
    var entered = codeBuf;
    setTimeout(function () {
      if (zone !== "code") return;
      if (codeMode === "new") { store.code = entered; save(); }
      else if (entered !== store.code) {
        codeBuf = ""; paintCode("Not the code. Try again, or press Back.");
        Sound.play("bump");
        var box = $("codeDots");
        if (box.animate) box.animate([{ transform: "translateX(0)" }, { transform: "translateX(-0.7vw)" }, { transform: "translateX(0.7vw)" }, { transform: "translateX(0)" }], { duration: 260 });
        return;
      }
      var t = codeThen; codeThen = null;
      Sound.play("ok");
      closeCode();
      if (t) t();
    }, mode4());
  }
  function mode4() { return codeMode === "new" ? 650 : 160; }   // a new code stays on screen a moment, to be read
  function lockApp(app, on) {
    store.locked = store.locked.filter(function (id) { return id !== app.id; });
    if (on) store.locked.push(app.id);
    save(); renderDock(); if (!el.all.hidden) renderGrid(); paint();
    toast(on ? app.name + " now needs your code to open." : app.name + " opens without a code again.");
  }
  function launch(app, unlocked) {
    if (!app) return;
    if (!unlocked && store.locked.indexOf(app.id) >= 0 && store.code) {
      return askCode("check", app.name + " is locked", function () { launch(app, true); });
    }
    if (app.id === "osaka:bookmarks") return openBookmarks();
    // The TV's own Settings app in the list opens OSaka's settings, which lead on to every TV setting.
    if (/^com\.android\.(tv\.)?settings$|^com\.palm\.app\.settings$/.test(app.id)) return openSettings();
    var pressed = document.querySelector(".app.is-focused");
    if (pressed) {
      pressed.classList.add("go"); setTimeout(function () { pressed.classList.remove("go"); }, 1200);
      // The home screen steps aside while the app starts, so the wait looks meant. It returns if the app never comes.
      body.classList.add("going");
      clearTimeout(goingTimer);
      goingTimer = setTimeout(function () { body.classList.remove("going"); }, Host.kind === "web" ? 1300 : 3000);
    }
    store.uses = store.uses || {};
    store.uses[app.id] = (store.uses[app.id] || 0) + 1;
    save();
    Host.launch(app.id).catch(function () {
      if (Host.kind !== "android") { store.dead.push(app.id); save(); renderDock(); if (!el.all.hidden) renderGrid(); paint(); }
      toast(app.name + " did not open, so it was hidden. Restore it in Settings.");
    });
  }
  function openAll() { at.all = 0; el.all.classList.add("fresh"); setTimeout(function () { el.all.classList.remove("fresh"); }, 700); show(el.all); body.classList.add("page"); renderGrid(); go("all"); }
  function closeAll() { leave(el.all); body.classList.remove("page"); showHidden = false; go("dock"); }

  // The wallpaper picker: one row of pictures, grouped. Left and right browse, up and down jump a group.
  function paperGroup(w) { return w.group || (w.id === "photos" || w.id === "tv" ? "Yours" : w.id === "black" ? "Plain" : "Live"); }
  function paperNote(w) {
    if (w.film) return Host.film && !Host.film.has(w.id) ? "4K, " + w.mb + " MB" : "4K";
    return "";
  }
  function openPicker() {
    paperBefore = store.paper;
    el.papers.textContent = "";
    var group = "";
    Wallpapers.list.forEach(function (w, i) {
      var p = document.createElement("div");
      p.className = "paper";
      if (paperGroup(w) !== group) { group = paperGroup(w); if (i) p.className += " first"; }
      var thumb = document.createElement("div");
      thumb.className = "thumb";
      if (w.thumb) thumb.style.backgroundImage = 'url("' + w.thumb + '")';
      else if (w.tint) thumb.style.backgroundImage = "linear-gradient(135deg, " + w.tint[0] + ", #050506 55%, " + w.tint[1] + ")";
      else if (w.id === "drift") thumb.className += " stars";
      var name = document.createElement("div");
      name.className = "pname"; name.textContent = w.name;
      p.appendChild(thumb); p.appendChild(name);
      el.papers.appendChild(p);
      if (w.id === store.paper) at.picker = i;
    });
    show(el.picker);
    body.classList.add("picking");
    go("picker");
  }
  function paintPicker(cur) {
    var w = Wallpapers.list[at.picker];
    if (!w || !cur) return;
    var same = Wallpapers.list.filter(function (x) { return paperGroup(x) === paperGroup(w); });
    $("pickGroup").textContent = paperGroup(w);
    $("pickCount").textContent = (same.indexOf(w) + 1) + " of " + same.length;
    $("pickNote").textContent = paperNote(w);
    el.papers.style.transform = "translateX(" + -Math.max(0, cur.offsetLeft - innerWidth * 0.36) + "px)";
  }
  function closePicker(keep) {
    // Choosing a film starts it for real now. Leaving without choosing puts the old one back.
    store.paper = Wallpapers.set(keep ? Wallpapers.list[at.picker].id : paperBefore).id;
    save(); publish();
    leave(el.picker);
    body.classList.remove("picking");
    go("top");
  }

  // ---------- settings and inputs: one list page ----------
  var listRows = [], listFn = null, listStack = [], listFrom = "top";
  // At night the wallpaper is held back, however bright it is set for the day.
  function nightNow() {
    var d = new Date(), h = d.getHours() + d.getMinutes() / 60;
    return store.night === "auto" && (h >= 22.5 || h < 6.5);
  }
  function applyNight() {
    var night = nightNow();
    document.documentElement.style.setProperty("--wall", (night ? Math.min(store.wall, 55) : store.wall) / 100);
    body.classList.toggle("night", night);
    Sound.set(store.sound, night);
  }
  // Sleep timer: turns the TV off later, whatever app is on by then.
  var SLEEP = [0, 15, 30, 60, 90, 120];
  function sleepLeft() { return store.sleepAt > Date.now() ? Math.ceil((store.sleepAt - Date.now()) / 60000) : 0; }
  function sleepStep(d) {
    store.sleepPick = (((sleepLeft() ? store.sleepPick : 0) + d) % SLEEP.length + SLEEP.length) % SLEEP.length;
    var m = SLEEP[store.sleepPick];
    store.sleepAt = m ? Date.now() + m * 60000 : 0;
    if (Host.sleep) Host.sleep(m);
    clock(true);
  }
  function apply() {
    var root = document.documentElement.style;
    if (Host.kind === "webos") { Host.homeReturns = store.homeBack; Host.syncWatcher(); }
    Wallpapers.quality(store.film);
    applyNight();
    body.classList.toggle("bigclock", store.big === "yes");
    root.setProperty("--dimto", { dim: 0.55, full: 1, black: 0 }[store.long]);
    applyLock();
    applyHome();
    root.setProperty("--tile", store.size === "large" ? "17.6vw" : "14.1vw");
    el.time.style.display = store.clock === "off" ? "none" : "";
    clock(true);
    widgets();
    publish();
  }
  // Everything the phone can see and change. Same choices as the Settings page.
  function fields() {
    return [["hShelf", "Home: suggestions shelf", H_SHELF], ["hTop", "Home: top buttons", H_TOP], ["hNames", "Home: app names", H_NAMES],
      ["hClock", "Home: clock", H_CLOCK], ["hCorner", "Home: corners", H_CORNER], ["hGlow", "Home: glow", H_GLOW], ["fx", "Home: effects", [["full", "Full"], ["light", "Light"]]],
      ["unlockAll", "App locks", [["no", "Keep"], ["yes", "Remove all locks and the code"]]],
      ["lStyle", "Lock screen: style", L_STYLE], ["lSize", "Lock screen: size", L_SIZE],
      ["lColor", "Lock screen: colour", L_COLOR.map(function (o) { return [o[0], o[1]]; })], ["lMove", "Lock screen: position", L_MOVE],
      ["lWall", "Lock screen: wallpaper", L_WALL], ["lDate", "Lock screen: date", ONOFF2], ["lWx", "Lock screen: weather", ONOFF2],
      ["lMore", "Lock screen: forecast and sun", ONOFF2], ["lMsg", "Lock screen: message", L_MSG], ["lText", "Lock screen: your own text", [], true],
      ["daily", "Change wallpaper", [["off", "Never"], ["day", "Every day"]]],
      ["big", "Clock size", [["no", "Regular"], ["yes", "Large"]]],
      ["night", "Night dimming", [["auto", "Automatic"], ["off", "Off"]]],
      ["order", "App row order", [["mine", "My order"], ["used", "Most used first"]]],
      ["wall", "Wallpaper brightness", [[100, "Full"], [75, "Soft"], [50, "Low"]]],
      ["size", "App size", [["regular", "Regular"], ["large", "Large"]]],
      ["clock", "Clock", [["24", "24-hour"], ["12", "12-hour"], ["off", "Hidden"]]],
      ["rest", "Rest the screen after", REST],
      ["sound", "Sounds", [["soft", "Soft"], ["full", "Clear"], ["off", "Off"]]],
      ["long", "When left on for long", [["dim", "Dim gently"], ["full", "Stay bright"], ["black", "Go black"]]],
      ["wDate", "Date", ONOFF], ["wWeather", "Weather", ONOFF], ["wForecast", "Forecast", ONOFF],
      ["wSun", "Sunrise and sunset", ONOFF], ["unit", "Temperature", [["c", "Celsius"], ["f", "Fahrenheit"]]]];
  }
  function publish() {
    if (!Host.publish) return;
    var values = { paper: store.paper };
    var list = fields().map(function (f) { values[f[0]] = f[0] === "unlockAll" ? "no" : store[f[0]]; return { key: f[0], label: f[1], options: f[2], text: !!f[3] }; });
    Host.publish({ version: VERSION, values: values, fields: list,
      papers: Wallpapers.list.map(function (w) { return { id: w.id, name: w.name, tint: w.tint || null, group: w.group || "" }; }) });
  }
  if (Host.publish) Host.onSet = function (key, value) {
    if (key === "paper") store.paper = Wallpapers.set(String(value)).id;
    else if (key === "unlockAll") { if (value === "yes") { store.locked = []; store.code = ""; renderDock(); } }
    else if (key === "lText") { store.lText = String(value).replace(/\s+/g, " ").trim().slice(0, 60); store.lMsg = store.lText ? "custom" : "off"; }
    else {
      if (value === "true") value = true; else if (value === "false") value = false;
      var f = fields().filter(function (x) { return x[0] === key; })[0];
      if (!f || !f[2].some(function (o) { return o[0] === value; })) return;
      store[key] = value;
    }
    save(); apply(); wake();
    if (zone === "settings") { renderList(); paint(); }
  };
  function cycle(label, key, options, desc) {
    var i = 0;
    options.forEach(function (o, k) { if (o[0] === store[key]) i = k; });
    function to(d) { store[key] = options[(i + d + options.length) % options.length][0]; apply(); }
    return { label: label, value: options[i][1], desc: desc, choice: true, step: to, act: function () { to(1); } };
  }
  var VERSION = String((window.OSAKA_CONFIG || {}).version || "");
  function versionText() {
    var v = VERSION;
    return v.length === 12 ? v.slice(6, 8) + "." + v.slice(4, 6) + "." + v.slice(0, 4) + ", " + v.slice(8, 10) + ":" + v.slice(10) : "Unknown";
  }
  var ONOFF = [[true, "On"], [false, "Off"]];
  var FILM = [["light", "Light"], ["hd", "HD"], ["uhd", "4K"]];
  // An OLED TV never gets the option to leave the app row on screen forever.
  var REST = [[30, "30 seconds"], [120, "2 minutes"], Host.kind === "webos" ? [300, "5 minutes"] : [0, "Never"]];
  if (Host.kind === "webos" && !store.rest) store.rest = 30;
  function wxPlace() { var d = Weather.data(); return d && d.place ? d.place : ""; }
  function tv(label, panel, desc) {
    return { label: label, value: "", desc: desc, act: function () {
      Host.settings(panel);
      if (Host.kind === "web") toast("This opens on the TV.");
    } };
  }
  // A fresh wallpaper each day, staying within the same kind, and only from what is already on the TV.
  function dailyPaper() {
    if (store.daily !== "day" || zone === "picker") return;
    var today = new Date().toDateString();
    if (store.paperDay === today) return;
    var first = !store.paperDay;
    store.paperDay = today;
    var L = Wallpapers.list, cur = L.filter(function (w) { return w.id === store.paper; })[0];
    if (!first && cur && !/^(black|tv|photos)$/.test(cur.id)) {
      var g = paperGroup(cur);
      var pool = L.filter(function (w) {
        return paperGroup(w) === g && !/^(black|tv|photos)$/.test(w.id) && (!w.film || !Host.film || w.id === cur.id || Host.film.has(w.id));
      });
      var k = 0;
      pool.forEach(function (w, i) { if (w.id === cur.id) k = i; });
      if (pool.length > 1) { store.paper = Wallpapers.set(pool[(k + 1) % pool.length].id).id; publish(); }
    }
    save();
  }
  function nextPaper(d) {
    var list = Wallpapers.list, k = 0;
    list.forEach(function (w, i) { if (w.id === store.paper) k = i; });
    store.paper = Wallpapers.set(list[(k + d + list.length) % list.length].id).id;
    publish();
  }
  // ---------- home screen layout ----------
  var H_SHELF = [["on", "Shown"], ["off", "Hidden"]], H_TOP = [["names", "Icons and names"], ["icons", "Icons only"]];
  var H_NAMES = [["focus", "Under the app in focus"], ["all", "Under every app"], ["none", "Never"]];
  var H_CLOCK = [["on", "Shown"], ["off", "Hidden"]], H_CORNER = [["soft", "Soft"], ["round", "Round"], ["sharp", "Sharp"]];
  var H_GLOW = [["on", "On"], ["off", "Off"]];
  function applyHome() {
    if (!store.fx) store.fx = Host.kind === "android" ? "light" : "full";
    body.classList.toggle("lite", store.fx === "light");
    body.classList.toggle("h-icons", store.hTop === "icons");
    body.classList.toggle("h-names-all", store.hNames === "all");
    body.classList.toggle("h-names-none", store.hNames === "none");
    body.classList.toggle("h-noclock", store.hClock === "off");
    body.classList.toggle("h-noglow", store.hGlow === "off");
    document.documentElement.style.setProperty("--r", { soft: "1.3vw", round: "2.3vw", sharp: "0.4vw" }[store.hCorner] || "1.3vw");
  }
  function homePage() {
    return [
      { head: "Layout" },
      cycle("Suggestions shelf", "hShelf", H_SHELF, "The row of films and series above your apps, such as what you were watching or what is popular. Hidden leaves only the wallpaper and your apps."),
      cycle("Top buttons", "hTop", H_TOP, "Inputs, Wallpaper and Settings at the top right, with or without their names."),
      cycle("Clock", "hClock", H_CLOCK, "The clock on the home screen. Hidden still shows it on the lock screen."),
      cycle("Clock size", "big", [["no", "Regular"], ["yes", "Large"]], "Large makes the time readable from across the room."),
      { head: "Apps" },
      cycle("App names", "hNames", H_NAMES, "Where the name of an app is written under its tile."),
      cycle("App size", "size", [["regular", "Regular"], ["large", "Large"]], "How big the apps in your row are."),
      cycle("Corners", "hCorner", H_CORNER, "How rounded the app tiles and film covers are."),
      cycle("Effects", "fx", [["full", "Full"], ["light", "Light"]], "Light keeps the movement and drops the fades and shadows, for the smoothest feel on a small TV chip."),
      cycle("Glow behind the app in focus", "hGlow", H_GLOW, "The soft light in the app's own colour. Off is the lightest for the TV to draw."),
      cycle("App row order", "order", [["mine", "My order"], ["used", "Most used first"]], "Most used first lets the row arrange itself: the apps you open most move to the front."),
      cycle("All apps order", "sortAll", [["az", "A to Z"], ["used", "Most used first"]], "How the All apps page is sorted.")
    ];
  }
  // ---------- lock screen ----------
  var L_STYLE = [["thin", "Classic"], ["bold", "Bold"], ["stack", "Stacked"], ["line", "Outline"], ["dial", "Analog"]];
  var L_SIZE = [["small", "Small"], ["regular", "Regular"], ["large", "Large"], ["huge", "Huge"]];
  var L_COLOR = [["ink", "Warm white", "#f1ece3"], ["amber", "Amber", "#f2c078"], ["rose", "Rose", "#eeb0a8"], ["sky", "Sky", "#a9c8ee"],
    ["mint", "Mint", "#a8dcc4"], ["ember", "Ember", "#d8553a"], ["grey", "Quiet grey", "#8d8a85"]];
  var L_MOVE = [["drift", "Drifting"], ["tl", "Top left"], ["c", "Centre"], ["bl", "Bottom left"], ["br", "Bottom right"]];
  var L_WALL = [["same", "As on home"], ["soft", "Softer"], ["dark", "Dark"], ["black", "Black"]];
  var L_MSG = [["off", "Off"], ["greet", "Greeting"], ["custom", "Your own text"]];
  var L_SCALE = { small: 1, regular: 1.3, large: 1.7, huge: 2.2 }, L_DIM = { same: 1, soft: 0.6, dark: 0.3, black: 0 };
  var L_SPOT = { tl: [0, 0], c: [0.5, 0.5], bl: [0, 1], br: [1, 1] };
  var ONOFF2 = [[true, "On"], [false, "Off"]];
  function nameOf(list, v) { var n = ""; list.forEach(function (o) { if (o[0] === v) n = o[1]; }); return n; }
  function lockName() { return nameOf(L_STYLE, store.lStyle) + ", " + nameOf(L_COLOR, store.lColor).toLowerCase(); }
  function lockMsg() {
    if (store.lMsg === "custom") return store.lText || "";
    if (store.lMsg !== "greet") return "";
    var h = new Date().getHours();
    return h < 5 ? "Good night" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : h < 22 ? "Good evening" : "Good night";
  }
  function applyLock() {
    var root = document.documentElement.style, color = "#f1ece3";
    L_COLOR.forEach(function (o) { if (o[0] === store.lColor) color = o[2]; });
    root.setProperty("--lock", color);
    var wall = L_DIM[store.lWall]; if (wall == null) wall = 1;
    var dimto = parseFloat(root.getPropertyValue("--dimto")); if (isNaN(dimto)) dimto = 0.55;
    root.setProperty("--lockwall", wall);
    root.setProperty("--lockdim", Math.min(wall, dimto));
    ["bold", "stack", "line", "dial"].forEach(function (k) { body.classList.toggle("lk-" + k, store.lStyle === k); });
    body.classList.toggle("lk-c", store.lMove === "c");
    body.classList.toggle("l-nodate", !store.lDate);
    body.classList.toggle("l-nowx", !store.lWx);
    body.classList.toggle("l-nomore", !store.lMore);
    SCALE = L_SCALE[store.lSize] || 1.3;
    if (lockView) lockScale();
    $("lmsg").textContent = lockMsg();
  }
  var forceRest = false, lockView = false;
  // While the Lock screen page is open, the left half shows the lock screen itself, changing as you choose.
  function lockScale() { el.clock.style.transform = "translate(0," + innerWidth * 0.02 + "px) scale(" + (SCALE * 0.62).toFixed(3) + ")"; }
  function syncLockView() {
    var on = zone === "settings" && listFn === lockPage && !el.settings.hidden;
    if (on === lockView) return;
    lockView = on;
    body.classList.toggle("lockview", on);
    if (on) {
      body.classList.add("rest");
      el.clock.style.transition = "transform 0.45s cubic-bezier(0.22, 0.8, 0.24, 1), opacity 0.4s linear";
      lockScale();
    } else if (!restAt) {
      body.classList.remove("rest");
      el.clock.style.transform = "";
    }
  }
  function lockPage() {
    return [
      { label: "Full screen preview", value: "", desc: "The left side already shows your lock screen as you change it. This shows it on the whole screen. Press any button to come back.", act: function () {
        for (var i = 0; i < 8 && zone !== "dock"; i++) back();
        forceRest = true;
      } },
      { head: "Clock" },
      cycle("Style", "lStyle", L_STYLE, "Classic is thin and calm. Bold reads from far away. Stacked puts the hours above the minutes. Outline lights the fewest pixels, the kindest to an OLED. Analog is a clock face with hands."),
      cycle("Size", "lSize", L_SIZE, "How big the clock is while the screen rests."),
      cycle("Colour", "lColor", L_COLOR, "The colour of the time. Ember and quiet grey are the easiest on the eyes in a dark room."),
      cycle("Position", "lMove", L_MOVE, "Drifting glides the clock slowly around the whole screen, the safest for an OLED. A fixed place still wanders a little within its corner, for the same reason."),
      { head: "Shown with the clock" },
      cycle("Date", "lDate", ONOFF2, "The day and date under the time."),
      cycle("Weather", "lWx", ONOFF2, "The temperature and conditions next to the date."),
      cycle("Forecast and sun", "lMore", ONOFF2, "The next days and the sunrise and sunset times. They follow the switches under Clock and widgets."),
      cycle("Message", "lMsg", L_MSG, store.lMsg === "custom"
        ? (store.lText ? "Showing: " + store.lText + ". Change the text in the OSaka phone app, on the TV tab." : "Type your text in the OSaka phone app, on the TV tab.")
        : "A line under the clock. Greeting follows the time of day. Your own text is typed in the OSaka phone app."),
      { head: "Screen" },
      cycle("Wallpaper", "lWall", L_WALL, "How bright the wallpaper stays behind the lock screen. Black leaves only the clock lit."),
      cycle("Rest the screen after", "rest", REST, "When the remote is left alone, your apps fade away so nothing sits still on the panel."),
      cycle("When left on for long", "long", [["dim", "Dim gently"], ["full", "Stay bright"], ["black", "Go black"]], "What the wallpaper does after 20 minutes without the remote. Dimming keeps it moving and visible while easing the load on the panel.")
    ];
  }
  function settingsPage() {
    var n = store.hidden.length + store.dead.length;
    var paper = Wallpapers.list.filter(function (w) { return w.id === store.paper; })[0];
    var rows = [];
    if (Host.setup) {
      var home = Host.setup.isHome(), keys = Host.keys.ready();
      if (!home || !keys) rows.push({ head: "Finish setting up" });
      if (!home) rows.push({ label: "Make OSaka the home screen", value: "", desc: "Opens the TV's home app setting. Choose OSaka there, and the Home button will open it from then on.", act: function () { Host.setup.open("home"); } });
      if (!keys) rows.push({ label: "Switch on remote buttons and phone remote", value: "", desc: "Opens the TV's accessibility settings. Turn on OSaka remote buttons there. This is what lets OSaka hear the remote's extra buttons and talk to your phone.", act: function () { Host.setup.open("keys"); } });
    }
    var left = sleepLeft();
    rows = rows.concat([
      { head: "Now" },
      { label: "Sleep timer", value: left ? "Off in " + left + " min" : "Off", choice: true, step: sleepStep, act: function () { sleepStep(1); },
        desc: "Turns the TV off after a while, even if you have moved on to a film or another app by then. Left and right set the time." },
      { head: "Look" },
      { label: "Wallpaper", value: paper ? (paper.group ? paper.group + ": " : "") + paper.name : "", desc: "Press OK to browse every wallpaper. Each one plays live across the whole screen as you move through them.",
        act: function () { for (var i = 0; i < 6 && zone === "settings"; i++) closeList(); openPicker(); } },
      Host.tvWallpaper ? { label: "Choose TV wallpaper", value: "", desc: "Opens the TV's wallpaper picker, where wallpaper apps you have installed appear. Then pick TV wallpaper above to show it here.",
        act: function () { if (!Host.pickWallpaper()) toast("This TV has no wallpaper picker. Open your wallpaper app instead."); } } : null,
      cycle("Change wallpaper", "daily", [["off", "Never"], ["day", "Every day"]], "Every day moves on to the next wallpaper of the same kind, so fireplaces stay fireplaces. Only wallpapers already on the TV are used, so nothing is downloaded for it."),
      cycle("Night dimming", "night", [["auto", "Automatic"], ["off", "Off"]], "Between 22:30 and 06:30 the wallpaper is held at a low brightness, easier on the eyes in a dark room. In the morning it returns to your own setting."),
      cycle("Wallpaper brightness", "wall", [[100, "Full"], [75, "Soft"], [50, "Low"]], "Lower brightness is easier on the eyes at night and gentler on an OLED panel."),
      cycle("Clock", "clock", [["24", "24-hour"], ["12", "12-hour"], ["off", "Hidden"]], "How the time is shown on the home screen."),
      { label: "Home screen", value: "", desc: "How the home screen is laid out: the suggestions shelf, the top buttons, app names, corners, sizes and the order of your apps.",
        act: function () { pushList("Home screen", homePage); } },
      { label: "Lock screen", value: lockName(), desc: "What the screen shows when the remote is left alone: the clock's style, size, colour and place, what sits beside it, and how dark the wallpaper goes.",
        act: function () { pushList("Lock screen", lockPage); } },
      cycle("Sounds", "sound", [["soft", "Soft"], ["full", "Clear"], ["off", "Off"]], "Small sounds as you move, open and go back. They are quieter at night when night dimming is on."),
      { label: "App lock code", value: store.code ? (store.locked.length ? store.locked.length + " locked" : "Set") : "Not set",
        desc: "Hold OK on any app and choose Lock with a code: it then asks for four arrow presses before it opens. Press OK here to set or change the code. If it is ever forgotten, the OSaka phone app can remove all locks.",
        act: function () {
          var fresh = function () { askCode("new", store.code ? "Choose a new code" : "Choose a code", null); };
          if (store.code) askCode("check", "Enter the current code", fresh); else fresh();
        } },
      { label: "Hidden apps", value: n ? n + " hidden" : "None", desc: "Press OK to bring back every app you have hidden.",
        act: function () { store.hidden = []; store.dead = []; renderDock(); } },
      { head: "Clock and widgets" },
      cycle("Date", "wDate", ONOFF, "Shows the day and date under the clock."),
      cycle("Weather", "wWeather", ONOFF, "Shows the temperature and conditions next to the date" + (wxPlace() ? ", for " + wxPlace() + "." : ".")),
      cycle("Forecast", "wForecast", ONOFF, "Adds the next three days when the screen is resting."),
      cycle("Sunrise and sunset", "wSun", ONOFF, "Adds the next sunrise or sunset when the screen is resting."),
      cycle("Temperature", "unit", [["c", "Celsius"], ["f", "Fahrenheit"]], "The unit used for weather."),
      Host.keys ? { head: "Remote" } : null,
      Host.keys ? { label: "Remote buttons", value: "", desc: "Decide what the extra buttons on your remote do: open OSaka's settings, an app of your choice, and so on.",
        act: function () { pushList("Remote buttons", keysPage); } } : null,
      { head: "Accounts" },
      Shelves.stremio.connected()
        ? { label: "Stremio", value: "Connected", desc: "Shows what you were watching when Stremio is selected. Press OK to disconnect.",
            act: function () { Shelves.stremio.signOut(); } }
        : { label: "Stremio", value: "Not connected", desc: "Connect to see what you were watching, right on the home screen. You sign in on your phone with a code.",
            act: openLink },
      { head: "TV" },
    ]);
    if (Host.remote) rows.push({ label: "Phone remote", value: "", desc: "Use your phone as the remote. Its Home and Settings buttons always open OSaka, and you can type with the phone's keyboard.", act: openRemote });
    if (Host.session) {
      var se = Host.session(), hours = se && se.ok ? parseInt(se.left, 10) : NaN;
      rows.push({ label: "Stay installed", value: isNaN(hours) ? "Not confirmed yet" : hours >= 48 ? Math.floor(hours / 24) + " days left" : hours + " hours left",
        desc: "LG removes apps like OSaka when its Developer Mode session runs out, about every 40 days. OSaka renews the session by itself several times a day while the TV is online. If this ever drops below a week, open the Developer Mode app on the TV and press Extend.",
        act: function () {} });
    }
    if (Host.kind === "webos") rows.push(cycle("Home button returns to OSaka", "homeBack", ONOFF,
      "Whenever LG's home would appear, after pressing Home or leaving an app, you land here instead. OSaka also comes back when the TV is turned on, as long as Quick Start+ is on in the TV's settings. Press Home twice quickly to reach LG's home."));
    rows.push(
      tv("Network", "network", "Wi-Fi and wired connection."),
      tv("Picture", "picture", "Picture mode, brightness, HDR and resolution."),
      tv("Sound", "sound", "Speakers, audio output and volume behaviour."));
    if (Host.kind !== "web") rows.push(tv(Host.kind === "webos" ? "Developer Mode" : "Developer options", "developer",
      Host.kind === "webos" ? "Opens LG's Developer Mode app. This is where the session that keeps OSaka installed can be extended by hand, and where Key Server is switched on."
        : "Opens the TV's developer options, where USB debugging is switched on."));
    if (Host.helper) {
      var hp = Host.helper();
      rows.push({ label: "Helper status", value: !hp ? "Not running" : hp.mode === "direct" || hp.mode === "remote" ? "Running" : hp.link === "pairing" ? "Waiting for Yes on the TV" : "Running, not connected",
        desc: "OSaka's helper brings you back from LG's home and runs the phone remote. " + (!hp ? "It has not answered. Open OSaka again, or reinstall it." : hp.error ? "Last message from it: " + hp.error + "." : "It is working."),
        act: function () { if (Host.syncWatcher) Host.syncWatcher(); } });
    }
    if (Host.kind !== "webos") rows.push(
      tv("Remotes and Bluetooth", "bluetooth", "Pair remotes, controllers and headphones."),
      tv("Apps", "apps", "See every installed app, clear its data or remove it."),
      tv("Storage", "storage", "What is using space on the TV."),
      tv("Date and time", "date", "Time zone and clock."),
      tv("Accessibility", "accessibility", "Captions, text size and spoken feedback."));
    rows.push({ label: "OSaka version", value: versionText(), desc: "The version of OSaka on this TV. The phone app compares it with its own copy and offers an update when the TV is behind.", act: function () {} },
      tv("About", "about", "Model, software version and updates."),
      tv("All TV settings", "all", "Everything else, in the TV's own settings."));
    return rows;
  }
  function renderList() {
    var rows = listFn();
    rows = rows.filter(Boolean);
    listRows = rows.filter(function (r) { return !r.head; });
    el.rows.textContent = "";
    rows.forEach(function (r) {
      var row = document.createElement("div");
      if (r.head) { row.className = "title"; row.textContent = r.head; }
      else {
        row.className = "row" + (r.choice ? " choice" : "");
        var ic = document.createElement("i"); ic.className = "ic"; ic.innerHTML = Icons.for(r.label);
        var a = document.createElement("span"); a.className = "lab"; a.textContent = r.label;
        var b = document.createElement("span"); b.className = "val";
        if (r.choice) {
          var l = document.createElement("b"), t = document.createElement("span"), g = document.createElement("b");
          l.textContent = "\u2039"; t.textContent = r.value || ""; g.textContent = "\u203a";
          b.appendChild(l); b.appendChild(t); b.appendChild(g);
        } else b.textContent = r.value || "";
        row.appendChild(ic); row.appendChild(a); row.appendChild(b);
      }
      el.rows.appendChild(row);
    });
    at.settings = Math.min(at.settings, Math.max(0, listRows.length - 1));
  }
  // A page opened from another page; Back returns to where you were.
  var heroFlip = false, turnFlip = 0;
  // Going deeper slides in from the right, going back from the left, so you always know where you are.
  function turn(dir) {
    el.settings.classList.remove("fwd0", "fwd1", "rev0", "rev1");
    if (dir) el.settings.classList.add(dir + (turnFlip ^= 1));
  }
  function pushList(title, fn) {
    listStack.push({ title: $("listTitle").textContent, fn: listFn, at: at.settings });
    listFn = fn; at.settings = 0;
    $("listTitle").textContent = title;
    turn("fwd");
    renderList(); paint();
  }
  function openList(title, fn) {
    if (zone !== "settings") listFrom = zone === "dock" || zone === "shelf" ? "dock" : "top";
    listStack = [];
    listFn = fn; at.settings = 0;
    $("listTitle").textContent = title;
    turn("");
    renderList();
    show(el.settings); body.classList.add("panel");
    go("settings");
  }
  function closeList() {
    if (Host.keys) Host.keys.cancel();
    if (listStack.length) {
      var p = listStack.pop();
      listFn = p.fn; at.settings = p.at;
      $("listTitle").textContent = p.title;
      turn("rev");
      renderList(); return paint();
    }
    leave(el.settings); body.classList.remove("panel"); go(listFrom); }
  function openSettings() { openList("Settings", settingsPage); }

  // ---------- remote buttons ----------
  var OSAKA_ACTIONS = [["osaka:settings", "OSaka settings"], ["osaka:home", "OSaka home"], ["osaka:apps", "All apps"], ["osaka:inputs", "Inputs"]];
  function actionName(a) {
    if (!a) return "";
    var d = OSAKA_ACTIONS.filter(function (x) { return x[0] === a; })[0];
    if (d) return d[1];
    var app = byId(a.slice(4));
    return app ? app.name : a.slice(4);
  }
  function keyActions(id, name) {
    function pick(action) { return function () { Host.keys.set(id, name, action); closeList(); if (listStack.length > 1) closeList(); }; }
    var rows = OSAKA_ACTIONS.map(function (x) {
      return { label: x[1], value: "", desc: "Pressing " + name + " opens " + x[1] + ", from anywhere.", act: pick(x[0]) };
    });
    rows.push({ label: "Open an app", value: "", desc: "Choose which app " + name + " opens.", act: function () {
      pushList("Open an app", function () {
        return gridApps().map(function (a) {
          return { label: a.name, value: "", desc: "Pressing " + name + " opens " + a.name + ".", act: function () { Host.keys.set(id, name, "app:" + a.id); closeList(); closeList(); if (listStack.length > 1) closeList(); } };
        });
      });
    } });
    rows.push({ label: "Leave it to the TV", value: "", desc: "OSaka stops handling this button. It does whatever the TV decides.", act: pick("") });
    return rows;
  }
  function keysPage() {
    if (!Host.keys.ready()) return [{ label: "Not switched on yet", value: "", desc: "Run ./install on your Mac once more. It switches on the part of OSaka that listens to the remote.", act: function () {} }];
    var k = Host.keys.all();
    var rows = Object.keys(k.map).map(function (id) {
      var name = k.names[id] || id;
      return { label: name, value: actionName(k.map[id]), desc: "Press OK to change what this button does.", act: function () { pushList(name, function () { return keyActions(id, name); }); } };
    });
    rows.push({ label: "Set up a button", value: "", desc: "Press OK, then press the button on your remote you want OSaka to handle.", act: function () {
      Host.keys.learn();
      pushList("Press a button", function () {
        return [{ label: "Waiting for the remote", value: "", desc: "Press the button you want to set up. Press Back to cancel. Arrows, OK, Back, Home, volume and power always stay as they are.", act: function () {} }];
      });
    } });
    return rows;
  }
  function openInputs() {
    Host.inputs().then(function (list) {
      openList("Inputs", function () {
        if (!list.length) return [{ label: "No inputs found", value: "", desc: "This TV did not report any HDMI inputs.", act: function () {} }];
        return list.map(function (i) {
          return { label: i.name, value: "", desc: "Switch the TV to " + i.name + ".", act: function () { Host.openInput(i.id); } };
        });
      });
    });
  }

  function openMenu(title, list, from) {
    menuItems = list; menuBack = from; at.menu = 0;
    el.menu.textContent = "";
    var t = document.createElement("div"); t.className = "title"; t.textContent = title; el.menu.appendChild(t);
    list.forEach(function (m) {
      var i = document.createElement("div"); i.className = "item"; i.textContent = m[0]; el.menu.appendChild(i);
    });
    show(el.menu);
    go("menu");
  }
  function closeMenu() { leave(el.menu); go(menuBack); }

  function pin(app) { if (store.dock.indexOf(app.id) < 0) store.dock.push(app.id); }
  function unpin(app) { store.dock = store.dock.filter(function (id) { return id !== app.id; }); }
  function menuFor(app, from) {
    if (!app) return;
    var list = [];
    var pinned = store.dock.indexOf(app.id) >= 0, hidden = store.hidden.indexOf(app.id) >= 0;
    if (from === "dock" && store.order !== "used") list.push(["Move", function () { moving = true; }]);
    list.push(pinned ? ["Remove from row", function () { unpin(app); }] : ["Add to row", function () { pin(app); }]);
    if (from === "all") {
      list.push(hidden
        ? ["Show again", function () { store.hidden = store.hidden.filter(function (id) { return id !== app.id; }); }]
        : ["Hide", function () { store.hidden.push(app.id); unpin(app); }]);
      if (!showHidden && store.hidden.length) list.push(["Show hidden apps", function () { showHidden = true; }]);
    }
    var isLocked = store.locked.indexOf(app.id) >= 0;
    // These open the code box after the menu has closed.
    list.push(isLocked
      ? ["Remove lock", function () { setTimeout(function () { askCode("check", "Enter the code to unlock " + app.name, function () { lockApp(app, false); }); }, 0); }]
      : ["Lock with a code", function () { setTimeout(function () {
          if (store.code) lockApp(app, true); else askCode("new", "Choose a code", function () { lockApp(app, true); });
        }, 0); }]);
    if (Host.appInfo && Host.kind !== "web") {
      list.push(["App info", function () { Host.appInfo(app.id); }]);
      list.push(["Uninstall", function () { Host.uninstall(app.id); }]);
    }
    openMenu(app.name, list, from);
  }

  // ---------- keys ----------
  function click() {
    if (zone === "shelf") openItem(shelfItems[at.shelf]);
    else if (zone === "dock") { if (moving) { moving = false; save(); paint(); } else launch(dockApps()[at.dock]); }
    else if (zone === "top") {
      var what = (items("top")[at.top] || {}).getAttribute("data-act");
      ({ inputs: openInputs, bookmarks: openBookmarks, wallpaper: openPicker, settings: openSettings })[what]();
    }
    else if (zone === "all") launch(gridApps()[at.all]);
    else if (zone === "picker") closePicker(true);
    else if (zone === "settings") {
      listRows[at.settings].act(); save();
      if (zone === "settings") { renderList(); paint(); }
    }
    else if (zone === "menu") {
      menuItems[at.menu][1]();
      save(); renderDock();
      if (!el.all.hidden) renderGrid();
      closeMenu();
    }
  }
  function hold() {
    if (zone === "dock" && !moving) menuFor(dockApps()[at.dock], "dock");
    else if (zone === "all") menuFor(gridApps()[at.all], "all");
  }
  function back() {
    if (zone === "menu") closeMenu();
    else if (zone === "code") closeCode();
    else if (zone === "all") closeAll();
    else if (zone === "picker") closePicker(false);
    else if (zone === "settings") closeList();
    else if (zone === "link") closeLink();
    else if (zone === "shelf" || zone === "top") go("dock");
    else if (moving) { moving = false; save(); paint(); }
  }
  function step(n, d) { return Math.max(0, Math.min(n - 1, at[zone] + d)); }
  function arrow(dx, dy) {
    var n = items(zone).length;
    if (zone === "dock") {
      if (moving) {
        var j = at.dock + dx, ids = dockApps().map(function (a) { return a.id; });
        if (dx && j >= 0 && j < ids.length) {
          var tmp = ids[at.dock]; ids[at.dock] = ids[j]; ids[j] = tmp;
          store.dock = ids; at.dock = j; renderDock();
        }
      } else if (dx) at.dock = step(n, dx);
      else if (dy < 0) { zone = el.shelf.hidden ? "top" : "shelf"; }
      else if (dy > 0) return openAll();
    } else if (zone === "top") {
      if (dx) at.top = step(n, dx); else if (dy > 0) zone = "dock";
    } else if (zone === "shelf") {
      if (dx) at.shelf = step(n, dx); else zone = dy < 0 ? "top" : "dock";
    } else if (zone === "link") {
      return;
    } else if (zone === "all") {
      if (dx) at.all = step(n, dx);
      else if (dy < 0 && at.all < COLS) return closeAll();
      else at.all = Math.max(0, Math.min(n - 1, at.all + dy * COLS));
    } else if (zone === "picker") {
      var before = at.picker;
      if (dx) at.picker = step(n, dx);
      else {
        // Up and down jump to the start of the previous or next group.
        var L = Wallpapers.list, g = paperGroup(L[at.picker]), i = at.picker;
        if (dy > 0) { while (i < L.length - 1 && paperGroup(L[i]) === g) i++; if (paperGroup(L[i]) !== g) at.picker = i; }
        else { while (i > 0 && paperGroup(L[i]) === g) i--; var pg = paperGroup(L[i]); while (i > 0 && paperGroup(L[i - 1]) === pg) i--; if (pg !== g) at.picker = i; }
      }
      if (at.picker !== before) Wallpapers.peek(Wallpapers.list[at.picker].id);
    } else if (zone === "settings") {
      // Left and right change the focused setting straight away. Left on anything else goes back.
      var r = listRows[at.settings];
      if (dy) at.settings = step(n, dy);
      else if (r && r.step) { r.step(dx); save(); renderList(); }
      else if (dx < 0) return back();
    } else if (dy) at[zone] = step(n, dy);
    paint();
  }

  // Keep the browser's own focus off the page, so only OSaka's focus is ever shown.
  document.addEventListener("focusin", function (e) { if (e.target && e.target.blur && e.target.tagName !== "INPUT") e.target.blur(); });
  var okTimer = 0, okHeld = false, lastRepeat = 0, lastBump = 0, held = null;
  function where() { return zone + ":" + at[zone] + ":" + el.all.hidden + el.settings.hidden + el.picker.hidden + el.menu.hidden; }
  // At the end of a row the thing in focus gives a little, with a dull knock, so you know there is no more that way.
  function bump(dx, dy) {
    var now = Date.now();
    if (now - lastBump < 420) return;
    lastBump = now;
    var cur = items(zone)[at[zone]];
    if (cur && cur.animate) {
      var far = "translate(" + dx * 0.55 + "vw," + dy * 0.55 + "vw)";
      cur.animate([{ transform: "translate(0,0)" }, { transform: far }, { transform: "translate(0,0)" }], { duration: 200, easing: "ease-out" });
    }
    Sound.play("bump");
  }
  function unhold() { if (held) { held.classList.remove("hold"); held = null; } }
  var KEYS = { 37: [-1, 0], 38: [0, -1], 39: [1, 0], 40: [0, 1] };
  var BACK = { 461: 1, 8: 1, 27: 1, 10009: 1 };
  document.addEventListener("keydown", function (e) {
    var k = e.keyCode;
    if (!KEYS[k] && k !== 13 && !BACK[k]) return;
    e.preventDefault();
    if (wake()) return;
    if (zone === "code") {
      if (KEYS[k]) { if (!e.repeat) codeKey({ 37: "l", 38: "u", 39: "r", 40: "d" }[k]); }
      else if (BACK[k]) { back(); Sound.play("back"); }
      return;
    }
    if (KEYS[k]) {
      // Holding an arrow: move at a steady pace the TV can always draw, instead of flooding it.
      if (e.repeat) { var t = Date.now(); if (t - lastRepeat < 75) return; lastRepeat = t; }
      var was = where(), row = zone === "settings" && KEYS[k][0] && listRows[at.settings] && listRows[at.settings].step;
      arrow(KEYS[k][0], KEYS[k][1]);
      var is = where();
      if (is !== was || row) Sound.play(is.split(":")[2] !== was.split(":")[2] ? (zone === "dock" || zone === "top" ? "back" : "open") : "move");
      else if (zone !== "link" && !moving) bump(KEYS[k][0], KEYS[k][1]);
    }
    else if (BACK[k]) { var b0 = where(); back(); if (where() !== b0) Sound.play("back"); }
    else if (!e.repeat && !okTimer && !okHeld) {
      if (zone === "dock" || zone === "all") { held = items(zone)[at[zone]]; if (held) held.classList.add("hold"); }
      okTimer = setTimeout(function () { okTimer = 0; okHeld = true; unhold(); var h0 = where(); hold(); if (where() !== h0) Sound.play("open"); }, 550);
    }
  });
  document.addEventListener("keyup", function (e) {
    if (e.keyCode !== 13) return;
    unhold();
    if (zone === "code") { clearTimeout(okTimer); okTimer = 0; okHeld = false; return; }
    if (okTimer) { clearTimeout(okTimer); okTimer = 0; Sound.play("ok"); click(); }
    okHeld = false;
  });

  // ---------- mouse, for trying it on a computer ----------
  if (Host.kind === "web") {
    document.documentElement.style.cursor = body.style.cursor = "default";
    document.addEventListener("click", function (e) {
      if (wake()) return;
      var open = zone === "dock" || zone === "top" || zone === "shelf" ? ["dock", "top", "shelf"] : [zone];
      for (var z = 0; z < open.length; z++) {
        var list = items(open[z]);
        for (var i = 0; i < list.length; i++) {
          if (list[i].contains(e.target)) { zone = open[z]; at[zone] = i; paint(); return click(); }
        }
      }
      back();
    });
    document.addEventListener("contextmenu", function (e) { e.preventDefault(); wake(); hold(); });
  }

  // ---------- clock and widgets ----------
  var DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  var MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  var shownMinute = -1;
  function hm(d) {
    var h = d.getHours(), m = d.getMinutes(), h24 = store.clock !== "12";
    if (!h24) h = h % 12 || 12;
    return (h24 && h < 10 ? "0" : "") + h + ":" + (m < 10 ? "0" : "") + m;
  }
  function clock(force) {
    var d = new Date();
    if (!force && d.getMinutes() === shownMinute) return;
    shownMinute = d.getMinutes();
    if (!force && el.time.textContent !== hm(d)) { el.time.classList.remove("tick"); el.time.offsetWidth; el.time.classList.add("tick"); }
    var parts = hm(d).split(":");
    el.time.innerHTML = "<span>" + parts[0] + "</span><i>:</i><span>" + parts[1] + "</span>";
    $("lmsg").textContent = lockMsg();
    var ticks = $("ticks");
    if (!ticks.firstChild) {
      for (var q = 0; q < 12; q++) {
        var tk = document.createElementNS("http://www.w3.org/2000/svg", "line");
        tk.setAttribute("x1", 50); tk.setAttribute("x2", 50); tk.setAttribute("y1", 6); tk.setAttribute("y2", q % 3 ? 9 : 12);
        tk.setAttribute("transform", "rotate(" + q * 30 + " 50 50)");
        ticks.appendChild(tk);
      }
    }
    $("hh").setAttribute("transform", "rotate(" + ((d.getHours() % 12) * 30 + d.getMinutes() / 2) + " 50 50)");
    $("mm").setAttribute("transform", "rotate(" + d.getMinutes() * 6 + " 50 50)");
    var nap = sleepLeft();
    $("nap").textContent = nap ? "Off in " + nap + " min" : "";
    if (!force && shownMinute % 30 === 0) { applyNight(); dailyPaper(); }
    $("date").textContent = store.wDate ? DAYS[d.getDay()] + " " + d.getDate() + " " + MONTHS[d.getMonth()] : "";
    if (shownMinute % 10 === 0) widgets();
  }
  function deg(c) { return Math.round(store.unit === "f" ? c * 9 / 5 + 32 : c) + "\u00b0"; }
  function widgets() {
    var w = Weather.data(), wx = $("wx"), fc = $("forecast"), sun = $("sun");
    wx.innerHTML = fc.innerHTML = ""; sun.textContent = "";
    if (!w) return;
    if (store.wWeather) {
      wx.innerHTML = Weather.icon(Weather.kind(w.code, w.day));
      wx.appendChild(document.createTextNode(deg(w.temp) + " " + Weather.name(w.code)));
    }
    if (store.wForecast) w.days.slice(1, 4).forEach(function (day) {
      var c = document.createElement("div"); c.className = "day";
      c.innerHTML = Weather.icon(Weather.kind(day.code, 1));
      var n = document.createElement("b"); n.textContent = DAYS[new Date(day.date + "T12:00").getDay()].slice(0, 3);
      var t = document.createElement("span"); t.textContent = deg(day.hi) + " / " + deg(day.lo);
      c.insertBefore(n, c.firstChild); c.appendChild(t);
      fc.appendChild(c);
    });
    if (store.wSun) {
      var now = Date.now(), next = null;
      w.days.forEach(function (day) {
        [["Sunrise", day.rise], ["Sunset", day.set]].forEach(function (e) {
          var at = new Date(e[1]);
          if (!next && at.getTime() > now) next = e[0] + " " + hm(at);
        });
      });
      sun.textContent = next || "";
    }
  }
  function refreshWeather(force) {
    if (!store.wWeather && !store.wForecast && !store.wSun) return;
    Weather.refresh(force).then(function (changed) { if (changed) widgets(); });
  }

  // ---------- rest screen and panel care ----------
  // After a pause the apps fade out and the clock grows and settles bottom left,
  // then glides very slowly around the screen so nothing ever stays in one place.
  var lastInput = Date.now(), lastShift = Date.now(), restAt = 0, lastGlide = 0;
  var SCALE = 1.3;
  function glide(seconds) {
    var edge = innerWidth * 0.046, w = el.clock.offsetWidth * SCALE, h = el.clock.offsetHeight * SCALE;
    var roomX = Math.max(0, innerWidth - 2 * edge - w), roomY = Math.max(0, innerHeight - 2 * edge - h);
    var t = (Date.now() - restAt) / 1000 + seconds;
    var x = roomX * (0.5 - 0.5 * Math.cos(t * 6.283 / 840));
    var y = roomY * (0.5 + 0.5 * Math.cos(t * 6.283 / 540));
    var spot = L_SPOT[store.lMove];
    if (spot) {
      // A fixed place: still never quite still, wandering a few percent around its spot.
      x = roomX * Math.max(0, Math.min(1, spot[0] + 0.035 * Math.sin(t * 6.283 / 420)));
      y = roomY * Math.max(0, Math.min(1, spot[1] + 0.045 * Math.cos(t * 6.283 / 300)));
    }
    var top = el.clock.offsetTop - edge + (SCALE - 1) * el.clock.offsetHeight * 0;
    el.clock.style.transition = "transform " + seconds + "s " + (restAt === lastGlide ? "cubic-bezier(0.3, 0, 0.2, 1)" : "linear") + ", opacity 2s linear";
    el.clock.style.transform = "translate(" + x.toFixed(1) + "px," + (y - top).toFixed(1) + "px) scale(" + SCALE + ")";
  }
  var cueTimer = 0;
  function cue() {
    body.classList.add("cue");
    clearTimeout(cueTimer);
    cueTimer = setTimeout(function () { body.classList.remove("cue"); }, 7000);
  }
  function wake() {
    lastInput = Date.now();
    var was = !lockView && (body.classList.contains("rest") || body.classList.contains("dim"));
    if (was) cue();
    body.classList.remove("dim");
    if (!lockView) body.classList.remove("rest");
    if (restAt) {
      restAt = 0;
      el.clock.style.transition = "transform 0.6s cubic-bezier(0.22, 0.8, 0.24, 1), opacity 0.4s linear";
      el.clock.style.transform = "";
    }
    return was;
  }
  function care() {
    if (document.hidden) return;   // another app is in front: do nothing at all
    clock();
    var now = Date.now(), idle = (now - lastInput) / 1000;
    var home = zone === "dock" || zone === "top" || zone === "shelf";
    if (home && !moving && (store.rest && idle > store.rest || forceRest) && !restAt) {
      forceRest = false;
      body.classList.add("rest");
      restAt = lastGlide = now;
      glide(0);
      el.clock.style.transition = "transform 1.6s cubic-bezier(0.3, 0, 0.2, 1), opacity 2s linear";
    } else if (restAt && now - lastGlide >= (lastGlide === restAt ? 2000 : 10000)) {
      lastGlide = now;
      glide(10);
    }
    // A page, menu or picker left open goes back home, where the rest screen takes over.
    if (!home && idle > 180) {
      if (zone === "picker") closePicker(false);
      for (var i = 0; i < 8 && zone !== "dock"; i++) back();
      lastInput = now - Math.max(0, store.rest - 5) * 1000;
    }
    if (idle > 20 * 60) body.classList.add("dim");
    if (now - lastShift > 90e3) {
      lastShift = now;
      var r = function () { return (Math.random() * 0.6 - 0.3).toFixed(2); };
      el.stage.style.transform = "translate(" + r() + "vw," + r() + "vw)";
    }
    if (now % (10 * 60e3) < 1000) refreshWeather();
  }

  // ---------- start ----------
  function defaultDock() {
    var want = [/netflix/i, /youtube/i, /stremio/i, /prime/i, /disney/i, /plex/i, /spotify/i, /apple ?tv/i];
    var out = [];
    want.forEach(function (re) {
      apps.forEach(function (a) { if (re.test(a.name) && out.indexOf(a.id) < 0) out.push(a.id); });
    });
    apps.forEach(function (a) { if (out.length < 8 && out.indexOf(a.id) < 0) out.push(a.id); });
    return out.slice(0, 8);
  }
  // The app list is kept from last time, so the row is on screen before the TV has even answered.
  // The real list is fetched right after and only redraws if something actually changed.
  var appsSig = "";
  function setApps(list, fresh) {
    var sig = JSON.stringify(list);
    if (sig === appsSig) return;
    appsSig = sig;
    apps = list;
    if (!store.dock && list.length) { store.dock = defaultDock(); save(); }
    // Bookmarks have their own button at the top, shown only when the TV's browser has some.
    var marks = $("marks"), hasMarks = !!(Host.bookmarks && Host.bookmarks().length);
    if (marks.hidden === hasMarks) { marks.hidden = !hasMarks; at.top = 0; }
    if (!store.dock) return;
    renderDock();
    if (!el.all.hidden) renderGrid();
    paint();
    if (fresh) try { localStorage.setItem("osaka.apps", sig); } catch (e) {}
  }
  function load() {
    return Host.apps().then(function (list) { setApps(list, true); }, function () {});
  }

  if (Host.kind === "webos") Host.onChange = function () { load(); };
  window.OSaka = {
    back: back,
    // A remote button asked for a place in OSaka, from wherever the owner was.
    go: function (target) {
      wake();
      if (zone === "picker") closePicker(false);
      if (String(target).indexOf("open:") === 0) {
        // A remote button asked for a locked app: come home and ask for the code first.
        var wanted = byId(String(target).slice(5));
        for (var n = 0; n < 8 && zone !== "dock"; n++) back();
        return launch(wanted);
      }
      for (var i = 0; i < 8 && zone !== "dock"; i++) back();
      if (target === "settings") openSettings();
      else if (target === "apps") openAll();
      else if (target === "inputs") openInputs();
    },
    set: function (key, value) { if (Host.onSet) Host.onSet(key, value); },
    note: function (text) { toast(String(text)); },
    film: function (key, ok) { Wallpapers.filmDone(key, ok); },
    filmShown: function (key) { Wallpapers.filmShown(key); },
    filmBroke: function (key) { Wallpapers.filmBroke(key); },
    learned: function (id, name) {
      if (zone !== "settings") return;
      closeList();
      pushList(name, function () { return keyActions(id, name); });
    },
    pause: function () { Wallpapers.pause(); },
    resume: function () {
      Wallpapers.resume(); wake(); load(); refreshShelves(); refreshWeather();
      clearTimeout(goingTimer); body.classList.remove("going"); dailyPaper();
      if (Host.sleepAt) { store.sleepAt = Host.sleepAt(); clock(true); }   // the quick panel may have changed it
      if (store.order === "used") { renderDock(); paint(); }
      // Coming home: the row settles into place.
      body.classList.remove("back"); body.offsetWidth; body.classList.add("back");
      setTimeout(function () { body.classList.remove("back"); }, 450);
    }
  };

  // Start-up order matters on a slow TV: clock and apps first, from memory, with no waiting.
  // The wallpaper is set up one frame later, and anything that needs the internet after that.
  [].forEach.call(el.top.children, function (b) {
    var ic = Icons.for(b.textContent);
    if (ic) b.innerHTML = ic + "<span>" + b.textContent + "</span>";
  });
  function netNote() { $("net").textContent = navigator.onLine === false ? "No internet" : ""; }
  window.addEventListener("offline", netNote);
  window.addEventListener("online", function () { netNote(); refreshShelves(); refreshWeather(); });
  netNote();
  dailyPaper();
  apply();
  cue();
  body.classList.add("enter");
  setTimeout(function () { body.classList.remove("enter"); }, 1100);
  if (Host.ready) Host.ready();
  try { setApps(JSON.parse(localStorage.getItem("osaka.apps") || "[]"), false); } catch (e) {}
  setInterval(care, 1000);
  addEventListener("resize", paint);
  requestAnimationFrame(function () {
    setTimeout(function () {
      store.paper = Wallpapers.set(store.paper).id;
      publish();
      load();
      var first = Host.takeGo ? Host.takeGo() : "";
      if (first) window.OSaka.go(first);
      setTimeout(function () { refreshShelves(); refreshWeather(); }, 1500);
    }, 0);
  });
})();
