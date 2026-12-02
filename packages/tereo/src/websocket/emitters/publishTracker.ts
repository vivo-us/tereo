// socket.io's Redis adapter and emitter publish without awaiting or catching,
// so a broadcast cannot tell its caller that Redis refused it. Their clients
// pass each publish through `trackPublish`, and `watchPublishes` lets a
// sender wait for the publishes made while it emitted and fail if one did,
// so the outbox row behind the message is retried.

const watchers = new Set<Promise<unknown>[]>();

/**
 * Records `publish` for every watcher open now, and returns it with its
 * rejection handled (`onError`), since the adapter and emitter drop it.
 */
export const trackPublish = <T>(
  publish: Promise<T>,
  onError: (err: unknown) => void
): Promise<T | undefined> => {
  const outcome = publish.then(
    () => null,
    (err: unknown) => err
  );
  for (const seen of watchers) seen.push(outcome);
  return publish.catch((err: unknown) => {
    onError(err);
    return undefined;
  });
};

/**
 * Opens a watch on the publishes made from now on. The function it returns
 * closes it, waits for them, and throws the first failure.
 */
export const watchPublishes = (): (() => Promise<void>) => {
  const seen: Promise<unknown>[] = [];
  watchers.add(seen);
  return async () => {
    watchers.delete(seen);
    const failure = (await Promise.all(seen)).find((e) => e !== null);
    if (failure !== undefined) {
      throw failure instanceof Error ? failure : new Error(String(failure));
    }
  };
};
