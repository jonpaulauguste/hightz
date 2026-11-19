import { listRoles, SET_PIECE_TAGS, type SetPiece } from "@/lib/set-pieces";

/**
 * A player's set-piece duties as tags: P for penalties, FK for free kicks, COR
 * for corners (C is the captain's armband). Small enough for a pitch card; each spells itself out on
 * hover, and the group reads as a sentence to a screen reader.
 */
export function SetPieceTags({ roles, className = "" }: { roles: readonly SetPiece[]; className?: string }) {
  if (roles.length === 0) return null;
  return (
    <span
      role="img"
      className={`inline-flex gap-0.5 ${className}`}
      aria-label={`First choice for ${listRoles([...roles])}`}
    >
      {roles.map((role) => (
        <abbr
          key={role}
          title={SET_PIECE_TAGS[role].label}
          aria-hidden
          className="rounded-sm bg-ink px-1 font-mono text-[0.5rem] font-bold leading-[1.5] text-lime no-underline"
        >
          {SET_PIECE_TAGS[role].tag}
        </abbr>
      ))}
    </span>
  );
}
