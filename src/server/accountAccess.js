import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { generateAuthenticationOptions, generateRegistrationOptions,
  verifyAuthenticationResponse, verifyRegistrationResponse } from '@simplewebauthn/server';
import { accessExpiry, accessProfile } from './accessPolicy.js';
import { getServerFirestore } from './radarStore.js';
import { verifyAccount } from './serverAuth.js';
import { SearchError } from './verifiedSearch.js';

const derive = promisify(scrypt);
const challengeLifetime = 5 * 60_000;
const attemptWindow = 15 * 60_000;
const pinPattern = /^\d{8}$/;
const digest = value => createHash('sha256').update(value).digest('hex');

function configuration() {
  const value = process.env.BLITZ_ACCESS_ORIGIN;
  const secret = process.env.BLITZ_ACCESS_SECRET;
  if (!value || !secret || !/^[a-f\d]{64}$/i.test(secret)) return null;
  const url = new URL(value);
  if (url.origin !== value || (url.protocol !== 'https:' && url.hostname !== 'localhost')) return null;
  return { origin: url.origin, rpID: url.hostname, secret: Buffer.from(secret, 'hex') };
}

function signedChallenge(challenge, kind, uid, secret) {
  const body = Buffer.from(JSON.stringify({challenge, kind, uid, expires: Date.now() + challengeLifetime})).toString('base64url');
  return body + '.' + createHmac('sha256', secret).update('challenge:' + body).digest('base64url');
}

function readChallenge(value, kind, uid, secret) {
  const invalid = () => new SearchError('Verificação expirada. Inicie novamente.', 400);
  if (typeof value !== 'string' || !/^[\w-]{1,1024}\.[\w-]{43}$/.test(value)) throw invalid();
  const [body, signature] = value.split('.');
  const expected = createHmac('sha256', secret).update('challenge:' + body).digest();
  const actual = Buffer.from(signature, 'base64url');
  if (actual.length !== expected.length || !timingSafeEqual(expected, actual)) throw invalid();
  const payload = JSON.parse(Buffer.from(body, 'base64url').toString());
  if (payload.kind !== kind || payload.uid !== uid || payload.expires <= Date.now()) throw invalid();
  return payload;
}

function pinHash(pin, salt, secret) {
  const material = createHmac('sha256', secret).update('pin:' + pin).digest();
  return derive(material, salt, 32);
}

function credentialRef(db, id) {
  return db.collection('_blitzPasskeys').doc(digest(id));
}

export function nextAccessAttempt(profile, {challenge, expires, counter, pinMatches}, now = Date.now()) {
  if (expires <= now) throw new SearchError('Verificação expirada. Inicie novamente.', 400);
  const consumed = (profile.consumed || []).filter(item => item.expires > now);
  if (consumed.some(item => item.challenge === challenge)) throw new SearchError('Verificação já usada.', 400);
  const failures = (profile.failures || []).filter(time => time > now - attemptWindow);
  if (failures.length >= 5 || consumed.length >= 32)
    throw new SearchError('Limite de tentativas atingido. Aguarde 15 minutos e tente novamente.', 429);
  if (profile.counter > 0 && counter <= profile.counter)
    throw new SearchError('Verificação inválida. Inicie novamente.', 401);
  return { consumed: [...consumed, {challenge, expires}], counter,
    failures: pinMatches ? [] : [...failures, now] };
}

