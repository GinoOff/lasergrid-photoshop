/* Saved presets and panel settings, kept in the plugin's local storage. */
(function (root) {
  const LG = (root.LG = root.LG || {});
  const KEY = "keyline.v1";
  /* Presets saved while the plugin was called LaserGrid. */
  const OLD_KEY = "lasergrid.v1";
  const EMPTY = { grids: [], formats: [], unit: "px", language: "en", ppi: null, tab: "grids" };

  function createStore(storage) {
    let data = Object.assign({}, EMPTY);
    try {
      const saved = JSON.parse(storage.getItem(KEY) || storage.getItem(OLD_KEY) || "{}");
      if (saved && typeof saved === "object") data = Object.assign(data, saved);
    } catch (e) { /* unreadable settings: start afresh */ }
    if (!Array.isArray(data.grids)) data.grids = [];
    if (!Array.isArray(data.formats)) data.formats = [];

    const save = () => storage.setItem(KEY, JSON.stringify(data));
    const id = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

    return {
      get: (key) => data[key],
      set(key, value) { data[key] = value; save(); },
      add(list, item) { data[list] = data[list].concat([Object.assign({ id: id() }, item)]); save(); },
      remove(list, itemId) { data[list] = data[list].filter((x) => x.id !== itemId); save(); },
    };
  }

  LG.createStore = createStore;
})(typeof window !== "undefined" ? window : globalThis);
