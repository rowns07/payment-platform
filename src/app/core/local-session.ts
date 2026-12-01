// Protótipo de acesso no frontend. Estas credenciais são públicas no bundle e não protegem a API.
export const DEMO_EMAIL = 'admin@payment.local';
export const DEMO_PASSWORD = 'Payment@123';
export const SESSION_KEY = 'payment-platform.demo-session.v1';
export const SESSION_DURATION = 8 * 60 * 60 * 1000;
export interface LocalSession { email: string; name: string; expiresAt: number }
export function createLocalSession(email: string, password: string, now = Date.now()): LocalSession | null {
  if (email.trim().toLowerCase() !== DEMO_EMAIL || password !== DEMO_PASSWORD) return null;
  return {email: DEMO_EMAIL, name: 'Administrador', expiresAt: now + SESSION_DURATION};
}
export function restoreLocalSession(raw: string | null, now = Date.now()): LocalSession | null {
  try {
    const value = JSON.parse(raw || 'null');
    if (value?.email !== DEMO_EMAIL || value.name !== 'Administrador' ||
        typeof value.expiresAt !== 'number' || !Number.isFinite(value.expiresAt) ||
        value.expiresAt <= now || value.expiresAt > now + SESSION_DURATION) return null;
    return {email: value.email, name: value.name, expiresAt: value.expiresAt};
  } catch { return null; }
}
