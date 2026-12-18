// Small line icons for settings rows. One stroke weight, drawn on a 24 grid.
// Icons.for(label) returns SVG markup, or "" when a row has no icon.
(function () {
  var P = {
    wallpaper: '<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><path d="M3.5 15.5l4.5-4 4 3.5 3-2.5 5.5 4.5"/><circle cx="15.5" cy="9.5" r="1.3"/>',
    bright: '<circle cx="12" cy="12" r="3.6"/><path d="M12 3.5v2M12 18.5v2M3.5 12h2M18.5 12h2M6 6l1.4 1.4M16.6 16.6L18 18M6 18l1.4-1.4M16.6 7.4L18 6"/>',
    grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>',
    clock: '<circle cx="12" cy="12" r="8.2"/><path d="M12 7.5V12l3 2"/>',
    moon: '<path d="M20 14.2A8 8 0 1 1 9.8 4a6.4 6.4 0 0 0 10.2 10.2z"/>',
    timer: '<circle cx="12" cy="13.5" r="6.8"/><path d="M12 10v3.5M9.5 3.5h5M12 3.5v3.2"/>',
    eye: '<path d="M3 12s3.3-6 9-6 9 6 9 6-3.3 6-9 6-9-6-9-6z"/><circle cx="12" cy="12" r="2.6"/>',
    cal: '<rect x="4" y="5.5" width="16" height="14.5" rx="2.5"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>',
    cloud: '<path d="M7.5 18.5h9a4 4 0 0 0 .7-7.94 5.5 5.5 0 0 0-10.6-1.2A4.6 4.6 0 0 0 7.5 18.5z"/>',
    days: '<path d="M5 8h14M5 12h14M5 16h9"/>',
    rise: '<path d="M4 18h16M7.5 18a4.5 4.5 0 0 1 9 0M12 6.5v4M9.8 8.6L12 6.4l2.2 2.2"/>',
    temp: '<path d="M10 13.6V5.5a2 2 0 1 1 4 0v8.1a4 4 0 1 1-4 0z"/><path d="M12 9v6.5"/>',
    remote: '<rect x="8" y="3" width="8" height="18" rx="3"/><circle cx="12" cy="8" r="1.6"/><path d="M12 13.5h.01M12 16.8h.01"/>',
    play: '<circle cx="12" cy="12" r="8.2"/><path d="M10.3 8.8v6.4l5-3.2z"/>',
    wifi: '<path d="M4 9.5a12 12 0 0 1 16 0M6.8 12.8a8 8 0 0 1 10.4 0M9.6 16a4 4 0 0 1 4.8 0"/><path d="M12 19h.01"/>',
    tv: '<rect x="3.5" y="5" width="17" height="11.5" rx="2"/><path d="M8.5 20h7M12 16.5V20"/>',
    sound: '<path d="M5 10v4h3l4 3.5v-11L8 10zM15.5 9.5a3.6 3.6 0 0 1 0 5M17.8 7.2a7 7 0 0 1 0 9.6"/>',
    bt: '<path d="M8 8l8 8-4 3.5v-15L16 8l-8 8"/>',
    disk: '<path d="M4.5 13.5l2.2-7a2 2 0 0 1 1.9-1.4h6.8a2 2 0 0 1 1.9 1.4l2.2 7v3.5a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2z"/><path d="M4.5 13.5h15M16 16.3h.01"/>',
    person: '<circle cx="12" cy="6.2" r="2.2"/><path d="M5 10.5h14M12 10.5v5M8.5 20.5l3.5-5 3.5 5"/>',
    info: '<circle cx="12" cy="12" r="8.2"/><path d="M12 11v5M12 8h.01"/>',
    sliders: '<path d="M5 7h9M18 7h1M5 12h2M11 12h8M5 17h7M16 17h3"/><circle cx="16" cy="7" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="14" cy="17" r="2"/>',
    phone: '<rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M11 17.8h2"/>',
    home: '<path d="M4.5 11L12 4.5l7.5 6.5v8.5h-5V14h-5v5.5h-5z"/>',
    plug: '<path d="M9 3.5v4M15 3.5v4M6.5 7.5h11v3.5a5.5 5.5 0 0 1-11 0zM12 16.5v4"/>',
    books: '<rect x="4.5" y="4.5" width="3.6" height="15" rx="0.8"/><rect x="8.1" y="7" width="3.6" height="12.5" rx="0.8"/><path d="M13.4 8.3l3.4-.9 3 11.2-3.4.9z"/>',
    lock: '<rect x="5.5" y="10.5" width="13" height="9.5" rx="2.2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
    back: '<path d="M10 7l-5 5 5 5M5 12h9a5 5 0 0 1 0 10"/>'
  };
  var BY = [
    [/^settings$/i, "sliders"], [/^lock screen$|app lock/i, "lock"], [/preview$/i, "eye"], [/^home screen$/i, "home"], [/suggestions/i, "play"], [/top buttons/i, "sliders"], [/app names/i, "days"], [/corners/i, "grid"], [/^glow|^effects$/i, "bright"], [/^style$/i, "clock"], [/^size$/i, "grid"], [/^colour$/i, "bright"], [/^position$/i, "home"], [/^message$/i, "days"],
    [/^wallpaper brightness/i, "bright"], [/filmed/i, "tv"], [/wallpaper/i, "wallpaper"], [/app size|all apps|^apps$/i, "grid"], [/^clock|date and time/i, "clock"],
    [/^rest |night dimming/i, "moon"], [/sleep timer/i, "timer"], [/app row order/i, "grid"], [/left on|stay installed/i, "timer"], [/hidden/i, "eye"], [/^date$/i, "cal"], [/^weather/i, "cloud"], [/forecast/i, "days"],
    [/sunrise/i, "rise"], [/temperature/i, "temp"], [/remote buttons|waiting for the remote|set up a button/i, "remote"], [/stremio|open an app/i, "play"],
    [/network/i, "wifi"], [/picture/i, "tv"], [/sound/i, "sound"], [/bluetooth/i, "bt"], [/storage/i, "disk"], [/accessib/i, "person"],
    [/bookmark/i, "books"], [/developer/i, "sliders"], [/helper status/i, "info"], [/osaka version/i, "info"], [/about/i, "info"], [/all tv settings|osaka settings|look and wallpaper/i, "sliders"], [/switch on remote/i, "remote"], [/phone remote/i, "phone"], [/home/i, "home"],
    [/input|hdmi|live tv/i, "plug"], [/leave it/i, "back"]
  ];
  window.Icons = {
    for: function (label) {
      for (var i = 0; i < BY.length; i++) {
        if (BY[i][0].test(label)) return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' + P[BY[i][1]] + "</svg>";
      }
      return "";
    }
  };
})();
