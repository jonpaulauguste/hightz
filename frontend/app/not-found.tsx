import Link from "next/link";

export const metadata = { title: "Not found — Hightz" };

export default function NotFound() {
  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-16 sm:py-24">
      <div className="kicker">404</div>
      <h1 className="mt-4 font-display text-[clamp(2rem,5vw,3.5rem)] font-black tracking-[-0.04em] leading-[0.95]">
        Offside.
      </h1>
      <p className="mt-4 text-dim">There is nothing at this address.</p>
      <p className="mt-8 flex gap-6 text-sm">
        <Link href="/" className="link-rule">
          Home
        </Link>
        <Link href="/players" className="link-rule">
          Players
        </Link>
      </p>
    </div>
  );
}
