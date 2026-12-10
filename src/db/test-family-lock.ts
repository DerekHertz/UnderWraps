// Test-only: makes the database reject any write to a family's rows by a transaction that doesn't
// hold that family's row in the mode the write needs (src/family/lock.ts). lockFamily records what
// it holds in the transaction-local setting app.family_lock ("<rank>:<mode>:<family id>"); the
// trigger compares the row's family with it. Cascades are checked too, so a family's deletion
// must hold "delete", and a member's must hold "membership".
import { sql } from "drizzle-orm";
import type { Db } from "./client";

const ORDINARY = ["items", "claims", "claim_contributors", "wish_drafts", "off_list_gifts"];
const MEMBERSHIP = ["members", "kid_managers", "invites", "lists"];

export async function installFamilyLockGuard(db: Db) {
  await db.execute(sql`
    create or replace function family_lock_guard() returns trigger language plpgsql as $$
    declare
      row_family uuid;
      held text := coalesce(current_setting('app.family_lock', true), '');
      needed int;
    begin
      if tg_table_name = 'families' then
        if tg_op = 'INSERT' then return new; end if; -- nobody else can see a new family
        row_family := old.id;
        needed := case tg_op when 'DELETE' then 3 else 2 end;
      else
        row_family := case tg_op when 'DELETE' then old.family_id else new.family_id end;
        -- Renaming a member or editing a wish, a draft or an off-list gift is ordinary; adding or removing a member, a
        -- list, a manager link or an invite, or changing anything about a member but their name
        -- (who they are, which family, adult or kid), is a membership change.
        needed := case
          when tg_table_name in ('items', 'claims', 'claim_contributors', 'wish_drafts', 'off_list_gifts') then 1
          when tg_table_name = 'members' and tg_op = 'UPDATE'
            and to_jsonb(new) - 'display_name' = to_jsonb(old) - 'display_name' then 1
          else 2
        end;
      end if;
      if split_part(held, ':', 3) is distinct from row_family::text
        or coalesce(nullif(split_part(held, ':', 1), ''), '0')::int < needed then
        raise exception '% on % in family % without its family lock (needs rank %, holds "%")',
          tg_op, tg_table_name, row_family, needed, held
          using errcode = 'P0001', hint = 'family_lock_guard';
      end if;
      return case tg_op when 'DELETE' then old else new end;
    end;
    $$`);
  for (const table of ["families", ...ORDINARY, ...MEMBERSHIP]) {
    await db.execute(
      sql.raw(`create or replace trigger ${table}_family_lock_guard
        before insert or update or delete on ${table}
        for each row execute function family_lock_guard()`),
    );
  }
}
