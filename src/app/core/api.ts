import { Injectable, OnDestroy, inject } from '@angular/core';
import { Detail, Preview, Provider, Batch } from './models';
import { AuthService } from './auth.service';
const BASE = '/api/v1/remessas/pix';
export class ApiError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}
@Injectable({providedIn: 'root'})
export class PaymentsApi implements OnDestroy {
  private auth = inject(AuthService);
  private lifetime = new AbortController();
  ngOnDestroy() { this.lifetime.abort(); }
  private async request<T>(path: string, init: RequestInit = {}, acceptDetail = false): Promise<T> {
    if (!this.auth.isActive()) throw new ApiError('Entre na plataforma para continuar.', 401);
    let response: Response;
    try {
      response = await fetch(BASE + path, {...init, headers: {'X-Portal-Request': '1', ...init.headers},
        signal: AbortSignal.any([this.lifetime.signal, AbortSignal.timeout(40000)]), cache: 'no-store', credentials: 'same-origin'});
    } catch {
      throw new ApiError('Sem resposta do servidor. Se confirmou o envio, consulte a mesma referência antes de tentar novamente.', 0);
    }
    const data = await response.json().catch(() => null);
    if (!response.ok && !(acceptDetail && [409, 422].includes(response.status) && data?.lote?.referencia)) {
      throw new ApiError(data?.detail || 'Não foi possível concluir a operação. Tente consultar a remessa.', response.status);
    }
    if (!data) throw new ApiError('A API retornou uma resposta vazia.', response.status);
    return data as T;
  }
  preview(file: File, provider: Provider, reference: string) {
    const query = new URLSearchParams({provedor: provider, referencia: reference});
    return this.request<Preview>(`/previa?${query}`, {method: 'POST', body: file, headers: {'Content-Type': 'text/csv; charset=utf-8'}});
  }
  confirm(id: string) { return this.request<Detail>(`/previas/${encodeURIComponent(id)}/confirmacao`, {method: 'POST'}, true); }
  balance() { return this.request<{amount: number; currency: string; updated: string}>('/saldo'); }
  list(page: number) { return this.request<Batch[]>(`?pagina=${page}&limite=20`); }
  detail(reference: string) { return this.request<Detail>(`/${encodeURIComponent(reference)}`); }
  reconcile(reference: string) { return this.request<Detail>(`/${encodeURIComponent(reference)}/conciliacao`, {method: 'POST'}); }
}
