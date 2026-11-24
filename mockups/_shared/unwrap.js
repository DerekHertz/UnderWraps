// Mockup-only behaviour shared by all directions.
// Click / Enter / Space on a gift tile plays the unwrap (CSS, per direction) while the rest of the
// list steps back, then opens the detail dialog (bottom sheet on phone via CSS).
// Reduced motion: no unwrap, the dialog appears with a short crossfade.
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
    dialog.dataset.claim = kind;
    const tpl = document.getElementById(`claim-${kind}`);
    const slot = dialog.querySelector("[data-claim-slot]");
    const name = claim.replace(/^(Grandma|Grandpa|Aunt|Auntie|Uncle) /, "");
    slot.innerHTML = tpl ? tpl.innerHTML.replaceAll("{name}", name).replaceAll("{initial}", name.slice(0, 1)) : "";
    const band = dialog.querySelector("[data-paper-slot]");
    if (band) band.setAttribute("class", `${band.dataset.paperSlot} ${data.paper || ""}`);
  };

  document.addEventListener("click", (e) => {
    const tile = e.target.closest("[data-gift]");
    if (!tile || tile.classList.contains("is-unwrapping") || tile.matches("[data-static]")) return;
    opener = tile;
    const ms = reduce.matches ? 0 : parseInt(getComputedStyle(tile).getPropertyValue("--unwrap-ms")) || 600;
    tile.classList.add("is-unwrapping");
    document.body.classList.add("is-opening");
    fill(tile.dataset);
    setTimeout(() => dialog.showModal(), ms);
  });

  dialog.addEventListener("click", (e) => {
    if (e.target === dialog || e.target.closest("[data-close]")) dialog.close();
  });

  dialog.addEventListener("close", () => {
    document.body.classList.remove("is-opening");
    if (!opener) return;
    opener.classList.remove("is-unwrapping");
    opener.focus();
    opener = null;
  });
})();
