/* إرسال Web Push بدون مكتبات: تشفير RFC 8291 وتوقيع VAPID ‏RFC 8292 */
import { createCipheriv, createECDH, createPrivateKey, generateKeyPairSync, hkdfSync, randomBytes, sign } from 'node:crypto';

const b64 = (b) => Buffer.from(b).toString('base64url');
const un64 = (s) => Buffer.from(String(s), 'base64url');
const hkdf = (salt, key, info, n) => Buffer.from(hkdfSync('sha256', key, salt, info, n));

export function encrypt({ p256dh, auth }, text, { salt = randomBytes(16), privateKey } = {}) {
  const ua = un64(p256dh), me = createECDH('prime256v1');
  if (privateKey) me.setPrivateKey(un64(privateKey)); else me.generateKeys();
  const pub = me.getPublicKey();
  const ikm = hkdf(un64(auth), me.computeSecret(ua), Buffer.concat([Buffer.from('WebPush: info\0'), ua, pub]), 32);
  const c = createCipheriv('aes-128-gcm', hkdf(salt, ikm, 'Content-Encoding: aes128gcm\0', 16), hkdf(salt, ikm, 'Content-Encoding: nonce\0', 12));
  const head = Buffer.alloc(5);
  head.writeUInt32BE(4096); head[4] = pub.length;
  return Buffer.concat([salt, head, pub, c.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), c.final(), c.getAuthTag()]);
}

export const newKeys = () => generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' });
export const publicKey = (jwk) => b64(Buffer.concat([Buffer.from([4]), un64(jwk.x), un64(jwk.y)]));
export function vapid(jwk, endpoint, subject, now = Date.now()) {
  const data = [{ typ: 'JWT', alg: 'ES256' }, { aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject }].map((x) => b64(JSON.stringify(x))).join('.');
  const sig = sign('sha256', Buffer.from(data), { key: createPrivateKey({ key: jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' });
  return `vapid t=${data}.${b64(sig)}, k=${publicKey(jwk)}`;
}

// السيرفر يرسل فقط لخدمات الإشعارات المعروفة، حتى لا يُستغل لطلب عناوين داخلية
const HOSTS = [/^fcm\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/];
export function validSub(s) {
  try {
    const u = new URL(s.endpoint);
    const ok = (u.protocol === 'https:' && !u.port && HOSTS.some((h) => h.test(u.hostname))) || (process.env.PUSH_TEST_ORIGIN && u.origin === process.env.PUSH_TEST_ORIGIN);
    if (!ok || s.endpoint.length > 1000 || un64(s.keys.auth).length !== 16) return false;
    encrypt(s.keys, 'x'); // يفشل لو المفتاح غير صالح
    return true;
  } catch { return false; }
}
