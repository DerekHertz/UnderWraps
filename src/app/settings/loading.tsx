import { PanelLoading } from "@/ui/Skeleton";
import { SnowSheet } from "@/ui/shell/Band";
import { SETTINGS_SHEET, SettingsBand } from "./SettingsBand";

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
