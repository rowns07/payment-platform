import { Injectable, signal } from '@angular/core';
import { LocalSession, SESSION_KEY, createLocalSession, restoreLocalSession } from './local-session';

@Injectable({providedIn: 'root'})
export class AuthService {
  private current = signal<LocalSession | null>(null);
  readonly session = this.current.asReadonly();
  private expiry?: ReturnType<typeof setTimeout>;
  constructor() {
    try { this.setSession(restoreLocalSession(sessionStorage.getItem(SESSION_KEY))); }
    catch { this.setSession(null); }
  }
  isActive(): boolean {
    const session = this.current();
    if (!session) return false;
    if (session.expiresAt <= Date.now()) { this.logout(); return false; }
    return true;
  }
  login(email: string, password: string): boolean {
    const session = createLocalSession(email, password);
    if (!session) return false;
    this.setSession(session);
    return true;
  }
  logout() { this.setSession(null); }
  private setSession(session: LocalSession | null) {
    clearTimeout(this.expiry);
    this.current.set(session);
    try {
      if (session) sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
      else sessionStorage.removeItem(SESSION_KEY);
    } catch { /* Sem armazenamento, a sessão continua apenas em memória. */ }
    if (session) this.expiry = setTimeout(() => this.logout(), Math.max(0, session.expiresAt - Date.now()));
  }
}
