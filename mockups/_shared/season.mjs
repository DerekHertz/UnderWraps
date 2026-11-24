// Seasonal accent layer, shared by every direction.
// data-season="xmas" turns on the festive touches (lights, sprigs, snow-glow); "off" is the plain base.
// data-occasion picks the event banner. The toggle on the family home flips only the festive touches;
// ?season=off shows the plain base as it would look in February, for Maya's birthday.
export const seasonHead = `<script>(()=>{const off=new URLSearchParams(location.search).get("season")==="off",d=document.documentElement.dataset;d.season=off?"off":"xmas";d.occasion=off?"bday":"xmas"})()</script>
<link rel="stylesheet" href="../_shared/season.css">`;
export const pageScript = `<script src="../_shared/page.js" defer></script>`;
