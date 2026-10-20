// Starting Testcontainers containers in tests of @sfa/db and @sfa/api (ADR-0037). Docker picks a
// free host port for a container, but on the owner's machine (rootless Docker, several CI runners)
// the port can be taken by the time RootlessKit binds it: "address already in use". Another start
// gets another port.

const PORT_TAKEN = /address already in use|port is already allocated/i;

/** Runs `start` again while it fails on a taken host port, up to `attempts` times in total. */
export async function startContainer<T>(start: () => Promise<T>, attempts = 3): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await start();
    } catch (err) {
      if (attempt >= attempts || !PORT_TAKEN.test(String(err))) throw err;
    }
  }
}
