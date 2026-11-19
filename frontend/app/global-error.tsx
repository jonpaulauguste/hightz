"use client";

/**
 * The last resort, for an error in the root layout itself. It replaces the
 * whole document, so it cannot rely on globals.css: inline styles only.
 */
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en-GB">
      <body style={{ margin: 0, minHeight: "100dvh", background: "#08090a", color: "#f2f3f4", fontFamily: "system-ui, sans-serif" }}>
        <main style={{ padding: "4rem 1.5rem", maxWidth: "40rem" }}>
          <h1 style={{ fontSize: "2.5rem", fontWeight: 900, letterSpacing: "-0.04em", margin: 0 }}>Hightz is down.</h1>
          <p style={{ color: "#8b9299", marginTop: "1rem" }}>Something broke loading the site.</p>
          <button
            type="button"
            onClick={reset}
            style={{ marginTop: "2rem", background: "#c7f53f", color: "#08090a", border: 0, padding: "10px 20px", fontWeight: 700, cursor: "pointer" }}
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
