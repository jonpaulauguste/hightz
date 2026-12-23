/**
 * Where the collapsed-sidebar preference is kept.
 *
 * Its own module, deliberately not exported from components/sidebar.tsx: that
 * file is "use client", and a server component importing from it receives a
 * client *reference* rather than the value — the layout's pre-paint script
 * came out reading localStorage.getItem(undefined).
 */
// Only written when the reader presses the button, so changing the default
// (open, since icons alone were hard to learn) leaves real choices alone.
export const SIDEBAR_KEY = "hightz.sidebar.v2";
