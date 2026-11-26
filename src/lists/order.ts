import { asc, desc } from "drizzle-orm";
import { items } from "@/db/schema";

/**
 * The order every list shows its wishes in, for the owner's editor and the family alike: top wishes
 * first, then the order they were added (`seq`; see the schema for why not createdAt).
 */
export const LIST_ORDER = [desc(items.priority), asc(items.seq)] as const;
