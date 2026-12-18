// Writes ui/js/logos.js: brand marks for common TV apps (Simple Icons, CC0).
import * as si from "simple-icons";
import { writeFileSync } from "node:fs";
const want = { netflix: "netflix", youtube: "youtube", "prime ?video|^amazon$": "primevideo", spotify: "spotify",
  plex: "plex", stremio: "stremio", "apple ?tv": "appletv", twitch: "twitch", kodi: "kodi", vlc: "vlcmediaplayer",
  jellyfin: "jellyfin", "hbo|^max$": "hbo", crunchyroll: "crunchyroll", dazn: "dazn", "play store|google play": "googleplay",
  chrome: "googlechrome", steam: "steam", tidal: "tidal", emby: "emby", mubi: "mubi", paramount: "paramountplus",
  "youtube music": "youtubemusic", "apple music": "applemusic", rakuten: "rakuten", "sky": "sky", deezer: "deezer",
  "disney": "disneyplus", "moonlight|geforce": "nvidia", "smarttube": "youtube" };
const bySlug = {}; for (const v of Object.values(si)) if (v && v.slug) bySlug[v.slug] = v;
const out = [], miss = [];
for (const [re, slug] of Object.entries(want)) { const i = bySlug[slug]; if (i) out.push([re, "#" + i.hex, i.path]); else miss.push(slug); }
writeFileSync("../ui/js/logos.js", "// Built by tools/make-logos.mjs. Brand marks from Simple Icons (CC0).\nwindow.OSAKA_LOGOS = " + JSON.stringify(out) + ";\n");
console.log("ok", out.length, "missing:", miss.join(","));
