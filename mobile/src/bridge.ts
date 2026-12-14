// Bridge between the editor (inside the WebView) and the shared host (shared/host.js).
// The page calls window.SketchDocHost.call(method, payload); we answer with injectJavaScript.
export const BRIDGE_JS = `
(function () {
  if (window.SketchDocHost) return;
  var pending = {}; var seq = 0;
  window.__sdReply = function (id, ok, value) {
    var p = pending[id]; if (!p) return; delete pending[id];
    if (ok) p.resolve(value); else p.reject(new Error(value));
  };
  window.SketchDocHost = {
    call: function (method, payload) {
      return new Promise(function (resolve, reject) {
        var id = ++seq; pending[id] = { resolve: resolve, reject: reject };
        window.ReactNativeWebView.postMessage(JSON.stringify({ id: id, method: method, payload: payload === undefined ? null : payload }));
      });
    }
  };
})();
true;
`;

export type BridgeRequest = { id: number; method: string; payload: unknown };

export function parseRequest(raw: string): BridgeRequest | null {
  try {
    const m = JSON.parse(raw);
    if (m && typeof m.id === 'number' && typeof m.method === 'string') return m as BridgeRequest;
  } catch { /* not ours */ }
  return null;
}

/** JS to run inside the page to settle request `id`. JSON.stringify twice → safe string literal. */
export function replyScript(id: number, ok: boolean, value: unknown): string {
  const json = JSON.stringify(value === undefined ? null : value);
  return `window.__sdReply(${id}, ${ok ? 'true' : 'false'}, JSON.parse(${JSON.stringify(json)})); true;`;
}
