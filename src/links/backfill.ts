import { and, asc, eq, gte, isNotNull, sql } from "drizzle-orm";
import type { Db } from "@/db";
import type { FamilyId, ItemId } from "@/db/ids";
import { items } from "@/db/schema";
import { lockFamily } from "@/family/lock";
import { normalizeProductUrl } from "@/items/input";
import type { LinkPreview } from "./parse";

// The one-time sweep behind `pnpm backfill:previews` (#98): wishes saved with a link before link
// autofill could read their page (large pages before #93, say) get the details it finds now. Only
// empty fields fill. A title fills only when it is blank or just the link itself, never over text
// someone typed. A dry run unless `apply`; applied, each wish is its own transaction under its
// family's lock ("write", as for any wish edit), with the wish's row locked and rechecked first:
// a wish whose link changed since the scan is skipped, and a field is written only if it still
// holds what the scan saw, so an edit that lands mid-run is never overwritten. Running it twice
// changes nothing the second time. Shops get one lookup at a time, `delayMs` apart, at most
// `perHostLimit` per host per run. Wishes are handled in `seq` order, and the run stops at the
// first wish whose host is already at the limit: everything before that position was handled,
// nothing from it on was, so resuming there (`from`) never looks a page up twice. The report names
// wishes by id and links by host only: no paths, no queries, no titles. Every query runs in a
// transaction pinned to the app's schema (pinAppSchema), so the login role's own search_path can't
// point it at another schema's `items`.

export type Field = "title" | "price" | "picture";

export type Outcome =
  /** Dry run: what an applied run would set. */
  | "would-fill"
  | "filled"
  /** The lookup failed, or the page had nothing for the empty fields. Nothing written. */
  | "nothing-found"
  /** The link has no host this script can read. Not looked up. */
  | "bad-link"
  /**
   * Applying: since the scan someone changed the link, deleted the wish, or edited every field the
   * lookup would fill. Nothing written.
   */
  | "changed-meanwhile";

export type WishResult = { id: ItemId; host: string | null; outcome: Outcome; fields: Field[] };

export type BackfillReport = {
  apply: boolean;
  /** Wishes with a link this run handled: all of them, or those before `resumeFrom`. */
  scanned: number;
  /** Of those, wishes with nothing to fill. Never looked up. */
  complete: number;
  perHostLimit: number;
  /** The scan started at this position (`seq`), when a run resumed. */
  from?: number;
  /**
   * Set when the run stopped early: the position of the first wish whose host had reached
   * `perHostLimit`. Nothing from it on was looked up; run again with `from` set to it to continue.
   */
  resumeFrom?: number;
  /** With `resumeFrom`: that wish's host. */
  limitHost?: string;
  /** Every wish with something to fill, in the order it was handled. */
  wishes: WishResult[];
};

export type BackfillOptions = {
  apply: boolean;
  /** The page's details, `{}` on any failure. previewUrl (./preview.ts) with its SSRF guards. */
  lookup: (url: string) => Promise<LinkPreview>;
  delayMs?: number;
  perHostLimit?: number;
  /** Scan only wishes at this position (`seq`) or later: a report's `resumeFrom`. */
  from?: number;
  sleep?: (ms: number) => Promise<void>;
};

export const DELAY_MS = 1_500;
export const PER_HOST_LIMIT = 25;

type Row = {
  id: ItemId;
  seq: number;
  familyId: FamilyId;
  url: string;
  title: string;
  priceCents: number | null;
  imageUrl: string | null;
};

const rowColumns = {
  id: items.id,
  seq: items.seq,
  familyId: items.familyId,
  url: items.url,
  title: items.title,
  priceCents: items.priceCents,
  imageUrl: items.imageUrl,
};

/** Blank, or the wish's own link (as typed or normalized): a stand-in, not a name someone chose. */
export function isPlaceholderTitle(title: string, url: string): boolean {
  const text = title.trim();
  if (!text) return true;
  if (text === url) return true;
  const asLink = normalizeProductUrl(text);
  return asLink !== null && (asLink === url || asLink === normalizeProductUrl(url));
}

