import { useId } from "react";
import { groupLabel, type ClaimGroup, type GroupPerson } from "../claim";
import { PersonBundle } from "../cloth/PersonBundle";
import { shortName } from "../gift";

/**
 * The opened wish's group block (mockups/under-wraps-r2 giver.html#open): a group gift's count, then
 * everyone in it, organizer first, each beside a small bundle in their own cloth, the viewer as
 * "You". Only the people in the group get one (ClaimSlot); the bundles are decorative, the names say
 * who.
 */
export function GroupBlock({ group, people }: { group: ClaimGroup; people: GroupPerson[] }) {
  const id = useId();
  return (
    <section className="group-block" aria-labelledby={id}>
      <h3 id={id}>{groupLabel(group)}</h3>
      <ul aria-labelledby={id}>
        {people.map((person, i) => (
          <li key={i} data-person="">
            <PersonBundle cloth={person.cloth} size={34} />
            <span>{person.you ? "You" : shortName(person.name)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
