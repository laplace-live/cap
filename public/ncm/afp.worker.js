// Web Worker shim for sandbox.bundle.js
// The sandbox bundle expects a browser environment with window.addEventListener.
// We provide a minimal shim that captures its message handler, then bridge
// Worker messages into calls to that handler with a fake event.source that
// posts responses back to the main thread via self.postMessage.

var params = new URLSearchParams(self.location.search);
var rawBase = params.get("cdnBase") || "";
var cdnBase = rawBase ? rawBase.replace(/\/$/, "") + "/assets/js/" : "/ncm/";

// Intercept fetch so the WASM module resolves afp.wasm from the CDN
// instead of relative to self.location (the worker's origin).
var _origFetch = self.fetch;
self.fetch = function (url, opts) {
  if (typeof url === "string" && url.endsWith("afp.wasm")) {
    url = cdnBase + "afp.wasm";
  }
  return _origFetch.call(self, url, opts);
};

var _sandboxHandlers = [];

self.window = {
  addEventListener: function (type, fn) {
    if (type === "message") _sandboxHandlers.push(fn);
  },
};

importScripts(cdnBase + "sandbox.bundle.js");

self.addEventListener("message", function (event) {
  var fakeEvent = {
    data: event.data,
    source: {
      postMessage: function (data) {
        self.postMessage(data);
      },
    },
  };
  for (var i = 0; i < _sandboxHandlers.length; i++) {
    try {
      _sandboxHandlers[i](fakeEvent);
    } catch (_) {
      // WASM module may still be initializing — swallow and let caller retry
    }
  }
});
