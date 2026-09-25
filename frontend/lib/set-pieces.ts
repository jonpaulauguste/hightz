/**
 * Set-piece duties: more routes to points than open play alone.
 *
 * A penalty taker can score against anyone, and corners and free kicks turn
 * into goals and assists however the team is playing. FPL lists the order of
 * takers per club; only first choice counts here, since a second-choice taker
 * rarely gets the ball while the first is on the pitch.
 */

export interface SetPieceOrders {
  penalties_order?: number | null;
  direct_freekicks_order?: number | null;
  corners_and_indirect_freekicks_order?: number | null;
}

export type SetPiece = "penalties" | "free kicks" | "corners";

/** The duties a player is first choice for, most valuable first. */
export function setPieces(player: SetPieceOrders): SetPiece[] {
  const roles: SetPiece[] = [];
  if (player.penalties_order === 1) roles.push("penalties");
  if (player.direct_freekicks_order === 1) roles.push("free kicks");
  if (player.corners_and_indirect_freekicks_order === 1) roles.push("corners");
  return roles;
}

/** The short tags cards use, and what each stands for. */
export const SET_PIECE_TAGS: Record<SetPiece, { tag: string; label: string }> = {
  penalties: { tag: "P", label: "Penalties" },
  "free kicks": { tag: "FK", label: "Free kicks" },
  corners: { tag: "C", label: "Corners" },
};

/** "penalties", "penalties and corners", "penalties, free kicks and corners". */
export function listRoles(roles: SetPiece[]): string {
  if (roles.length <= 1) return roles.join("");
  return `${roles.slice(0, -1).join(", ")} and ${roles[roles.length - 1]}`;
}
