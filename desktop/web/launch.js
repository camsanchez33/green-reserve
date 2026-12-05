// Opens the site once it answers. window.__GR_APP__ is set by the app (src-tauri/src/lib.rs) on this page only:
// { start, health, name }. A no-cors request cannot read the answer, only whether one came back, which is all this
// needs: any answer means the connection is up, and the site handles everything after that.
(function () {
  var app = window.__GR_APP__ || { start: 'https://greenreserve.app/dashboard', health: 'https://greenreserve.app/api/health', name: 'GreenReserve' };
  var splash = document.getElementById('splash');
  var offline = document.getElementById('offline');
  var retry = document.getElementById('retry');
  var timer = null;
  var busy = false;
  document.title = app.name;

  function reachable() {
    var ctl = typeof AbortController === 'function' ? new AbortController() : null;
    var t = setTimeout(function () { if (ctl) ctl.abort(); }, 8000);
    return fetch(app.health + '?app=1&t=' + Date.now(), { mode: 'no-cors', cache: 'no-store', signal: ctl ? ctl.signal : undefined })
      .then(function () { clearTimeout(t); return true; }, function () { clearTimeout(t); return false; });
  }

  function attempt() {
    if (busy) return;
    busy = true;
    retry.disabled = true;
    clearTimeout(timer);
    reachable().then(function (ok) {
      busy = false;
      retry.disabled = false;
      if (ok) { location.replace(app.start); return; }
      splash.hidden = true;
      offline.hidden = false;
      // "GreenReserve will reconnect": keep trying on its own, and at once when the computer says it is back online.
      timer = setTimeout(attempt, 10000);
    });
  }

  retry.addEventListener('click', attempt);
  window.addEventListener('online', attempt);
  attempt();
})();
