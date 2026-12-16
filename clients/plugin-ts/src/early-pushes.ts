/**
 * The pushes for a subscription that the SDK doesn't know yet, while a subscribe waits for its answer. They go by feeds
 * and subscription, so an answer takes only its own pushes, in order: two map reads, and no walk over the others, so
 * its cost does not grow with them. `newMap` makes each map, so a test can count the reads.
 */
export class EarlyPushes<Feeds, Push> {
  readonly #newMap: () => Map<unknown, unknown>;
  #byFeeds: Map<Feeds, Map<string, Push[]>>;

  constructor(newMap: () => Map<unknown, unknown> = () => new Map()) {
    this.#newMap = newMap;
    this.#byFeeds = newMap() as Map<Feeds, Map<string, Push[]>>;
  }

  /** Keeps `push` for `subscription` in `feeds`, after the ones that came before it. */
  keep(feeds: Feeds, subscription: string, push: Push): void {
    let kept = this.#byFeeds.get(feeds);
    if (!kept) this.#byFeeds.set(feeds, (kept = this.#newMap() as Map<string, Push[]>));
    const pushes = kept.get(subscription);
    if (pushes) pushes.push(push);
    else kept.set(subscription, [push]);
  }

  /** Takes the kept pushes of `subscription` in `feeds`, in order, and keeps the others. */
  take(feeds: Feeds, subscription: string): Push[] {
    const kept = this.#byFeeds.get(feeds);
    const mine = kept?.get(subscription) ?? [];
    kept?.delete(subscription);
    return mine;
  }

  /** Drops every kept push: no answer waits. */
  clear(): void {
    this.#byFeeds = this.#newMap() as Map<Feeds, Map<string, Push[]>>;
  }
}
