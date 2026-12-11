import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  shapeOf,
  suitsSitting,
  tasteScore,
  standingOf,
  pickFor,
  SHORT_KINDS,
  LONG_KINDS,
} from '../src/tonight.js';

const game = (id, extra = {}) => ({ id, title: id, genre: 'Action', tags: [], ...extra });

test('a kind is short, long, or neither', () => {
  assert.equal(shapeOf(game('a', { genre: 'Party' })), 'short');
  assert.equal(shapeOf(game('b', { genre: 'RPG' })), 'long');
  assert.equal(shapeOf(game('c', { genre: 'Action' })), 'either');
  assert.equal(shapeOf(null), 'either');
});

test('the store vocabulary counts too, so store games are placed as well', () => {
  assert.equal(shapeOf({ storeGenres: ['Driving/Racing'] }), 'short');
  assert.equal(shapeOf({ genres: ['Role Playing Games'] }), 'long');
});

test('no kind is called both short and long', () => {
  for (const kind of SHORT_KINDS) assert.ok(!LONG_KINDS.has(kind), `${kind} is in both`);
});

test('asking for a short sitting still allows the in-between kinds', () => {
  // Excluding them would answer "a short evening" with only party games.
  assert.equal(suitsSitting(game('a', { genre: 'Action' }), 'short'), true);
  assert.equal(suitsSitting(game('b', { genre: 'Puzzle' }), 'short'), true);
  assert.equal(suitsSitting(game('c', { genre: 'RPG' }), 'short'), false);
});

test('asking for nothing in particular allows everything', () => {
  for (const genre of ['RPG', 'Party', 'Action']) {
    assert.equal(suitsSitting(game('x', { genre }), 'any'), true);
  }
});

test('standing reads whichever rating the catalogue has', () => {
  assert.equal(standingOf({ ratings: { critic: 90 } }), 0.9);
  assert.equal(standingOf({ ratings: { user: { percentPositive: 80 } } }), 0.8);
  assert.equal(standingOf({ storeStars: 5 }), 1);
  assert.equal(standingOf({}), 0.5, 'unrated is not unloved');
});

test('taste is the recommender own weights, not a second opinion', () => {
  const taste = { weights: new Map([['genre:Puzzle', 0.8], ['genre:RPG', -0.5]]) };
  const featuresOf = (g) => [`genre:${g.genre}`];
  assert.equal(tasteScore(game('a', { genre: 'Puzzle' }), taste, featuresOf), 0.8);
  assert.equal(tasteScore(game('b', { genre: 'RPG' }), taste, featuresOf), -0.5);
  // Nothing known about the reader must not crash or invent a preference.
  assert.equal(tasteScore(game('c'), null, featuresOf), 0);
  assert.equal(tasteScore(game('c'), taste, null), 0);
});

test('a mood is honoured exactly, not approximately', () => {
  const games = [
    game('cosy', { tags: ['cozy'] }),
    game('loud', { tags: ['social'] }),
    game('bare'),
  ];
  assert.equal(pickFor({ games, mood: 'cozy' }).game.id, 'cosy');
  assert.equal(pickFor({ games, mood: 'social' }).game.id, 'loud');
});

test('a sitting and a mood together both bind', () => {
  const games = [
    game('long-cosy', { genre: 'Life Sim', tags: ['cozy'] }),
    game('short-cosy', { genre: 'Puzzle', tags: ['cozy'] }),
    game('short-loud', { genre: 'Party', tags: ['social'] }),
  ];
  assert.equal(pickFor({ games, sitting: 'short', mood: 'cozy' }).game.id, 'short-cosy');
});

test('nothing that fits is answered with nothing, not with anything', () => {
  // A picker that always produces something will, on a narrow enough ask,
  // produce something nobody wants, and the reader cannot tell the two apart.
  const games = [game('a', { genre: 'RPG', tags: [] })];
  assert.equal(pickFor({ games, sitting: 'short' }), null);
  assert.equal(pickFor({ games, mood: 'cozy' }), null);
  assert.equal(pickFor({ games: [] }), null);
  assert.equal(pickFor(), null);
});

test('rerolling gives a different game, not the same one argued harder', () => {
  const games = [
    game('best', { ratings: { critic: 95 } }),
    game('next', { ratings: { critic: 90 } }),
    game('third', { ratings: { critic: 85 } }),
  ];
  const first = pickFor({ games });
  const second = pickFor({ games, exclude: new Set([first.game.id]) });
  const third = pickFor({ games, exclude: new Set([first.game.id, second.game.id]) });
  assert.equal(first.game.id, 'best');
  assert.equal(second.game.id, 'next');
  assert.equal(third.game.id, 'third');
  assert.equal(pickFor({ games, exclude: new Set(['best', 'next', 'third']) }), null);
});

test('taste outranks standing, because the point is what you like', () => {
  const taste = { weights: new Map([['genre:Puzzle', 1]]) };
  const featuresOf = (g) => [`genre:${g.genre}`];
  const games = [
    game('acclaimed', { genre: 'Action', ratings: { critic: 98 } }),
    game('yours', { genre: 'Puzzle', ratings: { critic: 70 } }),
  ];
  assert.equal(pickFor({ games, taste, featuresOf }).game.id, 'yours');
});

test('it always says why, and never claims to know a running time', () => {
  const result = pickFor({ games: [game('a', { genre: 'Party', tags: ['social'] })], sitting: 'short', mood: 'social' });
  assert.ok(result.why.length > 0);
  for (const line of result.why) {
    assert.ok(!/\d+\s*(hour|hr|minute|min)/i.test(line), `invented a running time: ${line}`);
  }
});

test('it works on the real catalogue', async () => {
  const { default: catalog } = await import('../src/games.json', { with: { type: 'json' } });
  const short = pickFor({ games: catalog, sitting: 'short' });
  const long = pickFor({ games: catalog, sitting: 'long' });
  assert.ok(short && long);
  assert.notEqual(shapeOf(short.game), 'long');
  assert.notEqual(shapeOf(long.game), 'short');
  // And a mood the catalogue really carries.
  const cosy = pickFor({ games: catalog, mood: 'cozy' });
  assert.ok(cosy, 'no cozy pick from 506 games');
  assert.ok(cosy.game.tags.includes('cozy'));
});
