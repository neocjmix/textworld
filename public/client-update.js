// Keeps an open tab or a home-screen app on the build the server serves.
// A compatible new build reloads quietly when the page is hidden or idle; an
// incompatible wire reloads as soon as no composition or input is in flight.
// A reload that keeps landing on the old page (stale HTML cache) stops after
// a couple of tries instead of looping.
const KEY = 'textworld-update';
export const IDLE_RELOAD_MS = 60_000;
export const UPDATE_CHECK_MS = 30 * 60_000;
const STUCK_TRIES = 2, STUCK_WINDOW_MS = 10 * 60_000;

export function updateStatus(local, server) {
  if (!server) return 'none';
  if (server.wire !== local.wire) return 'required';
  if (local.build && server.build && server.build !== local.build) return 'available';
  return 'none';
}

export function createClientUpdate({ build, wire, isSafe, isIdle, hidden, reload, storage, now = Date.now, onState = () => {} }) {
  let state = 'none', target = null;
  const read = () => { try { return JSON.parse(storage?.getItem(KEY)); } catch { return null; } };
  const write = value => { try { storage?.setItem(KEY, JSON.stringify(value)); } catch { /* private mode */ } };
  if (build && read()?.target === build) try { storage.removeItem(KEY); } catch { /* ignore */ }
  const set = next => { if (next !== state) { state = next; onState(state); } };
  function attempt({ force = false } = {}) {
    if (state === 'none' || (state === 'stuck' && !force)) return false;
    if (!force) {
      if (!isSafe()) return false;
      if (state === 'available' && !hidden() && !isIdle()) return false;
    }
    const record = read();
    const tries = record?.target === target && now() - record.at < STUCK_WINDOW_MS ? record.tries : 0;
    if (!force && tries >= STUCK_TRIES) { set('stuck'); return false; }
    write({ target, tries: tries + 1, at: now() });
    reload(target);
    return true;
  }
  return {
    get state() { return state; },
    observe(server) {
      const next = updateStatus({ build, wire }, server);
      if (next === 'none') { if (state === 'available') set('none'); return; }
      target = server.build ?? null;
      if (state !== 'required' && state !== 'stuck') set(next);
      else if (next === 'required') set('required');
      attempt();
    },
    required() { if (state !== 'stuck') set('required'); attempt(); },
    attempt,
  };
}
