import { asc, desc } from "drizzle-orm";
import { items } from "@/db/schema";

export const LIST_ORDER = [desc(items.priority), asc(items.seq)] as const;
