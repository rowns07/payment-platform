# Payment Platform

Portal Angular 21 para importar e acompanhar remessas Pix na `payments-api`. O visual segue o frontend Stark: navegação azul-escura, ações violeta, cartões de resumo e tabelas de remessas.

## Executar localmente

Requer Node.js 22.12+ (ou 24) e a `payments-api` deste workspace atualizada, em Java 25.

```bash
nvm use
npm ci
cp .env.example .env
# Edite .env: PAYMENTS_API_KEY deve ser igual à chave da payments-api.
npm start
```

Abra http://127.0.0.1:4300. A API deve estar rodando em http://127.0.0.1:8082; altere `PAYMENTS_API_URL` no `.env` se necessário. As credenciais Stark/Adopay permanecem na configuração da `payments-api`.

`npm run build` compila Angular; `npm run serve` serve o build; `npm run watch` recompila durante o desenvolvimento. Após alterar o frontend, recarregue o navegador. `npm test` executa testes do servidor com upstream simulado, sem enviar pagamentos reais. Execute o build antes dos testes, pois eles verificam os assets públicos.

## Login inicial (frontend)

O portal abre na tela de login. Conta de demonstração: **admin@payment.local**, senha **Payment@123**. A validação é local, sem envio da senha para a `payments-api`. E-mail ou senha incorretos mantêm a tela bloqueada.

A sessão dura até oito horas, é mantida em `sessionStorage` e não armazena senha nem chave de API. Recarregar a aba mantém uma sessão válida. “Sair” remove a sessão, descarta o estado de importação e destrói a tela do portal, interrompendo consultas automáticas e as requisições pendentes no navegador. Isso não cancela uma remessa já recebida pelo servidor. Um link direto de remessa também exige o login antes de consultar seus dados.

Este login é um protótipo de navegação no frontend: as credenciais estão no bundle e a sessão pode ser manipulada no navegador. **Ele não autentica nem protege as rotas do servidor.** A autenticação real e a autorização por usuário devem ser implementadas no backend antes de disponibilizar o portal pela rede. A chave da API continua exclusivamente no servidor.

## Dois testes de envio de remessa

Na pasta `payments-api`, execute com Java 25:

```bash
./mvnw -Dtest=EnvioPortalTest test
```

O teste 01 envia uma remessa para o simulador Stark Bank; o teste 02 envia outra ao simulador Adopay, nessa ordem. Os CSVs estão em `payments-api/src/test/resources/remessas/stark-bank.csv` e `adopay.csv`. Cada um contém dois itens válidos, somando R$ 30,75, e um rejeitado.

Os testes usam a aplicação Java, banco H2 em memória e servidores HTTP em loopback com credenciais fictícias, sem consultar as configurações bancárias locais. Verificam prévia sem envio, bloqueio sem chave, envio apenas dos válidos, conversão dos contratos (Stark em centavos e Adopay em reais), confirmação repetida sem duplicidade, consulta e conciliação. Os dados desaparecem ao terminar o processo; não são remessas nos provedores reais nem aparecem no histórico da instância local normal.

`npm test` também cobre credenciais inválidas, restauração da sessão, expiração e armazenamento corrompido do login.

## Fluxo

1. Importe um CSV UTF-8 de até 1 MiB e 100 pagamentos. O modelo disponível para download contém apenas o cabeçalho, sem dados que possam ser pagos por engano.
2. Escolha Stark Bank ou Adopay e uma referência única. A prévia usa `POST /api/v1/remessas/pix/previa` com o CSV bruto e as queries `provedor` e `referencia`.
3. Revise os pagamentos normalizados e as rejeições retornados pela API. O total exibido é somado em centavos com `BigInt`, evitando arredondamento em lotes grandes. Todos rejeitados bloqueia a confirmação.
4. Confira o resumo e marque a autorização explícita. Somente o `previaId` é usado em `POST /previas/{id}/confirmacao`; os itens não são reconstruídos pelo navegador. Cliques duplicados são bloqueados enquanto a chamada está ativa.
5. Consulte a remessa pelo histórico paginado ou por referência. O detalhe é atualizado por GET a cada 15 segundos enquanto a aba estiver visível. “Conciliar com provedor” consulta a integração pelo endpoint de conciliação; não cria transferências.

