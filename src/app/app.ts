import { ConfirmationService } from 'primeng/api';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { ProgressSpinnerModule } from 'primeng/progressspinner';
import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PaymentsApi } from './core/api';
import { Batch, Detail, Preview, Provider, money, providerName, stateHelp, stateName, sum, itemStatuses } from './core/models';
import { PaymentTable } from './payment-table';
import { AuthService } from './core/auth.service';

@Component({selector: 'payment-portal', standalone: true, imports: [FormsModule, PaymentTable, ConfirmDialogModule, ButtonModule, InputTextModule, ProgressSpinnerModule], providers: [PaymentsApi, ConfirmationService], templateUrl: './app.html'})
export class Portal implements OnInit, OnDestroy {
  auth = inject(AuthService);
  private api = inject(PaymentsApi);
  view = signal<'dashboard' | 'new' | 'history' | 'detail'>('dashboard');
  balance = signal<number | null>(null); balanceError = signal(''); dashboardRows = signal<Batch[]>([]); dashboardError = signal(''); refreshed = signal('');
  private confirmation = inject(ConfirmationService);
  private resolveDialog?: (value: boolean) => void;
  ask(message: string): Promise<boolean> {
    this.resolveDialog?.(false);
    return new Promise(resolve => {
      this.resolveDialog = resolve;
      this.confirmation.confirm({header: 'Confirmar ação', message, acceptLabel: 'Confirmar', rejectLabel: 'Cancelar', defaultFocus: 'reject', rejectButtonProps: {severity: 'secondary', outlined: true}, accept: () => this.finishConfirmation(true), reject: () => this.finishConfirmation(false)});
    });
  }
  private finishConfirmation(value: boolean) { this.resolveDialog?.(value); this.resolveDialog = undefined; }
  async dashboard() {
    this.view.set('dashboard');
    await this.run('Atualizando dashboard…', async () => {
      this.balanceError.set(''); this.dashboardError.set('');
      const [balance, rows] = await Promise.allSettled([this.api.balance(), this.api.list(0)]);
      if (balance.status === 'fulfilled' && Number.isSafeInteger(balance.value.amount) && balance.value.currency === 'BRL') this.balance.set(balance.value.amount);
      else { this.balance.set(null); this.balanceError.set(balance.status === 'rejected' ? balance.reason.message : 'Saldo em formato não suportado.'); }
      if (rows.status === 'fulfilled') this.dashboardRows.set(rows.value); else { this.dashboardRows.set([]); this.dashboardError.set(rows.reason.message); }
      this.refreshed.set(new Date().toISOString());
    });
  }
  countState(state: string) { return this.dashboardRows().filter(row => row.estado === state).length; }
  step = signal(1);
  busy = signal(''); error = signal(''); notice = signal('');
  preview = signal<Preview | null>(null); detail = signal<Detail | null>(null);
  rows = signal<Batch[]>([]); page = signal(0); loaded = signal(false);
  tab = signal<'valid' | 'rejected'>('valid');
  provider: Provider = 'STARK_BANK'; reference = this.newReference(); file = signal<File | null>(null);
  accepted = false; lookup = ''; attempted = signal(false);
  money = money; providerName = providerName; stateName = stateName; stateHelp = stateHelp;
  total = computed(() => sum(this.preview()?.pagamentos || []));
  detailTotal = computed(() => sum(this.detail()?.pagamentos || []));
  statuses = computed(() => itemStatuses(this.detail()));
  private poll = setInterval(() => {
    if (this.auth.isActive() && this.view() === 'detail' && this.detail() && !this.busy() && !document.hidden) void this.refreshDetail(false);
  }, 15000);
  private onHashChange = () => {
    const match = /^#remessa\/([A-Za-z0-9_-]{1,100})$/.exec(location.hash);
    if (match) void this.openDetail(match[1]);
  };
  ngOnInit() {
    window.addEventListener('hashchange', this.onHashChange);
    if (location.hash.startsWith('#remessa/')) this.onHashChange(); else void this.dashboard();
  }
  ngOnDestroy() { this.finishConfirmation(false); clearInterval(this.poll); window.removeEventListener('hashchange', this.onHashChange); }
  async logout() {
    if (!await this.ask('Deseja sair da plataforma? A importação em edição será descartada. Remessas já enviadas continuarão sendo processadas.')) return;
    history.replaceState(null, '', location.pathname);
    this.auth.logout();
  }
  newReference() { return `pix-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}-${crypto.randomUUID().slice(0, 8)}`; }
  date(value: string) { return new Intl.DateTimeFormat('pt-BR', {dateStyle: 'short', timeStyle: 'short'}).format(new Date(value)); }
  clearMessages() { this.error.set(''); this.notice.set(''); }
  async run(label: string, task: () => Promise<void>) {
    if (this.busy()) return;
    this.clearMessages(); this.busy.set(label);
    try { await task(); } catch (error) { this.error.set(error instanceof Error ? error.message : 'Não foi possível concluir a operação.'); }
    finally { this.busy.set(''); }
  }
  selectFile(event: Event) {
    const input = event.target as HTMLInputElement;
    this.setFile(input.files?.[0] || null);
    input.value = '';
  }
  drop(event: DragEvent) {
    event.preventDefault();
    if (!this.busy()) this.setFile(event.dataTransfer?.files[0] || null);
  }
  setFile(file: File | null) {
    this.clearMessages(); this.file.set(null); this.preview.set(null);
    if (file && (!/\.csv$/i.test(file.name) || file.size === 0 || file.size > 1024 * 1024)) {
      this.error.set('Selecione um CSV não vazio, em UTF-8, de até 1 MiB.'); return;
    }
    this.file.set(file);
  }
  async generatePreview() {
    const file = this.file();
    if (!file || !/^[A-Za-z0-9_-]{1,100}$/.test(this.reference)) return;
    await this.run('Validando arquivo…', async () => {
      const result = await this.api.preview(file, this.provider, this.reference);
      if (!Array.isArray(result.pagamentos) || result.pagamentos.length !== result.validos) {
        throw new Error('Atualize a payments-api para retornar os pagamentos normalizados na prévia.');
      }
      this.preview.set(result); this.tab.set(result.validos ? 'valid' : 'rejected');
      this.accepted = false; this.attempted.set(false); this.step.set(2);
    });
  }
  async edit() { if (!await this.ask('Alterar a importação? A prévia atual será descartada e uma nova referência será gerada.')) return; if (!this.busy() && !this.attempted()) { this.preview.set(null); this.step.set(1); this.reference = this.newReference(); this.clearMessages(); } }
  reviewConfirmation() {
    if (this.preview()?.previaId && this.preview()!.validos > 0) { this.accepted = false; this.clearMessages(); this.step.set(3); }
  }
  async confirm() {
    const preview = this.preview();
    if (!preview?.previaId || !this.accepted) return;
    if (!await this.ask(`Enviar ${preview.validos} pagamento(s), total de ${money(this.total())}, para ${providerName(preview.provedor)}? ${preview.rejeitados.length} item(ns) rejeitado(s) ficará(ão) de fora.`)) return;
    await this.run('Enviando remessa…', async () => {
      this.attempted.set(true);
      const detail = await this.api.confirm(preview.previaId!);
      this.showDetail(detail);
    });
  }
  showDetail(detail: Detail) {
    this.detail.set(detail); this.view.set('detail');
    history.replaceState(null, '', `#remessa/${encodeURIComponent(detail.lote.referencia)}`);
  }
  async openDetail(reference: string) {
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(reference)) { this.error.set('Informe uma referência válida.'); return; }
    await this.run('Consultando remessa…', async () => this.showDetail(await this.api.detail(reference)));
  }
  async refreshDetail(reconcile: boolean) {
    const ref = this.detail()?.lote.referencia;
    if (!ref) return;
    await this.run(reconcile ? 'Conciliando com o provedor…' : 'Atualizando remessa…', async () => {
      this.detail.set(await (reconcile ? this.api.reconcile(ref) : this.api.detail(ref)));
      if (reconcile) this.notice.set('Consulta ao provedor concluída. Confira o estado e a resposta abaixo.');
    });
  }
  async showHistory(page = 0) {
    await this.run('Carregando remessas…', async () => {
      const rows = await this.api.list(page);
      this.rows.set(rows); this.page.set(page); this.loaded.set(true);
    });
    this.view.set('history'); history.replaceState(null, '', location.pathname);
  }
  showNew() {
    if (this.busy()) return;
    this.view.set('new'); this.clearMessages(); history.replaceState(null, '', location.pathname);
  }
  async newBatch() {
    if ((this.file() || this.preview()) && !await this.ask('Iniciar outra remessa e descartar a importação em edição?')) return;
    if (this.busy()) return;
    this.preview.set(null); this.file.set(null); this.detail.set(null); this.step.set(1);
    this.reference = this.newReference(); this.accepted = false; this.attempted.set(false); this.showNew();
  }
  canReconcile() { return ['PENDENTE_CONCILIACAO', 'RECEBIDA_PELO_PROVEDOR'].includes(this.detail()?.lote.estado || ''); }
  providerJson() { return JSON.stringify(this.detail()?.respostaProvedor ?? null, null, 2); }
}
