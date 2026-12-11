/**
 * A stack of covers to go through quickly.
 *
 * The duels ask which of two you would rather play, which is the sharper
 * question and the slower one. This is the blunt instrument beside it: one
 * game, yes or no, next. It exists because the recommender's worst state is
 * an empty one, and the fastest way out of that is a lot of cheap opinions.
 *
 * Two rules decide what goes in the stack, and both are about not wasting
 * the taps.
 *
 *   Only games with no opinion on them already. A deck that shows you
 *   something you rated last week is asking you to do the same work twice.
 *
 *   No run of the same kind of game. Sorted by standing alone, the first
 *   dozen cards are whichever genre the catalogue happens to be best at,
 *   and a reader who does not like that genre says no twelve times and
 *   learns the app is wasting their time. Dealt round-robin by genre
 *   instead, so the stack is a tour rather than a rut.
 */

/** Well regarded, from whatever the catalogue happens to know. */
export function standingOf(game) {
  const critic = Number(game?.ratings?.critic);
  if (Number.isFinite(critic)) return critic / 100;
  const positive = Number(game?.ratings?.user?.percentPositive);
  if (Number.isFinite(positive)) return positive / 100;
  const stars = Number(game?.storeStars);
  if (Number.isFinite(stars)) return stars / 5;
  return 0.5;
}

/**
 * The stack, best first within each kind and dealt one kind at a time.
 *
 * `exclude` is everything the reader has already said something about, in
 * any of the ways the app lets them say it.
 */
export function deckFor(games = [], { exclude = new Set(), limit = 20 } = {}) {
  const byKind = new Map();
  for (const game of games) {
    if (!game?.id || exclude.has(game.id)) continue;
    const kind = game.genre ?? 'Other';
    if (!byKind.has(kind)) byKind.set(kind, []);
    byKind.get(kind).push(game);
  }
  if (byKind.size === 0) return [];

  for (const list of byKind.values()) {
    list.sort(
      (a, b) => standingOf(b) - standingOf(a) || String(a.id).localeCompare(String(b.id)),
    );
  }

  /*
   * Kinds taken in a fixed order, strongest kind first, so the deck is the
   * same stack twice running rather than reshuffling under somebody who
   * closed it and came back.
   */
  const kinds = [...byKind.keys()].sort((a, b) => {
    const top = standingOf(byKind.get(b)[0]) - standingOf(byKind.get(a)[0]);
    return top || a.localeCompare(b);
  });

  const stack = [];
  for (let round = 0; stack.length < limit; round += 1) {
    let dealt = false;
    for (const kind of kinds) {
      const game = byKind.get(kind)[round];
      if (!game) continue;
      stack.push(game);
      dealt = true;
      if (stack.length >= limit) break;
    }
    if (!dealt) break;
  }
  return stack;
}

/** What a flick in each direction means. */
export const SWIPES = {
  right: 'liked',
  left: 'disliked',
  up: 'wishlisted',
};

/**
 * Which way a drag went, or nothing if it was not far enough to mean one.
 *
 * A threshold rather than a nearest-direction guess: most drags on a feed
 * are somebody scrolling, and reading a verdict into a thirty-pixel wobble
 * would fill the profile with opinions nobody gave. Up wins ties with
 * sideways because it is the deliberate one.
 */
export function swipeFrom(dx, dy, threshold = 64) {
  const x = Number(dx) || 0;
  const y = Number(dy) || 0;
  if (-y >= threshold && -y >= Math.abs(x)) return 'up';
  if (Math.abs(x) < threshold) return null;
  return x > 0 ? 'right' : 'left';
}
