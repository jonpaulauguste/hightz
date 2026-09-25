"use client";

import { createLocalStore } from "@/lib/local-store";

/**
 * The planner's saved plan, in this browser.
 *
 * Shared so other pages can read the team you have planned: the ownership
 * page compares that team, transfers and all, against the top managers. The
 * value is untrusted input and is validated by whoever reads it.
 */
export const planStore = createLocalStore<unknown>("hightz.plan.v3", null);
