/* Connects the panel to Photoshop. */
(function () {
  const LG = window.LG;
  const host = LG.host.createHost(require("photoshop"));
  const panel = LG.createPanel(document.getElementById("app"), host, LG.createStore(window.localStorage));
  const actions = { toggleAll: panel.toggleAll, selfTest: panel.selfTest };

  /* Photoshop gives these handlers 300 ms, so they start the work and return. */
  require("uxp").entrypoints.setup({
    panels: {
      lasergrid: {
        show() {},
        menuItems: [
          { id: "toggleAll", label: "Show or Hide All Grids" },
          { id: "selfTest", label: "Run Self-Test" },
        ],
        invokeMenu(id) { if (actions[id]) actions[id](); },
      },
    },
    commands: { toggleGrids: { run() { panel.toggleAll(); } } },
  });
})();
