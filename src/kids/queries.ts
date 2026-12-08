import "server-only";
import { getDb } from "@/db";
import { requireEditor } from "@/items/editor";
import { timed } from "@/perf/timing";
import { KIDS_PATH } from "./paths";
import { kidsManagedBy, type ManagedKid } from "./store";

export async function getKidsIManage(): Promise<ManagedKid[]> {
  const manager = await requireEditor(KIDS_PATH);
  const db = await getDb();
  return timed("kids", () => kidsManagedBy(db, manager));
}
