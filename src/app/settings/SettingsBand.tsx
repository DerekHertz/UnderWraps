import { Band } from "@/ui/shell/Band";

/** The settings column: the sheet's width on a phone, a readable 640px on desktop. */
export const SETTINGS_SHEET = "grid gap-4 [&>*]:max-w-[640px]";

/**
 * Family settings' band (#85), the same whether the settings have loaded (the page and its
 * loading.tsx): the night sky, as on the other pages that aren't a person's, with the title in it.
 */
export function SettingsBand() {
  return (
    <Band back={{ href: "/", label: "Family" }}>
      <div className="band-row">
        <div className="min-w-0">
          <h1>Family settings</h1>
          <p className="band-sub max-w-[52ch]">Invite the rest of the family.</p>
        </div>
      </div>
    </Band>
  );
}
