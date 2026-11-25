import { z } from "zod";
import type { FamilyId, InviteToken } from "@/db/ids";

// Parsers for everything a family action or page takes from the client (form fields, URL params).
// Shapes only: who may act on a family is decided from the session, never from these values.

export const familyNameInput = z
  .string({ error: "Give your family a name." })
  .trim()
  .min(1, "Give your family a name.")
  .max(80, "Keep the name under 80 characters.");

/** 32 random bytes as base64url, matching `invites_token_format`. Anything else is not a token. */
export const inviteTokenInput = z
  .string()
  .regex(/^[A-Za-z0-9_-]{43}$/)
  .transform((token) => token as InviteToken);

export const familyIdInput = z.uuid().transform((id) => id as FamilyId);
