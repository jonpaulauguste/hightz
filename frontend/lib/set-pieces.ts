/**
 * Set-piece duties: more routes to points than open play alone.
 *
 * A penalty taker can score against anyone, and corners and free kicks turn
 * into goals and assists however the team is playing. FPL lists the order of
 * takers per club. Tags mark first choice only; the player page shows the
 * whole order, because duties are shared in practice — a club's second choice
 * takes them whenever he is on and the first is not, and some first choices
 * hand one over when they feel like it. Nothing here predicts that; it shows
 * who else is in line.
 *
 * The projections never read this list. They come from each player's own xG,
 * which includes the penalties he actually took, so they follow who really
 * takes them rather than who is listed.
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

/**
 * The short tags cards use, and what each stands for. Corners are COR, not C:
 * a C on a player card means the captain.
 */
export const SET_PIECE_TAGS: Record<SetPiece, { tag: string; label: string }> = {
  penalties: { tag: "P", label: "Penalties, first on FPL's list" },
  "free kicks": { tag: "FK", label: "Free kicks, first on FPL's list" },
  corners: { tag: "COR", label: "Corners, first on FPL's list" },
};

const ORDER_FIELDS: Array<[SetPiece, keyof SetPieceOrders]> = [
  ["penalties", "penalties_order"],
  ["free kicks", "direct_freekicks_order"],
  ["corners", "corners_and_indirect_freekicks_order"],
];

/** How far down a club's list still means something. A fourth choice rarely gets the ball. */
const LISTED = 3;

export interface SetPieceTaker extends SetPieceOrders {
  web_name: string;
  team: string;
}

/** Where a player sits in his club's order for one or more duties, and who else is in line. */
export interface Duty {
  roles: SetPiece[];
  order: number;
  /** The next in line if he is first; everyone ahead of him otherwise. */
  others: string[];
}

/**
 * A player's place in each of his club's set-piece orders, grouped where the
 * place and the other names are the same ("2nd on free kicks and corners,
 * behind Rice").
 *
 * @param player The player.
 * @param squad Everyone at his club (him included is fine).
 */
export function duties(player: SetPieceTaker, squad: SetPieceTaker[]): Duty[] {
  const grouped = new Map<string, Duty>();
  for (const [role, field] of ORDER_FIELDS) {
    const order = player[field];
    if (typeof order !== "number" || order < 1 || order > LISTED) continue;
    const line = squad
      .filter((p) => p.team === player.team && p.web_name !== player.web_name)
      .filter((p) => typeof p[field] === "number" && (p[field] as number) <= LISTED)
      .sort((a, b) => (a[field] as number) - (b[field] as number));
    const others = (order === 1 ? line.slice(0, 1) : line.filter((p) => (p[field] as number) < order)).map(
      (p) => p.web_name,
    );

    const key = `${order}|${others.join(",")}`;
    const duty = grouped.get(key) ?? { roles: [], order, others };
    duty.roles.push(role);
    grouped.set(key, duty);
  }
  return [...grouped.values()].sort((a, b) => a.order - b.order);
}

const ORDINALS = ["", "1st", "2nd", "3rd"];

const names = (people: string[]) =>
  people.length <= 1 ? people.join("") : `${people.slice(0, -1).join(", ")} and ${people[people.length - 1]}`;

/**
 * "1st on penalties (Gyökeres next); 2nd on free kicks and corners, behind Rice".
 *
 * First-choice duties read as one phrase. Only penalties name the next in
 * line: that is where sharing matters most — the second choice takes them
 * whenever he is on and the first is not — and where the points are.
 */
export function describeDuties(list: Duty[]): string {
  const parts: string[] = [];
  const first = list.filter((duty) => duty.order === 1);
  if (first.length > 0) {
    const roles = ORDER_FIELDS.map(([role]) => role).filter((role) => first.some((d) => d.roles.includes(role)));
    const next = first.find((d) => d.roles.includes("penalties"))?.others[0];
    const labels = roles.map((role) => (role === "penalties" && next ? `penalties (${next} next)` : role));
    parts.push(`1st on ${names(labels)}`);
  }
  for (const duty of list.filter((d) => d.order > 1)) {
    const place = `${ORDINALS[duty.order]} on ${listRoles(duty.roles)}`;
    parts.push(duty.others.length ? `${place}, behind ${names(duty.others)}` : place);
  }
  return parts.join("; ");
}

/** "penalties", "penalties and corners", "penalties, free kicks and corners". */
export function listRoles(roles: SetPiece[]): string {
  if (roles.length <= 1) return roles.join("");
  return `${roles.slice(0, -1).join(", ")} and ${roles[roles.length - 1]}`;
}
