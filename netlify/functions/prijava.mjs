// Prijava urednika PIN-om (ili lozinkom) za „Brzu objavu“.
// Lozinka i GitHub ključ NISU u kodu: postavljaju se u Netlifyju
// (Project configuration → Environment variables): ADMIN_LOZINKA i GITHUB_KLJUC.
import { createHash, timingSafeEqual } from 'node:crypto';

const env = (k) => (globalThis.Netlify && Netlify.env && Netlify.env.get(k)) || process.env[k] || '';
const hash = (s) => createHash('sha256').update(String(s), 'utf8').digest();
const FAILS = new Map(); // IP → {n, until}; zaključavanje nakon 5 krivih pokušaja na 15 minuta
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

export default async (req) => {
  if (req.method !== 'POST') return json({ greska: 'metoda' }, 405);
  const lozinka = env('ADMIN_LOZINKA');
  const kljuc = env('GITHUB_KLJUC');
  if (!lozinka || !kljuc) return json({ greska: 'nije-postavljeno' }, 503);
  const ip = req.headers.get('x-nf-client-connection-ip') || req.headers.get('x-forwarded-for') || 'nepoznato';
  const f = FAILS.get(ip) || { n: 0, until: 0 };
  if (f.until > Date.now()) return json({ greska: 'previse-pokusaja' }, 429);
  let body = {};
  try { body = await req.json(); } catch (e) {}
  // usporavanje protiv pogađanja PIN-a
  await new Promise((r) => setTimeout(r, 1200));
  const ok = typeof body.lozinka === 'string' && body.lozinka.length > 0 && timingSafeEqual(hash(body.lozinka.trim()), hash(lozinka.trim()));
  if (!ok) {
    f.n += 1;
    if (f.n >= 5) { f.n = 0; f.until = Date.now() + 15 * 60 * 1000; }
    FAILS.set(ip, f);
    return json({ greska: 'kriva-lozinka' }, 401);
  }
  FAILS.delete(ip);
  return json({ kljuc });
};

export const config = { path: '/api/prijava' };
