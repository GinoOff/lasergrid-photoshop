/* Unit conversion between document pixels and the unit shown in the panel. */
(function (root) {
  const LG = (root.LG = root.LG || {});

  const PER_INCH = { pt: 72, mm: 25.4, cm: 2.54, in: 1 };
  const UNITS = ["px", "pt", "mm", "cm", "in"];
  const DECIMALS = { px: 2, pt: 2, mm: 2, cm: 3, in: 4 };
  const STEP = { px: 1, pt: 1, mm: 1, cm: 0.1, in: 0.05 };

  function toPx(value, unit, ppi) {
    return unit === "px" ? value : (value / PER_INCH[unit]) * ppi;
  }

  function fromPx(px, unit, ppi) {
    return unit === "px" ? px : (px / ppi) * PER_INCH[unit];
  }

  function round(value, unit) {
    const f = Math.pow(10, DECIMALS[unit] === undefined ? 2 : DECIMALS[unit]);
    return Math.round(value * f) / f;
  }

  /* A tidy starting value: whole pixels/points, half millimetres and so on, unless that is too coarse. */
  function tidy(px, unit, ppi) {
    const v = fromPx(px, unit, ppi);
    const grain = { px: 1, pt: 1, mm: 0.5, cm: 0.05, in: 0.02 }[unit];
    return round(v < 4 * grain ? v : Math.round(v / grain) * grain, unit);
  }

  function convert(value, from, to, ppi) {
    return from === to ? value : round(fromPx(toPx(value, from, ppi), to, ppi), to);
  }

  LG.units = { UNITS, STEP, toPx, fromPx, round, tidy, convert };
})(typeof window !== "undefined" ? window : globalThis);
