// sync-recipe.mjs: lets the house two-device sync test (CoworkSyncHub/sync-check.mjs, house
// standard 30) drive Tachyread's own sync. It reaches the app's modules by path, so run it against
// the dev server, never the built site:
//   cd app && npx vite --port 5179 --strictPort
//   node ../CoworkSyncHub/sync-check.mjs Tachyread --url http://localhost:5179/
// Everything it writes is made up.
const STORAGE = '/src/state/storage.js';
const SYNC = '/src/features/sync/syncManager.js';
// The dev server takes seconds to start the app after a reload, longer than the test waits for the
// app's own triggers (launch, coming back to the front), so each step runs the same sync those
// triggers run, and waits for it.
const syncNow = (page) => page.evaluate(async (path) => {
  const m = await import(/* @vite-ignore */ path);
  await m.syncLibraryWithProvider('googleDrive', null, { silent: true });
  await m.syncWithProvider('googleDrive', null, { silent: true });
}, SYNC);

// Turn on "Keep synced automatically" and sign in, as a reader would under File > Backup & Data.
// The reload makes the running app pick the setting up before it can save over it.
export async function signIn(page) {
  await page.waitForFunction(() => !!window.appFont?.cloud, null, { timeout: 60000 });
  await page.evaluate(async (path) => {
    localStorage.setItem('tachyread-disclaimer-ack', '1');
    const s = await import(/* @vite-ignore */ path);
    const g = await s.loadGlobal();
    await s.saveGlobal({ ...g, sync: { ...(g.sync || {}), provider: 'googleDrive', auto: true } });
  }, STORAGE);
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => !!window.appFont?.cloud, null, { timeout: 60000 });
  await page.evaluate(() => window.appFont.cloud.signIn());
  await syncNow(page);
}

// One made-up book in the Trackyread library, then a sync.
export async function edit(page, tag) {
  await page.evaluate(async ([path, t]) => {
    const s = await import(/* @vite-ignore */ path);
    await s.saveLibraryBook({ id: 'sc-' + t, title: 'Sync check ' + t, author: 'Made Up', genre: 'Test', fnf: 'F', type: 'long' });
  }, [STORAGE, tag]);
  await syncNow(page);
}

export async function has(page, tag) {
  await syncNow(page);
  return page.evaluate(async ([path, t]) => {
    const s = await import(/* @vite-ignore */ path);
    return (await s.getLibraryBooks()).some((b) => b.id === 'sc-' + t);
  }, [STORAGE, tag]);
}
