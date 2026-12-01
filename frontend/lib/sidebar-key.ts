/**
 * Where the collapsed-sidebar preference is kept.
 *
 * Its own module, deliberately not exported from components/sidebar.tsx: that
 * file is "use client", and a server component importing from it receives a
 * client *reference* rather than the value — the layout's pre-paint script
 * came out reading localStorage.getItem(undefined).
 */
// v2: the default changed from an open sidebar to the hover rail. A new key
// starts everyone on the new default instead of keeping a choice made under
// the old one.
export const SIDEBAR_KEY = "hightz.sidebar.v2";
