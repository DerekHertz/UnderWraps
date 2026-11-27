import { ImageResponse } from "next/og";

// The installed app's icon (#59): the placeholder branding's cobalt, butter and tomato as a
// wrapped present. Everything sits in the middle 60%, inside the safe zone of a maskable icon, so a
// launcher can crop it to a circle or squircle.
const COBALT = "#2d4cb3";
const BUTTER = "#f4cb4f";
const TOMATO = "#e2583e";

export const ICON_SIZES = [192, 512] as const;
export type IconSize = (typeof ICON_SIZES)[number];

export function appIcon(size: IconSize): ImageResponse {
  const u = size / 100;
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: COBALT,
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
        {/* The bow. */}
        <div style={{ display: "flex", gap: 2 * u, marginBottom: -1 * u }}>
          <div
            style={{
              width: 12 * u,
              height: 9 * u,
              borderRadius: 6 * u,
              border: `${3 * u}px solid ${TOMATO}`,
            }}
          />
          <div
            style={{
              width: 12 * u,
              height: 9 * u,
              borderRadius: 6 * u,
              border: `${3 * u}px solid ${TOMATO}`,
            }}
          />
        </div>
        {/* The lid and the box, tied with a ribbon. */}
        <div
          style={{
            width: 54 * u,
            height: 12 * u,
            borderRadius: 3 * u,
            background: BUTTER,
            display: "flex",
            justifyContent: "center",
          }}
        >
          <div style={{ width: 8 * u, height: "100%", background: TOMATO }} />
        </div>
        <div
          style={{
            width: 46 * u,
            height: 30 * u,
            marginTop: 2 * u,
            borderRadius: 3 * u,
            background: BUTTER,
            display: "flex",
            justifyContent: "center",
          }}
        >
          <div style={{ width: 8 * u, height: "100%", background: TOMATO }} />
        </div>
      </div>
    </div>,
    { width: size, height: size },
  );
}