Prévias valem por 24 horas. Alterar a importação invalida a prévia na interface e sugere nova referência, pois as referências dos itens CSV dependem da posição no arquivo. Para corrigir rejeitados após envio, crie outro CSV somente com eles.

Uma resposta 202 significa resultado ainda incerto. 409/422 com detalhe da remessa são exibidos como conflito/recusa, não como sucesso. “Recebida pelo provedor” não significa liquidação. A Adopay pode exigir aprovação manual. Erros de rede não provocam repetição automática: consulte a mesma referência e, se necessário, confirme a mesma prévia. Após recarregar a página, o detalhe pode ser reaberto pelo fragmento `#remessa/referencia`; o arquivo e a prévia em edição não são persistidos no navegador.

## Chave e servidor

O navegador chama somente o servidor Node na mesma origem. `server.cjs` acrescenta `X-API-Key` usando `PAYMENTS_API_KEY` do ambiente. Nenhuma credencial é inserida em arquivos Angular, URLs, armazenamento do navegador ou assets. `.env` e diretórios de build/dependências são ignorados pelo Git.

O servidor permite apenas as cinco operações de remessa, limita uploads, aplica timeout e não segue redirects. Não encaminha headers de autenticação fornecidos pelo navegador, cookies ou cabeçalhos do upstream. Acesso entre origens e Hosts externos é bloqueado, com respostas `no-store` e uma CSP restrita.

Esta primeira versão é local: escuta exclusivamente em `127.0.0.1`, com login de demonstração no frontend e sem autenticação de operadores no servidor. Não a exponha por túnel ou proxy público antes de implementar autenticação de usuários, autorização e HTTPS. A chave compartilhada autoriza operações financeiras na API; o isolamento local faz parte do modelo de acesso desta versão.

## Contrato da prévia

A resposta da `payments-api` recebeu o campo aditivo `pagamentos`, com os itens válidos no contrato comum (`favorecido`, `destino`, `valorCentavos`, `referencia`, `observacao`). Ele é o mesmo conjunto persistido e usado no envio. O snapshot original da prévia não foi alterado, preservando a comparação de idempotência com remessas existentes. O portal bloqueia a confirmação se a API ainda não retornar esse campo.

O cabeçalho CSV, na ordem esperada, é:

```csv
Documento,Nome,Valor,Banco,Agencia com digito,Conta com digito,Conta Poupanca,Chave Pix,Observacao
```

Banco é ISPB de oito dígitos. Use conta com dígito separado por hífen; dígito da agência é opcional. Para chave Pix, deixe banco, agência e conta vazios. Valores são em reais sem separador de milhar; vírgulas decimais precisam de aspas quando o delimitador também for vírgula. A validação efetiva é feita exclusivamente pela `payments-api`.

## Dashboard e padrões de interação

O dashboard é a tela inicial após o login. O saldo Stark é consultado pela `payments-api` em `GET /api/v1/remessas/pix/saldo`, autenticado por chave no servidor, usando OAuth `balance:read` na integração. O saldo Adopay permanece identificado como não integrado. Falhas de saldo não impedem o carregamento do histórico. Os indicadores usam as últimas 20 remessas e não representam liquidação financeira.

Confirmações de envio, saída e descarte usam o ConfirmDialog do PrimeNG, com cancelamento por Escape e foco inicial em Cancelar. Consultas e mutações apresentam ProgressSpinner e anúncio de carregamento. Novas ações que exigirem confirmação devem seguir esse mesmo padrão.

## Componentes e estilos

Angular 21 com PrimeNG 21 e Tailwind CSS 4. O tema Aura tem uma paleta roxa personalizada; botões, campos, confirmações, spinners e a tabela paginada de pagamentos usam PrimeNG. Tailwind complementa o layout, mantendo os estilos próprios e a referência visual Stark. Não há dependência de templates ou componentes pagos.

O Tailwind é processado pelo PostCSS e integrado por `tailwindcss-primeui`, sem Preflight para preservar os estilos existentes. O portal carrega sob demanda após o login. Estilos dinâmicos de Angular e PrimeNG recebem um nonce gerado pelo servidor em cada resposta HTML; scripts continuam restritos à mesma origem.
