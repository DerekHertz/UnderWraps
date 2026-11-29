import { PanelLoading } from "@/ui/Skeleton";
import { SnowSheet } from "@/ui/shell/Band";
import { SETTINGS_SHEET, SettingsBand } from "./SettingsBand";

/** Family settings, while they load (#75): its own band, then the invite panel's place. */
export default function Loading() {
  return (
    <main aria-busy="true" data-route-loading="">
      <SettingsBand />
      <SnowSheet className={SETTINGS_SHEET}>
        <PanelLoading label="Loading family settings" />
      </SnowSheet>
    </main>
  );
}
