import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  standingOf,
  duelFeatures,
  duelsFor,
  verdictFrom,
  tallyFrom,
  DUEL_KINDS,
  MIN_SIDE,
} from '../src/duel.js';

const game = (id, extra = {}) => ({
  id,
  title: id,
  genre: 'Platformer',
  artStyle: '3D',
  protagonist: 'Custom',
  tags: [],
  ...extra,
});

/** Enough of one kind on each side that a feature is pairable. */
const side = (n, prefix, extra) =>
  Array.from({ length: n }, (_, i) => game(`${prefix}-${i}`, extra));

test('standing prefers a critic score, then users, then stars', () => {
  assert.equal(standingOf({ ratings: { critic: 80 } }), 0.8);
  assert.equal(standingOf({ ratings: { user: { percentPositive: 90 } } }), 0.9);
  assert.equal(standingOf({ storeStars: 4 }), 0.8);
});

test('a game nobody has rated sits in the middle, not at the bottom', () => {
  // Treating unknown as bad would quietly restrict duels to the famous.
  assert.equal(standingOf({}), 0.5);
  assert.equal(standingOf(null), 0.5);
  assert.equal(standingOf({ ratings: { critic: 'n/a' } }), 0.5);
});

test('standing stays inside nought and one however odd the number', () => {
  assert.equal(standingOf({ ratings: { critic: 250 } }), 1);
  assert.equal(standingOf({ ratings: { critic: -40 } }), 0);
});

test('a duel is only ever about art, who you play, or a tag', () => {
  const features = duelFeatures(game('x', { tags: ['cozy'] }));
  assert.deepEqual([...features].sort(), ['art:3D', 'lead:Custom', 'tag:cozy']);
  for (const feature of features) {
    assert.ok(DUEL_KINDS.has(feature.slice(0, feature.indexOf(':'))));
  }
  // Genre is deliberately absent: two games of different genres differ in
  // every way, so the tap would say nothing about the thing being tested.
  assert.ok(![...features].some((f) => f.startsWith('genre:')));
});

test('both halves of a pair are the same kind of game', () => {
  const catalog = [
    ...side(MIN_SIDE, 'pixel', { artStyle: 'Pixel Art' }),
    ...side(MIN_SIDE, 'flat', { artStyle: '3D' }),
    ...side(MIN_SIDE, 'racer', { artStyle: '3D', genre: 'Racing' }),
  ];
  const pairs = duelsFor(catalog, null, { limit: 5 });
  assert.ok(pairs.length > 0);
  for (const pair of pairs) assert.equal(pair.a.genre, pair.b.genre);
});

test('one side has the feature and the other does not', () => {
  const catalog = [
    ...side(MIN_SIDE, 'pixel', { artStyle: 'Pixel Art' }),
    ...side(MIN_SIDE, 'flat', { artStyle: '3D' }),
  ];
  for (const pair of duelsFor(catalog, null, { limit: 5 })) {
    assert.ok(duelFeatures(pair.a).has(pair.feature), 'a should have it');
    assert.ok(!duelFeatures(pair.b).has(pair.feature), 'b should not');
  }
});

test('a feature too rare to pair on is never asked about', () => {
  const catalog = [
    ...side(MIN_SIDE, 'flat', { artStyle: '3D' }),
    game('lonely', { artStyle: 'Watercolor' }),
  ];
  const pairs = duelsFor(catalog, null, { limit: 9 });
  assert.ok(!pairs.some((pair) => pair.feature === 'art:Watercolor'));
});

test('nothing is asked twice, in words or in covers', () => {
  const catalog = [
    ...side(MIN_SIDE, 'pixel', { artStyle: 'Pixel Art' }),
    ...side(MIN_SIDE, 'flat', { artStyle: '3D' }),
  ];
  const asked = new Set(['art:Pixel Art']);
  assert.ok(!duelsFor(catalog, null, { asked, limit: 9 }).some((p) => p.feature === 'art:Pixel Art'));
});

