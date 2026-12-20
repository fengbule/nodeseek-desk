/* Cross-browser WebExtension API shim (Chrome / Edge / Firefox) */
(() => {
  const ns = (globalThis.NSCodex = globalThis.NSCodex || {});
  const api = typeof globalThis.browser !== "undefined" ? globalThis.browser : globalThis.chrome;
  const isPromiseApi = typeof globalThis.browser !== "undefined";

  ns.ext = api;

  function callApi(fn, ctx, ...args) {
    if (isPromiseApi) {
      return Promise.resolve().then(() => fn.apply(ctx, args));
    }
    return new Promise((resolve, reject) => {
      try {
        fn.call(ctx, ...args, (result) => {
          const err = api.runtime && api.runtime.lastError;
          if (err) {
            reject(new Error(err.message || String(err)));
            return;
          }
          resolve(result);
        });
      } catch (e) {
        reject(e);
      }
    });
  }

  ns.storageGet = (keys) => callApi(api.storage.local.get, api.storage.local, keys);
  ns.storageSet = (obj) => callApi(api.storage.local.set, api.storage.local, obj);
  ns.sendMessage = (message) => callApi(api.runtime.sendMessage, api.runtime, message);
  ns.tabsQuery = (queryInfo) => callApi(api.tabs.query, api.tabs, queryInfo);
  ns.tabsSendMessage = (tabId, message) => callApi(api.tabs.sendMessage, api.tabs, tabId, message);
  ns.tabsCreate = (createProps) => callApi(api.tabs.create, api.tabs, createProps);
})();
