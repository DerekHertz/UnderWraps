"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { cx } from "./cx";

/**
 * A wish's product picture, hot-linked from the shop: a plain <img> in a fixed box, sent with no
 * referrer and loaded lazily. Missing or broken, the box goes away entirely and `fallback` (often
 * nothing) shows instead, so the tile or card looks exactly as it does without a picture.
 *
 * Not next/image: that would fetch every shop's image through our own server.
 */
export function ProductImage({
  src,
  className,
  fit = "contain",
  fallback = null,
}: {
  src: string | null | undefined;
  /** The box: size or aspect ratio, radius. */
  className?: string;
  /** contain: the whole picture, inside the box. cover: the box filled, edges cropped (bundles). */
  fit?: "contain" | "cover";
  fallback?: ReactNode;
}) {
  const [broken, setBroken] = useState<string | null>(null);
  const img = useRef<HTMLImageElement>(null);

  // An image that failed before hydration fired its error event before React listened for it.
  useEffect(() => {
    const el = img.current;
    if (src && el?.complete && el.naturalWidth === 0) setBroken(src);
  }, [src]);

  if (!src || broken === src) return fallback;
  return (
    <span className={cx("block overflow-hidden bg-surface", className)} data-product-image="">
      {/* eslint-disable-next-line @next/next/no-img-element -- see above: never proxy shop images */}
      <img
        ref={img}
        src={src}
        alt=""
        referrerPolicy="no-referrer"
        loading="lazy"
        decoding="async"
        onError={() => setBroken(src)}
        className={cx("size-full", fit === "cover" ? "object-cover" : "object-contain")}
      />
    </span>
  );
}
