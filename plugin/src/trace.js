/*
 * A short record of what the plugin was doing, written to disk before each step. A crash takes
 * Photoshop down with everything in memory, so this file is the only way to tell what caused it.
 */
(function (root) {
  const LG = (root.LG = root.LG || {});
  const FILE = "plugin-data:/last-run.txt", KEEP = 60, IDLE = "idle";

  function createTrace(fs) {
    const lines = [];
    let previous = [];
    try { previous = String(fs.readFileSync(FILE, { encoding: "utf-8" })).split("\n").filter(Boolean); } catch (e) { /* first run */ }

    const write = () => { try { fs.writeFileSync(FILE, lines.join("\n") + "\n", { encoding: "utf-8" }); } catch (e) { /* tracing must never get in the way */ } };

    function step(text) {
      /* Repeated idle marks say nothing new. */
      if (text === IDLE && lines[lines.length - 1] === IDLE) return;
      lines.push(text);
      if (lines.length > KEEP) lines.splice(1, lines.length - KEEP);
      write();
    }

    const last = previous[previous.length - 1];
    return { step, idle: () => step(IDLE), lines, previous, interrupted: previous.length > 0 && last !== IDLE };
  }

  LG.createTrace = createTrace;
  /* Replaced at startup; until then steps go nowhere. */
  LG.trace = { step() {}, idle() {}, lines: [], previous: [], interrupted: false };
})(typeof window !== "undefined" ? window : globalThis);
