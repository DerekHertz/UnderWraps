// Mockup-only page behaviour shared by all directions: the festive-touches toggle and the family-home filters.
(() => {
  const root = document.documentElement;
  for (const t of document.querySelectorAll("[data-season-toggle]")) {
    const sync = () => t.setAttribute("aria-pressed", String(root.dataset.season === "xmas"));
    sync();
    t.addEventListener("click", () => {
      root.dataset.season = root.dataset.season === "xmas" ? "off" : "xmas";
      sync();
    });
  }

  const chips = document.querySelectorAll("[data-filter]");
  for (const chip of chips) {
    chip.addEventListener("click", () => {
      const f = chip.dataset.filter;
      for (const c of chips) c.setAttribute("aria-pressed", String(c === chip));
      for (const li of document.querySelectorAll("[data-person]")) {
        li.hidden = f === "all" ? false : f === "needs" ? !("needs" in li.dataset) : !("mine" in li.dataset);
      }
      for (const sec of document.querySelectorAll("[data-group]")) {
        sec.hidden = !sec.querySelector("[data-person]:not([hidden])");
      }
    });
  }
})();
