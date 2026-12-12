import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanEmail, Signups, Throttle, parseBody } from '../server/signups.js';

test('an address is trimmed and lowercased', () => {
  assert.equal(cleanEmail('  Anne.Bonny@Example.COM '), 'anne.bonny@example.com');
  assert.equal(cleanEmail('a+tag@sub.example.co'), 'a+tag@sub.example.co');
});

test('what is not an address is refused', () => {
  for (const bad of ['', 'anne', 'anne@', '@example.com', 'anne@example', 'anne@@example.com', 'anne bonny@example.com', 'anne@exa mple.com',
    'anne@example.c', 'anne@-example.com', 'anne@example..com', '<anne@example.com>', 'a@b.co\nbcc: x@y.zz', null, 42, {}, 'x'.repeat(250) + '@example.com']) {
    assert.equal(cleanEmail(bad), null, String(bad).slice(0, 30));
  }
});

test('an address is added once, however it is typed', () => {
  const s = new Signups();
  assert.equal(s.add('Anne@Example.com', '2026-01-01T00:00:00.000Z'), 'added');
  assert.equal(s.add(' anne@example.com'), 'known');
  assert.equal(s.add('not an address'), 'invalid');
  assert.deepEqual(s.list, [{ email: 'anne@example.com', at: '2026-01-01T00:00:00.000Z' }]);
});

test('a saved list is taken up again, and a damaged one is not fatal', () => {
  const s = new Signups([{ email: 'mary@example.com', at: 'x' }, null, { nope: 1 }]);
  assert.equal(s.list.length, 1);
  assert.equal(s.add('mary@example.com'), 'known');
  assert.equal(new Signups('garbage').list.length, 0);
});

test('the list stops growing at its limit', () => {
  const s = new Signups([], { max: 2 });
  assert.equal(s.add('a@example.com'), 'added');
  assert.equal(s.add('b@example.com'), 'added');
  assert.equal(s.add('c@example.com'), 'full');
  assert.equal(s.add('a@example.com'), 'known');
});

test('one address can only try so often in a while', () => {
  const t = new Throttle(2, 1000);
  assert.equal(t.allow('1.2.3.4', 0), true);
  assert.equal(t.allow('1.2.3.4', 10), true);
  assert.equal(t.allow('1.2.3.4', 20), false);
  assert.equal(t.allow('5.6.7.8', 20), true);
  assert.equal(t.allow('1.2.3.4', 1100), true);
});

test('a posted form is read as JSON or as a plain form', () => {
  assert.deepEqual(parseBody('{"email":"a@example.com"}', 'application/json'), { email: 'a@example.com' });
  assert.deepEqual(parseBody('email=a%40example.com&website=', 'application/x-www-form-urlencoded'), { email: 'a@example.com', website: '' });
  assert.deepEqual(parseBody('{broken', 'application/json'), {});
  assert.deepEqual(parseBody('null', 'application/json'), {});
});
