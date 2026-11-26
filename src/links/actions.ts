"use server";

import { getCurrentMember, getCurrentUser } from "@/auth/current";
import { isTestAuthEnabled, processAuthEnv } from "@/auth/test-mode";
import { getDb } from "@/db";
import { getMyFamily } from "@/family/queries";
import { URL_MAX } from "@/items/input";
import { previewUrl, type LinkPreview } from "./preview";
import { LINK_PREVIEW_LIMIT, takeHit } from "./rate-limit";
import { previewOptions } from "./test-fixture";

/**
 * Link autofill for the wish editor: the product name, price and picture the page at `url` gives,
 * fetched by the server behind the SSRF guards in ./fetch-page.ts. For signed-in family members
 * only, rate-limited per user. Never throws: anything that goes wrong is `{}`, an empty preview.
 */
export async function previewLink(url: unknown): Promise<LinkPreview> {
  try {
    if (typeof url !== "string" || url.length > URL_MAX) return {};
    const user = await getCurrentUser();
    if (!user) return {};
    const family = await getMyFamily();
    const me = family && (await getCurrentMember(family.id));
    if (me?.kind !== "adult") return {};
    if (!(await takeHit(await getDb(), `link-preview:${user.id}`, LINK_PREVIEW_LIMIT))) return {};
    return await previewUrl(url, previewOptions(isTestAuthEnabled(processAuthEnv())));
  } catch {
    return {};
  }
}
