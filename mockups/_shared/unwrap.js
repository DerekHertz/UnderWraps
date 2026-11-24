// Mockup-only behaviour shared by all three directions.
// Click / Enter / Space on a gift tile plays the unwrap (CSS, per direction),
// then opens the detail dialog (bottom sheet on phone via CSS).
// Reduced motion: no unwrap, dialog appears with a short crossfade.
(() => {
  const dialog = document.getElementById("gift-detail");
  if (!dialog) return;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  let opener = null;

  const fill = (data) => {
    for (const el of dialog.querySelectorAll("[data-slot]")) {
      const v = data[el.dataset.slot] || "";
      el.textContent = v;
      el.hidden = !v;
    }
    const claim = data.claim || "";
    const kind = claim === "me" ? "me" : claim ? "other" : "none";
    const tpl = document.getElementById(`claim-${kind}`);
    const slot = dialog.querySelector("[data-claim-slot]");
    slot.innerHTML = tpl ? tpl.innerHTML.replaceAll("{name}", claim) : "";
  };

  document.addEventListener("click", (e) => {
    const tile = e.target.closest("[data-gift]");
    if (!tile || tile.classList.contains("is-unwrapping")) return;
    opener = tile;
    const ms = reduce.matches ? 0 : parseInt(getComputedStyle(tile).getPropertyValue("--unwrap-ms")) || 600;
    tile.classList.add("is-unwrapping");
    fill(tile.dataset);
    setTimeout(() => dialog.showModal(), ms);
  });

  dialog.addEventListener("click", (e) => {
    if (e.target === dialog || e.target.closest("[data-close]")) dialog.close();
  });

  dialog.addEventListener("close", () => {
    if (!opener) return;
    opener.classList.remove("is-unwrapping");
    opener.focus();
    opener = null;
  });
})();
