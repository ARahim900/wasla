import { lazy } from "react";

const RELOAD_KEY = "wasla:update-reload";
const VERSION = import.meta.url; // the built file name changes with each version

// One reload per version: if the file is still missing afterwards, show the
// error screen instead of reloading for ever.
const reloadForUpdate = () => {
  try {
    if (sessionStorage.getItem(RELOAD_KEY) === VERSION) return false;
    sessionStorage.setItem(RELOAD_KEY, VERSION);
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
