import Link from "next/link";
import type { FamilyId } from "@/db/ids";
import { getFamilyHome } from "@/family/queries";
import { buttonClasses } from "@/ui/Button";
import { Icon } from "@/ui/icons";
import { MiniBundle } from "@/ui/MiniBundle";

/**
 * Minimal family home for #5: the family name, who is in it, and the way to invite more people.
 * #8 replaces the member list with the real home (tiles, open counts, kids first).
 */
export async function FamilyHome({ familyId }: { familyId: FamilyId }) {
  const { family, viewerId, members } = await getFamilyHome(familyId);
  const count = members.length === 1 ? "Just you so far." : `${members.length} people so far.`;
  return (
    <main className="mx-auto grid w-full max-w-[880px] gap-8 px-4 pt-4 pb-16 laptop:px-12 laptop:pt-8">
      <section className="grid gap-2">
        <h1>The {family.name} family</h1>
        <p className="text-lead text-ink-2">{count}</p>
      </section>
      <section aria-labelledby="members-heading" className="grid gap-2">
        <h2 id="members-heading" className="font-display text-section">
          Everyone
        </h2>
        <ul aria-label="Family members" className="grid">
          {members.map((member) => (
            <li
              key={member.id}
              className="flex min-h-[72px] items-center gap-4 border-b-2 border-line py-2"
            >
              <MiniBundle personId={member.id} name={member.displayName} />
              <span className="font-bold">{member.displayName}</span>
              {member.id === viewerId && <span className="text-ink-2">You</span>}
            </li>
          ))}
        </ul>
      </section>
      <section className="grid gap-3 rounded-lg bg-cobalt-pale p-[18px] laptop:grid-cols-[1fr_auto] laptop:items-center">
        <div>
          <h2 className="font-display text-section">Someone missing?</h2>
          <p className="mt-0.5 text-label text-ink-2">
            Drop the invite link in the family chat. It only works for the {family.name} family.
          </p>
        </div>
        <Link href="/settings" className={buttonClasses("secondary")}>
          <Icon name="copy" />
          <span>Get invite link</span>
        </Link>
      </section>
    </main>
  );
}
