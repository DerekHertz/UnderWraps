import { seasonBootScript, type Season } from "./season";

/** Sets html[data-season] before first paint. Render it once, early in <body>. */
export function SeasonScript({ fallback }: { fallback: Season }) {
  return <script dangerouslySetInnerHTML={{ __html: seasonBootScript(fallback) }} />;
}
