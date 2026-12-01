import { TableModule } from 'primeng/table';
import { Component, input } from '@angular/core';
import { Payment, ItemStatus, money } from './core/models';
@Component({
  selector: 'payment-table', standalone: true, imports: [TableModule],
  template: `
    <div class="table-scroll" tabindex="0" aria-label="Itens válidos da remessa">
      <p-table [value]="items()" dataKey="referencia" [paginator]="items().length > 10" [rows]="10" [rowsPerPageOptions]="[10, 25, 50, 100]"><ng-template #header><tr><th>Favorecido</th><th>Destino</th><th>Referência / observação</th>@if (statuses()) {<th>Situação no provedor</th>}<th class="numeric">Valor</th></tr></ng-template>
      <ng-template #body let-item>
        <tr><td><strong>{{ item.favorecido.nome }}</strong><small>{{ item.favorecido.documento }}</small></td>
          <td>@if (item.destino.tipo === 'CHAVE_PIX') {<span class="mini-label">Chave Pix</span><span>{{ item.destino.chave }}</span>}
          @else {<span>ISPB {{ item.destino.ispb }}</span><small>Ag. {{ item.destino.agencia }}{{ item.destino.digitoAgencia ? '-' + item.destino.digitoAgencia : '' }} · Conta {{ item.destino.conta }}-{{ item.destino.digitoConta }}</small><small>{{ item.destino.tipoConta }}</small>}</td>
          <td><span class="reference">{{ item.referencia }}</span><small>{{ item.observacao || 'Sem observação' }}</small></td>
          @if (statuses(); as states) {<td>@if (states[item.referencia]; as state) {<span class="badge">{{ state.status }}</span>@if (state.bankStatus) {<small>Banco: {{ state.bankStatus }}</small>}@if (state.reason) {<small class="negative">{{ state.reason }}</small>}} @else {<span class="muted">Ainda não informado</span>}</td>}
          <td class="numeric amount">{{ money(item.valorCentavos) }}</td></tr>
      </ng-template><ng-template #emptymessage><tr><td [attr.colspan]="statuses() ? 5 : 4" class="empty">Nenhum item válido nesta prévia.</td></tr></ng-template></p-table>
    </div>`,
})
export class PaymentTable {
  items = input.required<Payment[]>(); statuses = input<Record<string, ItemStatus> | null>(null); money = money;
}
