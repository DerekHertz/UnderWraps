import { z } from "zod";
import type { ItemId } from "@/db/ids";

// The one wish parser: the editor form's instant errors, and the server actions' check that counts.

export const TITLE_MAX = 120;
export const NOTE_MAX = 500;
export const URL_MAX = 2048;
/** $1,000,000: far below the int4 column's limit. */
export const PRICE_MAX_CENTS = 100_000_000;

export const ITEM_FIELDS = ["title", "url", "price", "note", "image"] as const;
export type ItemField = (typeof ITEM_FIELDS)[number];
export type ItemFormValues = Record<ItemField, string> & { priority: boolean };

const HAS_SCHEME = /^[a-z][a-z\d+.-]*:/i;

/**
 * An absolute http(s) URL, or null. A bare "rei.com/x" gets https://. Any other scheme, a username
 * or password, and hosts without a dot are refused.
 */
export function normalizeProductUrl(raw: string): string | null {
  const text = raw.trim();
  if (!text || /\s/.test(text)) return null;
  let url: URL;
  try {
    url = new URL(HAS_SCHEME.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  if (!url.hostname.includes(".") || url.hostname.endsWith(".")) return null;
  return url.href;
}

const DOLLARS = /^\$?\s*(\d{1,3}(?:,\d{3})+|\d+)?(?:\.(\d{0,2}))?$/;

export type PriceParse =
  { ok: true; cents: number | null } | { ok: false; reason: "negative" | "format" | "too-big" };

/** "$24.99", "24.99", "1,299", ".5", "24." and "24" as whole cents; blank is no price. */
export function parsePriceCents(raw: string): PriceParse {
  const text = raw.trim();
  if (!text) return { ok: true, cents: null };
  if (/^-|^\$\s*-/.test(text)) return { ok: false, reason: "negative" };
  const match = DOLLARS.exec(text);
  if (!match || (match[1] === undefined && !match[2])) {
    return { ok: false, reason: "format" };
  }
  const whole = Number((match[1] ?? "0").replaceAll(",", ""));
  const fraction = Number((match[2] ?? "").padEnd(2, "0"));
  const cents = whole * 100 + fraction;
  if (!Number.isSafeInteger(cents) || cents > PRICE_MAX_CENTS) {
    return { ok: false, reason: "too-big" };
  }
  return { ok: true, cents };
}

export function priceFieldText(priceCents: number | null): string {
  if (priceCents === null) return "";
  const whole = Math.floor(priceCents / 100);
  const cents = priceCents % 100;
  return cents === 0 ? String(whole) : `${whole}.${String(cents).padStart(2, "0")}`;
}

export const LINK_TOO_LONG = `That link is too long. Use ${URL_MAX.toLocaleString("en-US")} characters or fewer.`;

const PRICE_MESSAGES = {
  negative: "Price can't be negative.",
  format: "Enter a price like 24.99.",
  "too-big": "That price is too high.",
} as const;

/** Blank is no link (#90) unless `required`: an imported draft is its link. */
export function linkField(required: boolean) {
  return z.string().transform((raw, ctx) => {
    const text = raw.trim();
    if (!text && !required) return null;
    const url = text.length > URL_MAX ? null : normalizeProductUrl(text);
    if (url !== null && url.length <= URL_MAX) return url;
    ctx.addIssue({
      code: "custom",
      message: !text
        ? "Paste a link to the product."
        : text.length > URL_MAX || url !== null
          ? LINK_TOO_LONG
          : "Paste a web link that starts with https://",
    });
    return z.NEVER;
  });
}

function wishInput<Link extends z.ZodType<string | null, string>>(url: Link) {
  return z
    .object({
      title: z
        .string()
        .trim()
        .min(1, "Say what it is.")
        .max(TITLE_MAX, `Use ${TITLE_MAX} characters or fewer.`),
      url,
      price: z.string().transform((raw, ctx) => {
        const price = parsePriceCents(raw);
        if (!price.ok) {
          ctx.addIssue({ code: "custom", message: PRICE_MESSAGES[price.reason] });
          return z.NEVER;
        }
        return price.cents;
      }),
      note: z
        .string()
        .trim()
        .max(NOTE_MAX, `Use ${NOTE_MAX} characters or fewer.`)
        .transform((note) => note || null),
      image: z.string().transform((raw, ctx) => {
        if (!raw.trim()) return null;
        const url = normalizeProductUrl(raw);
        if (url === null || url.length > URL_MAX) {
          ctx.addIssue({
            code: "custom",
            message: "Paste an image link that starts with https://",
          });
          return z.NEVER;
        }
        return url;
      }),
      priority: z.boolean(),
    })
    .transform(({ price, image, ...rest }) => ({ ...rest, priceCents: price, imageUrl: image }))
    .brand<"ItemInput">();
}

export const itemInput = wishInput(linkField(false));
export const draftItemInput = wishInput(linkField(true));

export type ItemInput = z.output<typeof itemInput>;

export type ItemFieldErrors = Partial<Record<ItemField, string>>;

export function itemFieldErrors(error: z.ZodError): ItemFieldErrors {
  const errors: ItemFieldErrors = {};
  for (const issue of error.issues) {
    const field = issue.path[0];
    if (typeof field === "string" && (ITEM_FIELDS as readonly string[]).includes(field)) {
      errors[field as ItemField] ??= issue.message;
    }
  }
  return errors;
}

/** Browsers send a checkbox only when ticked, so `priority` is its presence. */
export function itemFormValues(formData: FormData): ItemFormValues {
  const text = (field: ItemField) => {
    const value = formData.get(field);
    return typeof value === "string" ? value : "";
  };
  return {
    title: text("title"),
    url: text("url"),
    price: text("price"),
    note: text("note"),
    image: text("image"),
    priority: formData.has("priority"),
  };
}

export const itemIdInput = z.uuid().transform((id) => id as ItemId);
