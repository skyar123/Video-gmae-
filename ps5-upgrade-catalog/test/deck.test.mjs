import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deckFor, swipeFrom, standingOf, SWIPES } from '../src/deck.js';

const game = (id, genre, critic) => ({ id, title: id, genre, ratings: { critic } });

test('a flick has to travel before it means anything', () => {
  // Most drags on a feed are somebody scrolling. Reading a verdict into a
  // thirty-pixel wobble fills the profile with opinions nobody gave.
  assert.equal(swipeFrom(30, 0), null);
  assert.equal(swipeFrom(-30, 0), null);
  assert.equal(swipeFrom(0, -30), null);
  assert.equal(swipeFrom(0, 0), null);
});

test('far enough, and the direction is the verdict', () => {
  assert.equal(swipeFrom(100, 0), 'right');
  assert.equal(swipeFrom(-100, 0), 'left');
  assert.equal(swipeFrom(0, -100), 'up');
  assert.equal(SWIPES.right, 'liked');
  assert.equal(SWIPES.left, 'disliked');
  assert.equal(SWIPES.up, 'wishlisted');
});

test('a diagonal that is mostly upward counts as up', () => {
  assert.equal(swipeFrom(40, -100), 'up');
  // And one that is mostly sideways does not.
  assert.equal(swipeFrom(140, -70), 'right');
});

test('downward is nothing, because nothing is bound to it', () => {
  assert.equal(swipeFrom(0, 120), null);
  assert.equal(swipeFrom(20, 200), null);
});

test('nonsense in, nothing out', () => {
  assert.equal(swipeFrom(undefined, undefined), null);
  assert.equal(swipeFrom('lots', 'none'), null);
});

test('games already spoken for stay out of the stack', () => {
  const games = [game('a', 'RPG', 90), game('b', 'RPG', 80)];
  const stack = deckFor(games, { exclude: new Set(['a']) });
  assert.deepEqual(stack.map((g) => g.id), ['b']);
});

test('no run of the same kind', () => {
  // Sorted by standing alone the first six would all be RPGs, and a reader
  // who dislikes RPGs says no six times and learns this is wasting them.
  const games = [
    ...['r1', 'r2', 'r3'].map((id, i) => game(id, 'RPG', 95 - i)),
    ...['p1', 'p2', 'p3'].map((id, i) => game(id, 'Puzzle', 80 - i)),
  ];
  const kinds = deckFor(games, { limit: 6 }).map((g) => g.genre);
  for (let i = 1; i < kinds.length; i += 1) {
    assert.notEqual(kinds[i], kinds[i - 1], `two ${kinds[i]} in a row at ${i}`);
  }
});

test('the best of each kind comes before the rest of it', () => {
  const games = [game('weak', 'RPG', 60), game('strong', 'RPG', 95), game('p', 'Puzzle', 70)];
  const order = deckFor(games, { limit: 3 }).map((g) => g.id);
  assert.ok(order.indexOf('strong') < order.indexOf('weak'));
});

test('the stack is the same twice running', () => {
  // Somebody who closes it and comes back should not get a reshuffle.
  const games = [game('a', 'RPG', 90), game('b', 'Puzzle', 85), game('c', 'RPG', 80)];
  assert.deepEqual(
    deckFor(games).map((g) => g.id),
    deckFor(games).map((g) => g.id),
  );
});

test('it stops at the limit and never repeats a game', () => {
  const games = Array.from({ length: 30 }, (_, i) => game(`g${i}`, `K${i % 4}`, 90 - i));
  const stack = deckFor(games, { limit: 7 });
  assert.equal(stack.length, 7);
  assert.equal(new Set(stack.map((g) => g.id)).size, 7);
});

test('fewer games than the limit is fine', () => {
  assert.equal(deckFor([game('a', 'RPG', 90)], { limit: 20 }).length, 1);
  assert.deepEqual(deckFor([], {}), []);
  assert.deepEqual(deckFor(), []);
  assert.deepEqual(deckFor([null, {}], {}), []);
});

test('standing falls back sensibly and unrated is not unloved', () => {
  assert.equal(standingOf({ ratings: { critic: 90 } }), 0.9);
  assert.equal(standingOf({ storeStars: 4 }), 0.8);
  assert.equal(standingOf({}), 0.5);
});

test('it deals a real stack from the real catalogue', async () => {
  const { default: catalog } = await import('../src/games.json', { with: { type: 'json' } });
  const stack = deckFor(catalog, { limit: 20 });
  assert.equal(stack.length, 20);
  assert.equal(new Set(stack.map((g) => g.id)).size, 20);
  const kinds = stack.map((g) => g.genre);
  for (let i = 1; i < kinds.length; i += 1) {
    assert.notEqual(kinds[i], kinds[i - 1], `two ${kinds[i]} in a row at ${i}`);
  }
  assert.ok(new Set(kinds).size >= 8, `only ${new Set(kinds).size} kinds in twenty cards`);
});
