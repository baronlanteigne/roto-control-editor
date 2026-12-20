// Latest wins: for requests where only the newest one matters, like Roto following what is selected here.

/**
 * Wraps fn(target) so at most one call runs at a time. A target asked for meanwhile waits, and a newer one replaces it:
 * arrowing through ten controls runs fn for the first and the last, not ten times. run(target) resolves with what fn
 * gave, or rejects with its error; a target replaced before its turn resolves with undefined.
 */
export function latest(fn) {
  let running = false;
  let waiting = null;   // { target, resolve, reject }: the newest target asked for while one runs
  const go = async ({ target, resolve, reject }) => {
    running = true;
    try {
      resolve(await fn(target));
    } catch (e) {
      reject(e);
    }
    running = false;
    const next = waiting;
    waiting = null;
    if (next) go(next);
  };
  const run = (target) => new Promise((resolve, reject) => {
    if (!running) {
      go({ target, resolve, reject });
      return;
    }
    waiting?.resolve();
    waiting = { target, resolve, reject };
  });
  /** Drops the target waiting, if any (it resolves with undefined). The one running goes on. */
  run.cancel = () => {
    waiting?.resolve();
    waiting = null;
  };
  return run;
}
