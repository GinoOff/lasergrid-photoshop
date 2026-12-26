/* The 55 built-in artboard formats. */
(function (root) {
  const LG = (root.LG = root.LG || {});

  const CATEGORIES = [
    ["paper", "Paper"], ["print", "Print"], ["social", "Social"], ["screen", "Screen"], ["ads", "Advertising"], ["ratio", "Proportions"],
  ];

  const DATA = {
    paper: [
      ["A0", 841, 1189, "mm"], ["A1", 594, 841, "mm"], ["A2", 420, 594, "mm"], ["A3", 297, 420, "mm"], ["A4", 210, 297, "mm"],
      ["A5", 148, 210, "mm"], ["A6", 105, 148, "mm"], ["B4", 250, 353, "mm"], ["B5", 176, 250, "mm"],
      ["Letter", 8.5, 11, "in"], ["Legal", 8.5, 14, "in"], ["Tabloid", 11, 17, "in"], ["DL Envelope", 220, 110, "mm"],
    ],
    print: [
      ["Business Card EU", 85, 55, "mm"], ["Business Card US", 3.5, 2, "in"], ["Postcard", 148, 105, "mm"], ["Square Flyer", 210, 210, "mm"],
      ["Bookmark", 50, 200, "mm"], ["Poster 50 × 70", 50, 70, "cm"], ["Poster 70 × 100", 70, 100, "cm"], ["Poster 24 × 36", 24, 36, "in"],
    ],
    social: [
      ["Instagram Square Post", 1080, 1080], ["Instagram Portrait Post", 1080, 1350], ["Instagram Landscape Post", 1080, 566],
      ["Instagram Grid 3:4", 1080, 1440], ["Instagram Story / Reel", 1080, 1920], ["Facebook Post", 1200, 630], ["Facebook Cover", 851, 315],
      ["Facebook Event Cover", 1920, 1005], ["X Post", 1600, 900], ["X Header", 1500, 500], ["LinkedIn Post", 1200, 627],
      ["LinkedIn Banner", 1584, 396], ["Pinterest Pin", 1000, 1500], ["TikTok Video", 1080, 1920], ["YouTube Thumbnail", 1280, 720],
      ["YouTube Channel Art", 2560, 1440],
    ],
    screen: [
      ["Full HD", 1920, 1080], ["4K UHD", 3840, 2160], ["Desktop", 1440, 1024], ["Laptop", 1366, 768], ["Tablet", 834, 1194],
      ["Phone", 390, 844], ["Presentation 4:3", 1024, 768], ["Email Header", 600, 200],
    ],
    ads: [
      ["Medium Rectangle", 300, 250], ["Leaderboard", 728, 90], ["Wide Skyscraper", 160, 600], ["Half Page", 300, 600],
      ["Billboard", 970, 250], ["Mobile Banner", 320, 50],
    ],
    ratio: [
      ["Square 1:1", 1500, 1500], ["Portrait 4:5", 1200, 1500], ["Landscape 5:4", 1500, 1200], ["Landscape 3:2", 1500, 1000],
    ],
  };

  const FORMATS = [];
  for (const [category] of CATEGORIES) {
    for (const [name, w, h, unit] of DATA[category]) {
      FORMATS.push({ id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"), name, w, h, unit: unit || "px", category });
    }
  }

  /* Formats whose name, category or size, in either language, contains every word of the query. */
  function find(formats, query, category) {
    const words = String(query || "").toLowerCase().split(/\s+/).filter(Boolean);
    const label = (c) => (CATEGORIES.find((k) => k[0] === c) || ["", ""])[1];
    return formats.filter((f) => {
      if (category && category !== "all" && f.category !== category) return false;
      const { t } = LG.i18n;
      const text = `${f.name} ${label(f.category)} ${t(f.name)} ${t(label(f.category))} ${f.w}x${f.h} ${f.w} × ${f.h} ${f.unit}`.toLowerCase();
      return words.every((w) => text.includes(w));
    });
  }

  LG.formats = { CATEGORIES, FORMATS, find };
})(typeof window !== "undefined" ? window : globalThis);
