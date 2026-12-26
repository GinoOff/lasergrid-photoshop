/* Connects the panel to Photoshop. */
(function () {
  const LG = window.LG, { t } = LG.i18n, { entrypoints } = require("uxp");
  let panel = null;
  const run = (name) => { if (panel) panel[name](); };

  const MENU = [["toggleAll", "Show or hide all grids"], ["selfTest", "Run self-test"], ["lastRun", "Show log"]];

  /*
   * Comes first: Photoshop can fail in ways a plugin cannot catch when this call is late.
   * It gives the handlers 300 ms, so they start the work and return.
   */
  entrypoints.setup({
    panels: { keyline: { show() {}, menuItems: MENU.map(([id, label]) => ({ id, label })), invokeMenu(id) { run(id); } } },
    commands: { toggleGrids: { run() { run("toggleAll"); } } },
  });

  function translateMenu() {
    try {
      const items = entrypoints.getPanel("keyline").menuItems;
      MENU.forEach(([id, label]) => { items.getItem(id).label = t(label); });
    } catch (e) { /* the menu stays in English */ }
  }

  const mount = document.getElementById("app");
  try {
    let fs = null;
    try { fs = require("fs"); } catch (e) { /* works without the trace */ }
    LG.trace = LG.createTrace(fs);
    const uxp = require("uxp"), version = (uxp.host && uxp.host.version) || "?", engine = (uxp.versions && uxp.versions.uxp) || "?";
    LG.trace.step(`Keyline 1.3.0, Photoshop ${version}, ${engine}`);
    panel = LG.createPanel(mount, LG.host.createHost(require("photoshop")), LG.createStore(window.localStorage), translateMenu);
    translateMenu();
    LG.trace.idle();
  } catch (e) {
    LG.trace.step("startup failed: " + ((e && e.stack) || e));
    mount.textContent = t("Keyline could not start:") + " " + ((e && e.message) || e);
  }
})();
