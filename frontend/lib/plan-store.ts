"use client";

import type { Version } from "@/lib/compare-plans";
import { createLocalStore } from "@/lib/local-store";

/**
 * The planner's saved plan, in this browser.
 *
 * Shared so other pages can read the team you have planned: the ownership
 * page compares that team, transfers and all, against the top managers. The
 * value is untrusted input and is validated by whoever reads it.
 */
export const planStore = createLocalStore<unknown>("hightz.plan.v3", null);

/** A second version of the plan, and which of the two it is. */
export interface OtherPlan {
  version: Version;
  /** Untrusted, like the plan above. */
  plan: unknown;
}

/**
 * The version of the plan that is not on the pitch, if there are two.
 *
 * `planStore` always holds the one that is, so every other page keeps reading
 * a single plan and never needs to know there is another.
 */
export const otherPlanStore = createLocalStore<OtherPlan | null>("hightz.plan.other.v1", null, (value): value is OtherPlan => {
  const other = value as OtherPlan | null;
  return !!other && (other.version === "A" || other.version === "B") && !!other.plan && typeof other.plan === "object";
});
