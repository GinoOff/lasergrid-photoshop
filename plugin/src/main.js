/* Connects the panel to Photoshop. */
(function () {
  const LG = window.LG;
  let panel = null;
  const run = (name) => { if (panel) panel[name](); };

  /*
   * Comes first: Photoshop can fail in ways a plugin cannot catch when this call is late.
   * It gives the handlers 300 ms, so they start the work and return.
   */
  require("uxp").entrypoints.setup({
    panels: {
      lasergrid: {
        show() {},
        menuItems: [
          { id: "toggleAll", label: "Mostra o nascondi le griglie" },
          { id: "selfTest", label: "Esegui la verifica" },
          { id: "lastRun", label: "Mostra il registro" },
        ],
        invokeMenu(id) { run(id); },
      },
    },
    commands: { toggleGrids: { run() { run("toggleAll"); } } },
  });

  const mount = document.getElementById("app");
  try {
    let fs = null;
    try { fs = require("fs"); } catch (e) { /* works without the trace */ }
    LG.trace = LG.createTrace(fs);
    const uxp = require("uxp"), version = (uxp.host && uxp.host.version) || "?", engine = (uxp.versions && uxp.versions.uxp) || "?";
    LG.trace.step(`LaserGrid 1.1.0, Photoshop ${version}, ${engine}`);
    panel = LG.createPanel(mount, LG.host.createHost(require("photoshop")), LG.createStore(window.localStorage));
    LG.trace.idle();
  } catch (e) {
    LG.trace.step("startup failed: " + ((e && e.stack) || e));
    mount.textContent = "LaserGrid non si è avviato: " + ((e && e.message) || e);
  }
})();
