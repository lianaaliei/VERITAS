/* VERITAS service worker: app shell cache-first, live data network-first. */
var VERSION = "veritas-v1";
var SHELL = ["./", "index.html", "app.css", "app.js", "manifest.json"];
var API_HOSTS = ["www.ebi.ac.uk", "api.openalex.org", "api.crossref.org"];

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener("activate", function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k.indexOf(VERSION) !== 0; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (API_HOSTS.indexOf(url.hostname) >= 0) {
    // network-first: always try live data, fall back to the last copy when offline
    e.respondWith(
      fetch(req).then(function (res) {
        if (res.ok) { var copy = res.clone(); caches.open(VERSION + "-api").then(function (c) { c.put(req, copy); }); }
        return res;
      }).catch(function () { return caches.match(req).then(function (m) { return m || Response.error(); }); })
    );
    return;
  }
  if (url.origin !== self.location.origin) return;
  e.respondWith(
    caches.match(req).then(function (m) {
      return m || fetch(req).then(function (res) {
        if (res.ok) { var copy = res.clone(); caches.open(VERSION).then(function (c) { c.put(req, copy); }); }
        return res;
      }).catch(function () { return caches.match("index.html"); });
    })
  );
});
