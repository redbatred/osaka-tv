// Weather for the clock widgets. Open-Meteo for the forecast (free, no account).
// The place comes from OSAKA_CONFIG.city, or is guessed from the internet connection.
// Weather.data(), Weather.refresh(), Weather.icon(kind), Weather.kind(code, isDay)
(function () {
  var KEY = "osaka.weather";
  var cfg = window.OSAKA_CONFIG || {};
  var st = { at: 0, city: "", place: null, data: null };
  try { Object.assign(st, JSON.parse(localStorage.getItem(KEY) || "{}")); } catch (e) {}
  function save() { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {} }
  function get(u) { return fetch(u).then(function (r) { return r.json(); }); }

  function locate() {
    var city = (cfg.city || "").trim();
    if (st.place && st.city === city) return Promise.resolve(st.place);
    var found = city
      ? get("https://geocoding-api.open-meteo.com/v1/search?count=1&name=" + encodeURIComponent(city)).then(function (r) {
          var p = r.results && r.results[0];
          if (!p) throw new Error("unknown city");
          return { name: p.name, lat: p.latitude, lon: p.longitude };
        })
      : get("https://get.geojs.io/v1/ip/geo.json").then(function (g) {
          return { name: g.city || "", lat: +g.latitude, lon: +g.longitude };
        });
    return found.then(function (p) { st.place = p; st.city = city; return p; });
  }

  var NAMES = { 0: "Clear", 1: "Mostly clear", 2: "Partly cloudy", 3: "Cloudy", 45: "Fog", 48: "Fog",
    51: "Drizzle", 53: "Drizzle", 55: "Drizzle", 56: "Freezing drizzle", 57: "Freezing drizzle",
    61: "Light rain", 63: "Rain", 65: "Heavy rain", 66: "Freezing rain", 67: "Freezing rain",
    71: "Light snow", 73: "Snow", 75: "Heavy snow", 77: "Snow", 80: "Showers", 81: "Showers", 82: "Heavy showers",
    85: "Snow showers", 86: "Snow showers", 95: "Thunderstorm", 96: "Thunderstorm", 99: "Thunderstorm" };

  function kind(code, day) {
    if (code <= 1) return day === 0 ? "moon" : "sun";
    if (code === 2) return day === 0 ? "cloud" : "partly";
    if (code === 3) return "cloud";
    if (code < 50) return "fog";
    if (code >= 95) return "storm";
    if ((code >= 71 && code <= 77) || code >= 85) return "snow";
    return "rain";
  }

  var CLOUD = '<path d="M7.5 18.5h9a4 4 0 0 0 .7-7.94 5.5 5.5 0 0 0-10.6-1.2A4.6 4.6 0 0 0 7.5 18.5z"/>';
  var HIGH = '<path d="M7.5 15h9a4 4 0 0 0 .7-7.94 5.5 5.5 0 0 0-10.6-1.2A4.6 4.6 0 0 0 7.5 15z"/>';
  var ICONS = {
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.5 1.5M17.2 17.2l1.5 1.5M5.3 18.7l1.5-1.5M17.2 6.8l1.5-1.5"/>',
    moon: '<path d="M20 14.2A8 8 0 1 1 9.8 4a6.4 6.4 0 0 0 10.2 10.2z"/>',
    cloud: CLOUD,
    partly: '<path d="M8 3v1.6M3 8.6h1.6M4.5 5.1l1.1 1.1M11.6 5.2l-.9.9M5.6 11.4A3.6 3.6 0 0 1 11 7"/><path d="M9.5 19.5h7.6a3.5 3.5 0 0 0 .6-6.95 4.8 4.8 0 0 0-9.2-1A4 4 0 0 0 9.5 19.5z"/>',
    fog: '<path d="M4 9h16M6 13h12M4 17h16"/>',
    rain: HIGH + '<path d="M8.5 18l-1 3M12.5 18l-1 3M16.5 18l-1 3"/>',
    snow: HIGH + '<path d="M8 19h.01M12 21h.01M16 19h.01M12 18h.01"/>',
    storm: HIGH + '<path d="M12.5 15.5l-2.2 3.3h3l-1.8 3"/>'
  };

  window.Weather = {
    data: function () { return st.data; },
    kind: kind,
    name: function (code) { return NAMES[code] || ""; },
    icon: function (k) {
      return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' + (ICONS[k] || ICONS.cloud) + "</svg>";
    },
    refresh: function (force) {
      var cityChanged = st.city !== (cfg.city || "").trim() && !!st.place;
      if (!force && !cityChanged && st.data && Date.now() - st.at < 30 * 60e3) return Promise.resolve(false);
      return locate().then(function (p) {
        return get("https://api.open-meteo.com/v1/forecast?latitude=" + p.lat + "&longitude=" + p.lon +
          "&current=temperature_2m,weather_code,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset&timezone=auto&forecast_days=4");
      }).then(function (r) {
        var d = r.daily;
        st.data = {
          place: st.place.name, temp: r.current.temperature_2m, code: r.current.weather_code, day: r.current.is_day,
          days: d.time.map(function (t, i) {
            return { date: t, code: d.weather_code[i], hi: d.temperature_2m_max[i], lo: d.temperature_2m_min[i], rise: d.sunrise[i], set: d.sunset[i] };
          })
        };
        st.at = Date.now();
        save();
        return true;
      }).catch(function () { return false; });
    }
  };
})();
