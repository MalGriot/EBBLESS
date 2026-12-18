// POST /profile/delete erases the signed-in account's cloud profile.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleProfileDelete } from '../src/profile-delete.js';
import { createSession, isSessionToken, verifySession } from '../src/session.js';

function fakeKV() {
  const m = new Map();
  return { m, get: async (k) => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, v); }, delete: async (k) => { m.delete(k); } };
}
const mkEnv = () => ({ PROFILES: fakeKV(), GOOGLE_CLIENT_ID: 'cid.apps.googleusercontent.com' });
const json = (b, status = 200) => new Response(JSON.stringify(b), { status });
const verifyGoogleIdToken = async (t, cid, env) => verifySession(t, env);
const post = (env, body) => handleProfileDelete(new Request('https://w.test/profile/delete', { method: 'POST', body: JSON.stringify(body) }), env, { waitUntil() {} },
  { json, verifyGoogleIdToken, profileKey: (sub) => 'profile:' + sub });

test('deletes only the caller\'s stored profile and revokes the session', async () => {
  const env = mkEnv();
  const { session } = await createSession({ sub: '123', email: 'a@b.com', email_verified: true }, env);
  assert.ok(isSessionToken(session));
  env.PROFILES.m.set('profile:123', '{"v":2}');
  env.PROFILES.m.set('profile:456', '{"v":2}');
  const res = await post(env, { idToken: session });
  assert.equal(res.status, 200);
  assert.equal(env.PROFILES.m.has('profile:123'), false);
  assert.equal(env.PROFILES.m.has('profile:456'), true);
  assert.equal([...env.PROFILES.m.keys()].some(k => k.startsWith('sess:')), false);
});

test('rejects a missing or invalid token and deletes nothing', async () => {
  const env = mkEnv();
  env.PROFILES.m.set('profile:123', '{"v":2}');
  assert.equal((await post(env, {})).status, 400);
  assert.equal((await post(env, { idToken: 'nope' })).status, 401);
  assert.equal(env.PROFILES.m.has('profile:123'), true);
});

test('also removes the Patreon link, plan record and access-code use for that account only, and is safe to repeat', async () => {
  const env = mkEnv();
  env.PROFILES.list = async ({ prefix }) => ({ keys: [...env.PROFILES.m.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true });
  const { session } = await createSession({ sub: '123', email: 'a@b.com', email_verified: true }, env);
  const m = env.PROFILES.m;
  m.set('profile:123', '{"v":2}');
  m.set('pat:123', '{"pid":"p1","tok":"x"}'); m.set('patid:p1', '123'); m.set('ent:123', '{"tier":"flow"}');
  m.set('pat:456', '{"pid":"p2","tok":"y"}'); m.set('patid:p2', '456'); m.set('ent:456', '{"tier":"flow"}');
  m.set('code:abc', JSON.stringify({ tier: 'flow', max: 3, used: ['123', '456'], exp: Date.now() + 1e6 }));
  const res = await post(env, { idToken: session });
  assert.equal(res.status, 200);
  for (const k of ['pat:123', 'patid:p1', 'ent:123']) assert.equal(m.has(k), false, k);
  for (const k of ['pat:456', 'patid:p2', 'ent:456']) assert.equal(m.has(k), true, k);
  const used = JSON.parse(m.get('code:abc')).used;
  assert.deepEqual(used, ['-', '456']);
  const again = await createSession({ sub: '123', email: 'a@b.com', email_verified: true }, env);
  assert.equal((await post(env, { idToken: again.session })).status, 200);
  assert.deepEqual(JSON.parse(m.get('code:abc')).used, ['-', '456']);
});

test('a body naming another account cannot delete that account', async () => {
  const env = mkEnv();
  const { session } = await createSession({ sub: '123', email: 'a@b.com', email_verified: true }, env);
  env.PROFILES.m.set('ent:999', '{"tier":"flow"}');
  await post(env, { idToken: session, sub: '999' });
  assert.equal(env.PROFILES.m.has('ent:999'), true);
});
