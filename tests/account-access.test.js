import assert from 'node:assert/strict';
import test from 'node:test';
import { accessExpiry } from '../src/server/accessPolicy.js';
import { nextAccessAttempt } from '../src/server/accountAccess.js';

const now = 1_800_000_000_000;

function attempt(profile, options = {}) {
  return nextAccessAttempt(profile, {
    challenge: 'current', expires: now + 60_000, pinMatches: true, counter: 0, ...options,
  }, now);
}

test('passkey session requires a valid expiry on a custom Firebase sign-in', () => {
  const expiry = now / 1000 + 3600;
  const claims = {blitz_access_until: expiry, firebase: {sign_in_provider: 'custom'}};
  assert.equal(accessExpiry(claims, now), expiry);
  assert.equal(accessExpiry(claims, expiry * 1000), 0);
  assert.equal(accessExpiry({...claims, firebase: {sign_in_provider: 'google.com'}}, now), 0);
  assert.equal(accessExpiry({firebase: {sign_in_provider: 'custom'}}, now), 0);
});

test('a completed challenge cannot be reused, including when the PIN was wrong', () => {
  const failure = attempt({counter: 0}, {pinMatches: false});
  assert.deepEqual(failure.failures, [now]);
  assert.throws(() => attempt(failure), {status: 400});
  assert.throws(() => attempt({}, {expires: now}), {status: 400});
});

test('PIN lockout is shared per profile and a successful sign-in clears past failures', () => {
  const failures = Array(5).fill(now - 1000);
  assert.throws(() => attempt({failures}), {status: 429});
  assert.deepEqual(attempt({failures: failures.slice(1)}).failures, []);
  assert.deepEqual(attempt({failures: Array(5).fill(now - 16 * 60_000)}).failures, []);
});

test('monotonic counters cannot move backwards and zero counters remain supported', () => {
  assert.throws(() => attempt({counter: 2}, {counter: 1}), {status: 401});
  assert.equal(attempt({counter: 2}, {counter: 3}).counter, 3);
  assert.equal(attempt({counter: 0}, {counter: 0}).counter, 0);
});
