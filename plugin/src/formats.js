/* The 55 built-in artboard formats. */
(function (root) {
  const LG = (root.LG = root.LG || {});

  const CATEGORIES = [
    ["paper", "Carta"], ["print", "Stampa"], ["social", "Social"], ["screen", "Schermo"], ["ads", "Pubblicità"], ["ratio", "Proporzioni"],
  ];

  const DATA = {
    paper: [
      ["A0", 841, 1189, "mm"], ["A1", 594, 841, "mm"], ["A2", 420, 594, "mm"], ["A3", 297, 420, "mm"], ["A4", 210, 297, "mm"],
      ["A5", 148, 210, "mm"], ["A6", 105, 148, "mm"], ["B4", 250, 353, "mm"], ["B5", 176, 250, "mm"],
      ["Letter", 8.5, 11, "in"], ["Legal", 8.5, 14, "in"], ["Tabloid", 11, 17, "in"], ["Busta DL", 220, 110, "mm"],
    ],
    print: [
      ["Biglietto da visita EU", 85, 55, "mm"], ["Biglietto da visita US", 3.5, 2, "in"], ["Cartolina", 148, 105, "mm"], ["Volantino quadrato", 210, 210, "mm"],
      ["Segnalibro", 50, 200, "mm"], ["Manifesto 50 × 70", 50, 70, "cm"], ["Manifesto 70 × 100", 70, 100, "cm"], ["Manifesto 24 × 36", 24, 36, "in"],
    ],
    social: [
      ["Instagram quadrato", 1080, 1080], ["Instagram verticale", 1080, 1350], ["Instagram orizzontale", 1080, 566],
      ["Instagram griglia 3:4", 1080, 1440], ["Instagram storia / reel", 1080, 1920], ["Facebook post", 1200, 630], ["Facebook copertina", 851, 315],
      ["Facebook evento", 1920, 1005], ["X post", 1600, 900], ["X intestazione", 1500, 500], ["LinkedIn post", 1200, 627],
      ["LinkedIn banner", 1584, 396], ["Pinterest pin", 1000, 1500], ["TikTok video", 1080, 1920], ["YouTube miniatura", 1280, 720],
      ["YouTube canale", 2560, 1440],
    ],
    screen: [
      ["Full HD", 1920, 1080], ["4K UHD", 3840, 2160], ["Desktop", 1440, 1024], ["Portatile", 1366, 768], ["Tablet", 834, 1194],
      ["Telefono", 390, 844], ["Presentazione 4:3", 1024, 768], ["Testata email", 600, 200],
    ],
    ads: [
      ["Rettangolo medio", 300, 250], ["Leaderboard", 728, 90], ["Skyscraper largo", 160, 600], ["Mezza pagina", 300, 600],
      ["Billboard", 970, 250], ["Banner mobile", 320, 50],
    ],
    ratio: [
      ["Quadrato 1:1", 1500, 1500], ["Verticale 4:5", 1200, 1500], ["Orizzontale 5:4", 1500, 1200], ["Orizzontale 3:2", 1500, 1000],
    ],
  };

  const FORMATS = [];
  for (const [category] of CATEGORIES) {
    for (const [name, w, h, unit] of DATA[category]) {
      FORMATS.push({ id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"), name, w, h, unit: unit || "px", category });
    }
  }

  /* Formats whose name, category or size contains every word of the query. */
  function find(formats, query, category) {
    const words = String(query || "").toLowerCase().split(/\s+/).filter(Boolean);
    const label = (c) => (CATEGORIES.find((k) => k[0] === c) || ["", ""])[1];
    return formats.filter((f) => {
      if (category && category !== "all" && f.category !== category) return false;
      const text = `${f.name} ${label(f.category)} ${f.w}x${f.h} ${f.w} × ${f.h} ${f.unit}`.toLowerCase();
      return words.every((w) => text.includes(w));
    });
  }

  LG.formats = { CATEGORIES, FORMATS, find };
})(typeof window !== "undefined" ? window : globalThis);