function isBlank(value: string | null): boolean {
  return value === null || value.trim() === "";
}

/** The fields `row` has empty. */
export function emptyFields(row: Omit<Row, "id" | "seq" | "familyId">): Field[] {
  return [
    ...(isPlaceholderTitle(row.title, row.url) ? (["title"] as const) : []),
    ...(row.priceCents === null ? (["price"] as const) : []),
    ...(isBlank(row.imageUrl) ? (["picture"] as const) : []),
  ];
}

type Fill = { title?: string; priceCents?: number; imageUrl?: string };

/** What `preview` can put in `row`'s empty fields, and nothing else. */
export function fillFor(row: Omit<Row, "id" | "seq" | "familyId">, preview: LinkPreview): Fill {
  const empty = new Set(emptyFields(row));
  const title = preview.title?.trim();
  return {
    ...(empty.has("title") && title && title !== row.title && { title }),
    ...(empty.has("price") &&
      preview.priceCents !== undefined && { priceCents: preview.priceCents }),
    ...(empty.has("picture") && preview.imageUrl && { imageUrl: preview.imageUrl }),
  };
}

function fieldsOf(fill: Fill): Field[] {
  return [
    ...(fill.title !== undefined ? (["title"] as const) : []),
    ...(fill.priceCents !== undefined ? (["price"] as const) : []),
    ...(fill.imageUrl !== undefined ? (["picture"] as const) : []),
  ];
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname || null;
  } catch {
    return null;
  }
}

/** The schema the app's migrations create its tables in (they name it: "public"."users"). */
export const APP_SCHEMA = "public";

/**
 * Pins this transaction's search_path to APP_SCHEMA, so its unqualified table names (drizzle's, and
 * the triggers' it fires) mean the app's tables whatever the login role's own search_path says.
 * Transaction-local, so it holds behind a transaction-mode pooler (Neon's PgBouncer) too.
 */
