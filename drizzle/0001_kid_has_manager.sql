-- Custom migration (drizzle-kit generate --custom): a kid member must have at
-- least one manager. Foreign keys can't express "at least one child row", so
-- this is a deferred constraint trigger, checked at commit. Create a kid and
-- its kid_managers row in the same transaction; deleting a kid's last manager
-- (the link, or the adult member) is rejected unless the kid goes too.
--
-- Concurrency: under READ COMMITTED, two transactions that each remove a
-- different manager of the same kid would both still see the other's link
-- (uncommitted delete) and both commit, leaving the kid unmanaged. So every
-- check first locks the kid's members row (FOR NO KEY UPDATE, which does not
-- block foreign-key checks). The lock is held to commit, so checks for the same
-- kid run one at a time, and the count below is a fresh READ COMMITTED snapshot
-- taken after the lock, which includes any removal committed by the previous
-- holder.
CREATE FUNCTION "kid_has_manager"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
	kid uuid;
BEGIN
	IF TG_TABLE_NAME = 'members' THEN
		kid := NEW.id;
	ELSE
		kid := OLD.kid_member_id;
	END IF;
	PERFORM 1 FROM "members" WHERE "id" = kid AND "kind" = 'kid' FOR NO KEY UPDATE;
	IF NOT FOUND THEN
		RETURN NULL; -- the kid is gone (or is no longer a kid): nothing to manage
	END IF;
	IF NOT EXISTS (SELECT 1 FROM "kid_managers" WHERE "kid_member_id" = kid) THEN
		RAISE EXCEPTION 'kid member % must have at least one manager', kid
			USING ERRCODE = 'check_violation', CONSTRAINT = 'kid_has_manager';
	END IF;
	RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "members_kid_has_manager"
	AFTER INSERT OR UPDATE OF "kind" ON "members"
	DEFERRABLE INITIALLY DEFERRED
	FOR EACH ROW WHEN (NEW."kind" = 'kid')
	EXECUTE FUNCTION "kid_has_manager"();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "kid_managers_kid_has_manager"
	AFTER DELETE OR UPDATE ON "kid_managers"
	DEFERRABLE INITIALLY DEFERRED
	FOR EACH ROW
	EXECUTE FUNCTION "kid_has_manager"();
