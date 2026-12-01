export type Provider = 'STARK_BANK' | 'ADOPAY';
export type State = 'REGISTRADA' | 'PENDENTE_CONCILIACAO' | 'RECEBIDA_PELO_PROVEDOR' | 'RECUSADA_PELO_PROVEDOR' | 'CONFLITO_NO_PROVEDOR';
export interface Payment {
  referencia: string;
  valorCentavos: number;
  favorecido: {nome: string; documento: string};
  destino: {tipo: 'CHAVE_PIX' | 'CONTA_BANCARIA'; chave?: string; ispb?: string; agencia?: string;
    digitoAgencia?: string; conta?: string; digitoConta?: string; tipoConta?: string};
  observacao?: string;
}
export interface Rejection { registro: number; referencia?: string; motivo: string }
export interface Preview {
  previaId?: string; referencia: string; provedor: Provider; recebidos: number; validos: number;
  totalValidoCentavos: number; pagamentos: Payment[]; rejeitados: Rejection[];
}
export interface Batch {
  referencia: string; provedor: Provider; estado: State; criada: string; atualizada: string;
}
export interface Detail {
  lote: Batch; pagamentos: Payment[]; rejeitados: Rejection[]; respostaProvedor?: unknown; httpProvedor?: number;
}
export interface ItemStatus { status: string; bankStatus: string; reason: string }
export function itemStatuses(detail: Detail | null): Record<string, ItemStatus> {
  if (!detail?.respostaProvedor || typeof detail.respostaProvedor !== 'object') return {};
  const response = detail.respostaProvedor as Record<string, unknown>;
  const transfers = response['transferencias'] as {itens?: unknown} | undefined;
  const items = detail.lote.provedor === 'STARK_BANK' ? response['items'] : transfers?.itens;
  if (!Array.isArray(items)) return {};
  const result: Record<string, ItemStatus> = Object.create(null);
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const ref = detail.lote.provedor === 'STARK_BANK' ? item.externalId : item.idExterno;
    const text = (value: unknown) => typeof value === 'string' ? value : '';
    if (typeof ref === 'string') result[ref] = {
      status: text(item.status) || 'Sem estado informado', bankStatus: text(item.bankStatus || item.adopayStatus),
      reason: text(item.errorMessage || item.motivoErro),
    };
  }
  return result;
}
export const providerName = (provider: Provider) => provider === 'STARK_BANK' ? 'Stark Bank' : 'Adopay';
export const stateName: Record<State, string> = {
  REGISTRADA: 'Registrada', PENDENTE_CONCILIACAO: 'Pendente de conciliação',
  RECEBIDA_PELO_PROVEDOR: 'Recebida pelo provedor', RECUSADA_PELO_PROVEDOR: 'Recusada pelo provedor',
  CONFLITO_NO_PROVEDOR: 'Conflito no provedor',
};
export const stateHelp: Record<State, string> = {
  REGISTRADA: 'A remessa foi salva, mas o envio ainda não foi concluído. Verifique a configuração do serviço antes de confirmar a mesma prévia novamente.',
  PENDENTE_CONCILIACAO: 'O envio está em andamento ou tem resultado incerto. Concilie esta referência para consultar o provedor; não crie outra remessa com os mesmos pagamentos.',
  RECEBIDA_PELO_PROVEDOR: 'O provedor reconheceu a remessa. Isso não comprova a liquidação dos pagamentos. Concilie e confira a resposta do provedor. Na Adopay, a aprovação pode ser manual.',
  RECUSADA_PELO_PROVEDOR: 'A integração recusou a requisição. Confira o código HTTP e investigue a recusa antes de preparar uma nova remessa.',
  CONFLITO_NO_PROVEDOR: 'A referência está em conflito no serviço de destino. Confira a remessa diretamente no provedor antes de qualquer novo envio.',
};
export function money(value: number | bigint): string {
  const raw = BigInt(value);
  const cents = raw < 0n ? -raw : raw;
  return `${raw < 0n ? '-' : ''}R$ ${new Intl.NumberFormat('pt-BR').format(cents / 100n)},${String(cents % 100n).padStart(2, '0')}`;
}
export const sum = (items: Payment[]) => items.reduce((total, item) => total + BigInt(item.valorCentavos), 0n);