async function accessOperation(req, body) {
  const action = body?.action;
  const settings = configuration();
  const db = getServerFirestore();
  if (action === 'availability') return { available: Boolean(settings && db && req.headers.origin === settings.origin) };
  if (action === 'status') {
    const user = await verifyAccount(req);
    if (settings && !db) throw new SearchError('Verificação de acesso indisponível.', 503);
    const enrolled = db ? (await accessProfile(db, user.uid).get()).exists : false;
    return { enrolled, available: Boolean(settings && db && req.headers.origin === settings.origin),
      expiresAt: enrolled ? accessExpiry(user) * 1000 : 0 };
  }
  if (!settings || !db) throw new SearchError('Acesso por passkey ainda indisponível.', 503);
  const { origin, rpID, secret } = settings;
  if (req.headers.origin !== origin) throw new SearchError('Abra o endereço oficial do Blitz 360.', 403);

  if (action === 'enrollment-options' || action === 'enroll') {
    const user = await verifyAccount(req);
    if (user.firebase?.sign_in_provider !== 'google.com' ||
        Date.now() / 1000 - user.auth_time > 300 || !Number.isSafeInteger(user.auth_time))
      throw new SearchError('Confirme novamente sua conta Google para cadastrar o acesso.', 403);
    const profile = accessProfile(db, user.uid);
    if ((await profile.get()).exists) throw new SearchError('O acesso já foi cadastrado.', 409);
    if (action === 'enrollment-options') {
      const options = await generateRegistrationOptions({
        rpName: 'Blitz 360', rpID, userName: user.email || user.uid,
        userID: Buffer.from(digest(user.uid), 'hex'),
        attestationType: 'none', timeout: 120000,
        authenticatorSelection: {residentKey: 'required', userVerification: 'required', authenticatorAttachment: 'platform'},
      });
      return { options, ticket: signedChallenge(options.challenge, 'enroll', user.uid, secret) };
    }
    if (typeof body.pin !== 'string' || !pinPattern.test(body.pin))
      throw new SearchError('Escolha um PIN de exatamente oito dígitos.', 400);
    const {challenge} = readChallenge(body.ticket, 'enroll', user.uid, secret);
    const result = await verifyRegistrationResponse({response: body.credential, expectedChallenge: challenge,
      expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true}).catch(() => null);
    if (!result?.verified) throw new SearchError('O dispositivo não confirmou o cadastro da chave.', 400);
    const {id, publicKey, counter, transports} = result.registrationInfo.credential;
    const salt = randomBytes(16).toString('hex');
    const hash = (await pinHash(body.pin, salt, secret)).toString('hex');
    await db.runTransaction(async transaction => {
      if ((await transaction.get(profile)).exists) throw new SearchError('O acesso já foi cadastrado.', 409);
      transaction.create(credentialRef(db, id), {uid: user.uid});
      transaction.create(profile, {id, publicKey: Buffer.from(publicKey).toString('base64url'),
        counter, transports: transports || [], salt, pinHash: hash});
    });
    return { enrolled: true };
  }

  if (action === 'sign-in-options') {
    const options = await generateAuthenticationOptions({rpID, userVerification: 'required', timeout: 120000});
    return {options, ticket: signedChallenge(options.challenge, 'sign-in', null, secret)};
  }
  if (action !== 'sign-in') throw new SearchError('Operação de acesso inválida.', 400);
  const {challenge, expires} = readChallenge(body.ticket, 'sign-in', null, secret);
  const id = body.credential?.id;
  const unauthorized = () => new SearchError('Chave ou PIN inválido.', 401);
  if (typeof id !== 'string' || !/^[\w-]{1,1536}$/.test(id) ||
      typeof body.pin !== 'string' || !pinPattern.test(body.pin)) throw unauthorized();
  const mapping = (await credentialRef(db, id).get()).data();
  if (!mapping) throw unauthorized();
  const allowed = String(process.env.BLITZ_ALLOWED_UIDS || '').split(',').map(s => s.trim()).filter(Boolean);
  if (allowed.length && !allowed.includes(mapping.uid)) throw unauthorized();
  const auth = getAuth(getApps().find(app => app.name === 'blitz-radar-store'));
  if ((await auth.getUser(mapping.uid)).disabled) throw unauthorized();
  const profile = accessProfile(db, mapping.uid);
  const registered = (await profile.get()).data();
  if (!registered || registered.id !== id ||
      body.credential.response?.userHandle !== Buffer.from(digest(mapping.uid), 'hex').toString('base64url'))
    throw unauthorized();
  const result = await verifyAuthenticationResponse({
    response: body.credential, expectedChallenge: challenge, expectedOrigin: origin, expectedRPID: rpID,
    requireUserVerification: true, credential: {id, publicKey: Buffer.from(registered.publicKey, 'base64url'),
      counter: registered.counter, transports: registered.transports},
  }).catch(() => null);
  if (!result?.verified) throw unauthorized();
  const hash = await pinHash(body.pin, registered.salt, secret);
  const pinMatches = timingSafeEqual(hash, Buffer.from(registered.pinHash, 'hex'));
  await db.runTransaction(async transaction => {
    const current = (await transaction.get(profile)).data();
    if (!current || current.id !== id || current.pinHash !== registered.pinHash) throw unauthorized();
    transaction.update(profile, nextAccessAttempt(current, {challenge, expires,
      counter: result.authenticationInfo.newCounter, pinMatches}));
  });
  if (!pinMatches) throw unauthorized();
  const token = await auth.createCustomToken(mapping.uid, {blitz_access_until: Math.floor(Date.now()/1000) + 8 * 3600});
  return {token};
}

export default async function accountAccess(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({error: 'Método não permitido.'});
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    return res.status(200).json(await accessOperation(req, body));
  } catch (error) {
    if (error instanceof SearchError) return res.status(error.status).json({error: error.message});
    return res.status(503).json({error: 'Não foi possível verificar o acesso. Tente novamente.'});
  }
}
