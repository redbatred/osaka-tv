// "Continue watching" for apps that let you fetch it with your own account.
// Shelves.forApp(app) gives a provider or null. Only Stremio for now.
(function () {
  var KEY = "osaka.stremio";
  var st = { key: "", items: [], at: 0 };
  try { Object.assign(st, JSON.parse(localStorage.getItem(KEY) || "{}")); } catch (e) {}
  function save() { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {} }

  function json(url, body) {
    var opt = body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {};
    return fetch(url, opt).then(function (r) { return r.json(); });
  }

  function toItem(x) {
    var s = x.state || {}, vid = s.video_id || "";
    var ep = /:(\d+):(\d+)$/.exec(vid);
    var imdb = /^tt\d+$/.test(x._id);
    return {
      id: x._id,
      title: x.name,
      sub: ep ? "Season " + ep[1] + ", episode " + ep[2] : x.type === "movie" ? "Movie" : "",
      left: Math.max(1, Math.round((s.duration - s.timeOffset) / 60000)) + " min left",
      progress: Math.min(1, s.timeOffset / s.duration),
      art: imdb ? "https://images.metahub.space/background/small/" + x._id + "/img" : x.poster || "",
      big: imdb ? "https://images.metahub.space/background/medium/" + x._id + "/img" : x.poster || "",
      link: "stremio:///detail/" + x.type + "/" + encodeURIComponent(x._id) + (vid ? "/" + encodeURIComponent(vid) : ""),
      when: Date.parse(s.lastWatched || x._mtime) || 0
    };
  }

  var SAMPLE = [
    ["tt0903747", "Breaking Bad", "Season 2, episode 4", 0.42, 27], ["tt15239678", "Dune: Part Two", "Movie", 0.61, 64],
    ["tt11280740", "Severance", "Season 1, episode 7", 0.18, 41], ["tt0816692", "Interstellar", "Movie", 0.8, 33],
    ["tt14452776", "The Bear", "Season 3, episode 2", 0.5, 16]
  ].map(function (d) {
    return { id: d[0], title: d[1], sub: d[2], progress: d[3], left: d[4] + " min left",
      art: "https://images.metahub.space/background/small/" + d[0] + "/img",
      big: "https://images.metahub.space/background/medium/" + d[0] + "/img", link: "" };
  });

  // What is popular right now on a streaming service. These apps do not share your own list
  // with anyone, so this is the service's catalogue, not where you left off.
  // Source: the open "Streaming Catalogs" list used by Stremio, which needs no account.
  var CATALOG = "https://7a82163c306e-stremio-netflix-catalog-addon.baby-beamup.club/catalog/";
  function popular(code, name, match) {
    var key = "osaka.popular2." + code, mem = { at: 0, items: [] }, asked = 0;
    try { Object.assign(mem, JSON.parse(localStorage.getItem(key) || "{}")); } catch (e) {}
    function trim(metas, kind) {
      return (metas || []).filter(function (m) { return /^tt\d+$/.test(m.id || ""); }).slice(0, 6).map(function (m) {
        var about = String(m.description || "");
        return { id: m.id, title: m.name, sub: kind + (m.year ? " " + String(m.year).slice(0, 4) : ""), left: "", progress: null, link: "",
          genres: (m.genres || []).slice(0, 2).join(", "), rating: m.imdbRating || "",
          desc: about.length > 190 ? about.slice(0, 187).replace(/\s+\S*$/, "") + "..." : about,
          art: "https://images.metahub.space/background/small/" + m.id + "/img",
          big: "https://images.metahub.space/background/medium/" + m.id + "/img" };
      });
    }
    return {
      name: name, title: "Popular on " + name, match: match,
      items: function () { return mem.items; },
      refresh: function () {
        if ((mem.items.length && Date.now() - mem.at < 12 * 3600e3) || Date.now() - asked < 60e3) return Promise.resolve(false);
        asked = Date.now();
        return Promise.all([json(CATALOG + "series/" + code + ".json"), json(CATALOG + "movie/" + code + ".json")]).then(function (r) {
          var a = trim(r[0].metas, "Series"), b = trim(r[1].metas, "Movie"), mixed = [];
          for (var i = 0; i < 6; i++) { if (a[i]) mixed.push(a[i]); if (b[i]) mixed.push(b[i]); }
          if (!mixed.length) return false;
          mem = { at: Date.now(), items: mixed };
          try { localStorage.setItem(key, JSON.stringify(mem)); } catch (e) {}
          return true;
        }).catch(function () { return false; });
      }
    };
  }
  var services = [
    popular("nfx", "Netflix", /netflix/i), popular("amp", "Prime Video", /prime video|amazon/i),
    popular("dnp", "Disney+", /disney/i), popular("atp", "Apple TV+", /apple ?tv/i), popular("hbm", "HBO Max", /hbo|^max$/i)
  ];

  // The browser's bookmarks, shown as a shelf when the browser is in focus.
  var marksList = [], marksSig = "";
  var marks = {
    name: "Browser", title: "Bookmarks", match: /^$/,
    items: function () {
      var raw = window.Host.bookmarks ? window.Host.bookmarks() : [], sig = JSON.stringify(raw);
      if (sig !== marksSig) {
        marksSig = sig;
        marksList = raw.map(function (b) {
          var site = String(b.link || "").replace(/^https?:\/\/(www\.)?/, "").replace(/\/.*$/, "");
          return { id: b.id, title: b.title, sub: site, left: "", progress: null, link: b.link, mark: true, art: (b.icons || [])[0] || "", big: "" };
        });
      }
      return marksList;
    },
    refresh: function () { return Promise.resolve(false); }
  };

  var stremio = {
    name: "Stremio", title: "Continue watching", match: /stremio/i,
    connected: function () { return !!st.key; },
    // In the browser preview there is no account, so show sample titles to judge the design.
    items: function () { return st.key ? st.items : window.Host.kind === "web" ? SAMPLE : []; },
    refresh: function (force) {
      if (!st.key || (!force && Date.now() - st.at < 2 * 60e3)) return Promise.resolve(false);
      return json("https://api.strem.io/api/datastoreGet", { authKey: st.key, collection: "libraryItem", all: true }).then(function (r) {
        if (r.error) { if (r.error.code === 1) { st.key = ""; st.items = []; save(); } return true; }
        st.items = (r.result || []).filter(function (x) {
          var s = x.state || {};
          if (x.removed || !(s.duration > 0) || !(s.timeOffset > 0)) return false;
          return !(x.type === "movie" && s.timeOffset / s.duration > 0.95);
        }).map(toItem).sort(function (a, b) { return b.when - a.when; }).slice(0, 10);
        st.at = Date.now();
        save();
        return true;
      }).catch(function () { return false; });
    },
    // Sign in with a code on your phone: no password is typed on the TV.
    startLink: function () {
      return json("https://link.stremio.com/api/v2/create?type=Create").then(function (r) {
        var x = r.result || r;
        if (!x.code) throw new Error("no code");
        return { code: x.code, link: x.link, qr: x.qrcode };
      });
    },
    checkLink: function (code) {
      return json("https://link.stremio.com/api/v2/read?type=Read&code=" + encodeURIComponent(code)).then(function (r) {
        var key = (r.result && r.result.authKey) || r.authKey;
        if (!key) return false;
        st.key = key; st.at = 0; save();
        return true;
      }).catch(function () { return false; });
    },
    signOut: function () { st = { key: "", items: [], at: 0 }; save(); }
  };

  window.Shelves = {
    stremio: stremio,
    forApp: function (app) {
      if (!app) return null;
      if (/^com\.webos\.app\.browser$|^osaka:bookmarks$/.test(app.id)) return marks;
      var all = [stremio].concat(services), text = app.name + " " + app.id;
      for (var i = 0; i < all.length; i++) if (all[i].match.test(text)) return all[i];
      return null;
    }
  };
})();
