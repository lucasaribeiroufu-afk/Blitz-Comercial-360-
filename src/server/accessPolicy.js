export const accessProfile = (db, uid) => db.collection('_blitzAccess').doc(uid);

export function accessExpiry(user, now = Date.now()) {
  const expiry = user.blitz_access_until;
  return user.firebase?.sign_in_provider === 'custom' && Number.isSafeInteger(expiry)
    && expiry > Math.floor(now / 1000) ? expiry : 0;
}
