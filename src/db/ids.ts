import { randomBytes } from "node:crypto";

declare const brand: unique symbol;
type Brand<T, Name extends string> = T & { readonly [brand]: Name };

// Every id is a uuid string at runtime; the brand stops one kind of id being
// passed where another is expected (e.g. an ItemId as a viewer's MemberId).
// Values come from database rows, so nothing outside src/db needs to mint them.
export type FamilyId = Brand<string, "FamilyId">;
export type MemberId = Brand<string, "MemberId">;
export type ListId = Brand<string, "ListId">;
export type ItemId = Brand<string, "ItemId">;
export type ClaimId = Brand<string, "ClaimId">;
export type InviteId = Brand<string, "InviteId">;
export type DraftId = Brand<string, "DraftId">;
export type OffListGiftId = Brand<string, "OffListGiftId">;

/** 32 random bytes as base64url: 256 bits, always 43 chars (see `invites_token_format`). */
export type InviteToken = Brand<string, "InviteToken">;

export function newInviteToken(): InviteToken {
  return randomBytes(32).toString("base64url") as InviteToken;
}