export async function pinAppSchema(tx: Db): Promise<void> {
  await tx.execute(sql`select set_config('search_path', ${APP_SCHEMA}, true)`);
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function backfillPreviews(db: Db, options: BackfillOptions): Promise<BackfillReport> {
  const delayMs = options.delayMs ?? DELAY_MS;
  const perHostLimit = options.perHostLimit ?? PER_HOST_LIMIT;
  const sleep = options.sleep ?? wait;

  // `seq` is unique across all wishes and never reused, so a position resumes the same order.
  const rows = await db.transaction(
    async (tx) => {
      await pinAppSchema(tx);
      return (await tx
        .select(rowColumns)
        .from(items)
        .where(
          and(
            isNotNull(items.url),
            options.from === undefined ? undefined : gte(items.seq, options.from),
          ),
        )
        .orderBy(asc(items.seq))) as Row[];
    },
    { accessMode: "read only" },
  );

  const report: BackfillReport = {
    apply: options.apply,
    scanned: 0,
    complete: 0,
    perHostLimit,
    ...(options.from !== undefined && { from: options.from }),
    wishes: [],
  };
  const perHost = new Map<string, number>();
  let lookups = 0;

  for (const row of rows) {
    const host = hostOf(row.url);
    const empty = emptyFields(row);
    if (empty.length > 0 && host && (perHost.get(host) ?? 0) >= perHostLimit) {
      // Stop here, not skip: a later wish looked up now would be looked up again on resume.
      report.resumeFrom = row.seq;
      report.limitHost = host;
      break;
    }
    report.scanned++;
    if (empty.length === 0) {
      report.complete++;
      continue;
    }
    const result = (outcome: Outcome, fields: Field[] = []) =>
      report.wishes.push({ id: row.id, host, outcome, fields });
    if (!host) {
      result("bad-link");
      continue;
    }
    if (lookups > 0) await sleep(delayMs);
    lookups++;
    perHost.set(host, (perHost.get(host) ?? 0) + 1);

    const preview = await options.lookup(row.url).catch((): LinkPreview => ({}));
    const fill = fillFor(row, preview);
    const fields = fieldsOf(fill);
    if (fields.length === 0) {
      result("nothing-found");
    } else if (!options.apply) {
      result("would-fill", fields);
    } else {
      const written = await writeFill(db, row, fill);
      if (written.length === 0) result("changed-meanwhile");
      else result("filled", written);
    }
  }
  return report;
}

/**
 * One wish's fill, in its own transaction pinned to the app's schema: the family's row locked for an
 * ordinary write (as withFamilyWrite would), then the wish's own row, then rechecked against `row`,
 * the scan's snapshot from before the lookup. A
 * changed link means the page looked up is no longer the wish's, so nothing is written. Otherwise
 * each field of `fill` is written only if it still holds what the scan saw: a value typed, or
 * cleared, in the meantime stays as the editor left it. The fields written; none when the wish
 * (or family) is gone, its link changed, or every proposed field was edited.
 */
async function writeFill(db: Db, row: Row, fill: Fill): Promise<Field[]> {
  return db.transaction(async (tx) => {
    await pinAppSchema(tx);
    if (!(await lockFamily(tx, row.familyId, "write"))) return [];
    const [fresh] = await tx
      .select(rowColumns)
      .from(items)
      .where(eq(items.id, row.id))
      .for("no key update");
    if (!fresh || fresh.familyId !== row.familyId || fresh.url !== row.url) return [];
    const still: Fill = {
      ...(fill.title !== undefined && fresh.title === row.title && { title: fill.title }),
      ...(fill.priceCents !== undefined &&
        fresh.priceCents === row.priceCents && { priceCents: fill.priceCents }),
      ...(fill.imageUrl !== undefined &&
        fresh.imageUrl === row.imageUrl && { imageUrl: fill.imageUrl }),
    };
    const fields = fieldsOf(still);
    if (fields.length > 0) await tx.update(items).set(still).where(eq(items.id, row.id));
    return fields;
  });
}

const LABEL: Record<Outcome, string> = {
  "would-fill": "would set",
  filled: "set",
  "nothing-found": "nothing found",
  "bad-link": "skipped: unreadable link",
  "changed-meanwhile": "skipped: changed since the lookup",
};

/** The report as lines to print. Wish ids, hosts and field names only. */
export function formatReport(report: BackfillReport): string[] {
  const count = (outcome: Outcome) => report.wishes.filter((w) => w.outcome === outcome).length;
  const fieldCount = (field: Field) =>
    report.wishes.filter(
      (w) => (w.outcome === "filled" || w.outcome === "would-fill") && w.fields.includes(field),
    ).length;
  const lines = [
    report.apply
      ? "Applied: each wish below marked 'set' was written in its own transaction."
      : "Dry run: nothing was written. Review it, then run again with --apply to write it.",
    "",
    `Wishes with a link${report.resumeFrom === undefined ? "" : ", up to the stop"}: ${report.scanned}`,
    `  already complete: ${report.complete}`,
    `  ${report.apply ? "filled" : "would fill"}: ${count(report.apply ? "filled" : "would-fill")}` +
      ` (title ${fieldCount("title")}, price ${fieldCount("price")}, picture ${fieldCount("picture")})`,
    `  nothing found: ${count("nothing-found")}`,
    `  unreadable link: ${count("bad-link")}`,
  ];
  if (report.from !== undefined) lines.splice(2, 0, `Resumed from position ${report.from}.`, "");
  if (report.apply) lines.push(`  changed since the lookup: ${count("changed-meanwhile")}`);
  if (report.wishes.length > 0) {
    lines.push("", "Wish id → host → result:");
    for (const wish of report.wishes) {
      const fields = wish.fields.length > 0 ? ` ${wish.fields.join(", ")}` : "";
      lines.push(`  ${wish.id}  ${wish.host ?? "-"}  ${LABEL[wish.outcome]}${fields}`);
    }
  }
  if (report.resumeFrom !== undefined) {
    lines.push(
      "",
      `Not finished: stopped at position ${report.resumeFrom}, the next wish on ` +
        `${report.limitHost}, which reached the per-host limit of ${report.perHostLimit} lookups. ` +
        "Nothing from there on was looked up.",
      `To continue, run the same command again with --from ${report.resumeFrom} added.`,
    );
  }
  return lines;
}