test('games you already have an opinion about stay out of it', () => {
  // A duel between two games you have rated is a memory test.
  const catalog = [
    ...side(MIN_SIDE, 'pixel', { artStyle: 'Pixel Art' }),
    ...side(MIN_SIDE, 'flat', { artStyle: '3D' }),
  ];
  const skip = new Set(catalog.filter((g) => g.id.startsWith('pixel')).map((g) => g.id));
  for (const pair of duelsFor(catalog, null, { skip, limit: 9 })) {
    assert.ok(!skip.has(pair.a.id) && !skip.has(pair.b.id));
  }
});

test('no game is used in two duels of one round', () => {
  const catalog = [
    ...side(6, 'pixel', { artStyle: 'Pixel Art' }),
    ...side(6, 'hand', { artStyle: 'Hand-drawn' }),
    ...side(6, 'flat', { artStyle: '3D' }),
    ...side(6, 'cozy', { artStyle: '3D', tags: ['cozy'] }),
  ];
  const pairs = duelsFor(catalog, null, { limit: 8 });
  const used = pairs.flatMap((pair) => [pair.a.id, pair.b.id]);
  assert.equal(new Set(used).size, used.length);
});

test('it asks about what it knows least first', () => {
  const catalog = [
    ...side(MIN_SIDE, 'pixel', { artStyle: 'Pixel Art' }),
    ...side(MIN_SIDE, 'hand', { artStyle: 'Hand-drawn' }),
    ...side(MIN_SIDE * 3, 'flat', { artStyle: '3D' }),
  ];
  const taste = { seen: new Map([['art:Pixel Art', 9]]) };
  const pairs = duelsFor(catalog, taste, { limit: 4 });
  assert.notEqual(pairs[0].feature, 'art:Pixel Art', 'the well-known one should wait');
});

test('an empty catalogue is an empty round, not a crash', () => {
  assert.deepEqual(duelsFor([], null, {}), []);
  assert.deepEqual(duelsFor(), []);
  assert.deepEqual(duelsFor([null, undefined, {}], null, {}), []);
});

test('picking the one with the feature is a yes, the other a no', () => {
  const pair = { feature: 'art:Pixel Art', a: { id: 'a' }, b: { id: 'b' } };
  assert.deepEqual(verdictFrom(pair, 'a'), { feature: 'art:Pixel Art', verdict: 'yes' });
  assert.deepEqual(verdictFrom(pair, 'b'), { feature: 'art:Pixel Art', verdict: 'no' });
  assert.equal(verdictFrom(pair, 'somebody else'), null);
  assert.equal(verdictFrom(null, 'a'), null);
  assert.equal(verdictFrom(pair, null), null);
});

test('a round says what it learned, in the reader words', () => {
  const describe = (feature) => (feature === 'art:Pixel Art' ? 'the pixel art look' : feature);
  const lines = tallyFrom(
    [
      { feature: 'art:Pixel Art', verdict: 'yes' },
      { feature: 'art:Pixel Art', verdict: 'no' },
      { feature: 'art:Pixel Art', verdict: 'maybe' },
    ],
    describe,
  );
  assert.equal(lines.length, 2, 'anything that is not a yes or a no is not a result');
  assert.equal(lines[0].words, 'You went for the pixel art look');
  assert.equal(lines[1].words, 'You passed on the pixel art look');
});

test('it works on the real catalogue', async () => {
  const { default: catalog } = await import('../src/games.json', { with: { type: 'json' } });
  const pairs = duelsFor(catalog, null, { limit: 10 });
  assert.ok(pairs.length >= 5, `only ${pairs.length} pairs from 506 games`);
  for (const pair of pairs) {
    assert.equal(pair.a.genre, pair.b.genre);
    assert.ok(duelFeatures(pair.a).has(pair.feature));
    assert.ok(!duelFeatures(pair.b).has(pair.feature));
    // Both respectable, so the tap is about taste and not about quality.
    assert.ok(standingOf(pair.a) >= 0.4 && standingOf(pair.b) >= 0.4);
  }
});
