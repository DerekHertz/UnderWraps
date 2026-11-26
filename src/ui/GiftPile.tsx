import { Children, type ReactNode } from "react";

/**
 * The pile: a grid of WrappedTiles (2 columns on phone, 5 on laptop) where each tile's price sets
 * its footprint, so a list reads like a heap of different presents. Tiles keep the list's order on
 * screen, top wishes first. Pass tiles as children.
 */
export function GiftPile({ children, label }: { children: ReactNode; label?: string }) {
  return (
    // role="list" restores list semantics that Safari drops when list-style is none.
    <ul className="pile" role="list" aria-label={label}>
      {Children.map(children, (child) => (child ? <li>{child}</li> : null))}
    </ul>
  );
}
