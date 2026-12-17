/* 查字卡 · service worker 註冊同更新提示 */
(function () {
  'use strict';
  var bar = document.getElementById('update-bar'), btn = document.getElementById('apply-update');
  async function setupSW() {
    if (!('serviceWorker' in navigator) || !bar || !btn) return;
    try {
      var reg = await navigator.serviceWorker.register('./sw.js');
      var reloading = false, requested = false;
      navigator.serviceWorker.addEventListener('controllerchange', function () {
        if (requested && !reloading) { reloading = true; location.reload(); }
      });
      btn.onclick = function () {
        var w = reg.waiting;
        if (!w) { bar.hidden = true; return; }
        requested = true; btn.disabled = true; btn.textContent = '更新緊…';
        w.postMessage({ type: 'SKIP_WAITING' });
      };
      var ready = function () { if (reg.waiting && navigator.serviceWorker.controller) { bar.hidden = false; btn.disabled = false; btn.textContent = '立即更新'; } };
      ready();
      reg.addEventListener('updatefound', function () {
        var worker = reg.installing;
        if (worker) worker.addEventListener('statechange', function () {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) ready();
        });
      });
      document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') reg.update().catch(function () {}); });
    } catch (e) { /* 離線資源未能安裝；線上照用，進度仍儲存喺本機 */ }
  }
  setupSW();
})();
