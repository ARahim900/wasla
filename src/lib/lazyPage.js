import { lazy } from "react";

const RELOAD_KEY = "wasla:update-reload";
const RETRY_AFTER = 60 * 1000;

// Returns false when the page was already reloaded a moment ago, so a file that
// is really missing shows the error screen instead of reloading for ever.
const reloadForUpdate = () => {
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY));
    if (Date.now() - last < RETRY_AFTER) return false;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch {
    return false;
  }
  window.location.reload();
  return true;
};

// An app left open during an update asks for page files the new version has
// replaced. Reload to pick up the new version instead of showing an error.
export const lazyPage = (load) =>
  lazy(() =>
    load().catch((error) => {
      if (!navigator.onLine || !reloadForUpdate()) throw error;
      return new Promise(() => {}); // keep the loading state until the reload
    })
  );
