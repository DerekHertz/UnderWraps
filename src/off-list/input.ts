import { z } from "zod";
import type { OffListGiftId } from "@/db/ids";
import { linkField, NOTE_MAX, TITLE_MAX } from "@/items/input";

// The one parser for a gift bought off someone's list (DER-90): the form's instant errors, and the
// server action's check that counts. The limits are the wish's, which the table's checks back up.

export const OFF_LIST_FIELDS = ["title", "url", "note"] as const;
export type OffListField = (typeof OFF_LIST_FIELDS)[number];
export type OffListFormValues = Record<OffListField, string>;

export const offListInput = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, "Say what you got.")
      .max(TITLE_MAX, `Use ${TITLE_MAX} characters or fewer.`),
    url: linkField(false),
    note: z
      .string()
      .trim()
      .max(NOTE_MAX, `Use ${NOTE_MAX} characters or fewer.`)
      .transform((note) => note || null),
  })
  .brand<"OffListInput">();

export type OffListInput = z.output<typeof offListInput>;

export type OffListFieldErrors = Partial<Record<OffListField, string>>;

export function offListFieldErrors(error: z.ZodError): OffListFieldErrors {
  const errors: OffListFieldErrors = {};
  for (const issue of error.issues) {
    const field = issue.path[0];
    if (typeof field === "string" && (OFF_LIST_FIELDS as readonly string[]).includes(field)) {
      errors[field as OffListField] ??= issue.message;
    }
  }
  return errors;
}

export function offListFormValues(formData: FormData): OffListFormValues {
  const text = (field: OffListField) => {
    const value = formData.get(field);
    return typeof value === "string" ? value : "";
  };
  return { title: text("title"), url: text("url"), note: text("note") };
}

export const offListGiftIdInput = z.uuid().transform((id) => id.toLowerCase() as OffListGiftId);
