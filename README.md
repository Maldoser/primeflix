# Stremio Facil

Loja + configurador: o cliente cria a conta Stremio no proprio site, escolhe as
preferencias e paga para aplicar tudo na conta. A senha nao fica salva.

## Fluxo

1. **Plano** - o cliente escolhe Mensal ou Anual na home.
2. **Conta** - o site chama `register` na API da Stremio com o e-mail e a senha que o
   cliente digitou. A conta ja nasce na Stremio; a senha e descartada. Quem ja tem
   conta usa "Ja tenho conta". Criar ou entrar nao exige pagamento.
3. **Preferencias** - a tela mostra as opcoes dos grupos do plano, sem nomes de addons:
   - `conteudo` (Filmes e series): qualidades, audio, catalogos, fallback, resolucao
     exata, tamanho.
   - `canais` (Canais ao vivo): manifest fixo (sem opcoes publicas).
   - `fontes` (Fontes extras): provedores, ordenacao, limite, idioma, exclusao de
     resolucoes, seeders, tamanho, Debrid (incluindo Put.io) e chave.
4. **Pagamento** - `off` (teste), `manual` (Pix confirmado no painel) ou `mercadopago`
   (checkout automatico com Pix/cartao). O pedido e criado na revisao e so libera a
   instalacao depois de pago - exceto para um teste gratis ativo.
5. **Instalar** - o servidor valida os manifests, busca a colecao atual da conta,
   adiciona so o que falta, consome o pedido e apaga a chave de acesso da sessao.
   No teste gratis a sessao continua para a pessoa ajustar as preferencias.
6. **Tutoriais** - pagina `/tutoriais` com guias de TV, celular e PC (em construcao).

## Teste gratis

A pagina `/teste` cria uma conta com **so o e-mail**:

1. O cliente aceita os termos e informa o e-mail.
2. O site gera uma senha aleatoria, cria a conta na Stremio e mostra a senha
   **uma unica vez**. Ela tambem fica criptografada no banco para aparecer de
   novo na tela de instalacao do teste.
3. A pessoa cai direto nas preferencias e instala sem pagar.
4. No painel `/admin` existe a lista de testes com botao **Encerrar conta**.
5. Ao vencer (padrao: 48h), uma limpeza automatica roda a cada minuto:
   - remove os addons da conta;
   - pede a exclusao da conta na Stremio;
   - derruba a sessao atual.

> A Stremio trata a exclusao como **solicitacao** e pode segurar a conta por
> obrigacao legal. Por isso o encerramento corta o acesso na hora (addons +
> sessao) e deixa a exclusao pedida. O e-mail do teste fica bloqueado para um
> novo teste.

Variaveis no `.env`:

```ini
TRIAL_ENABLED=true
TRIAL_MINUTES=3
TRIAL_HOURS=48
TRIAL_PLAN=mensal
```

`TRIAL_MINUTES` tem prioridade sobre `TRIAL_HOURS`. Para um teste curto, use
`TRIAL_MINUTES=3`; para producao, deixe vazio e ajuste `TRIAL_HOURS`.

> **White-label:** nomes, sites e URLs de manifest nao sao enviados ao navegador.
> O mapeamento acima e interno, so para manutencao do `src/catalog.js`.

## Rodar

```powershell
cd stremio-store
node src/server.js
```

Abre em `http://localhost:3000`. Sem dependencia externa: Node 22+ e a biblioteca
padrao (`node:sqlite`, `fetch`). O banco fica em `.data/app.db`.

Crie `.env` a partir do `.env.example`.

## Pagamento

### off (padrao)

Nao cobra nada. Serve para testar o fluxo inteiro.

### manual

1. Preencha `PIX_KEY` (obrigatoria), `PIX_NAME` e `PIX_CITY`. Sem `PIX_KEY` o checkout
   falha na hora com `Pagamento manual sem PIX_KEY configurada.`
2. O cliente ve a chave Pix e o pedido fica `pending`.
3. Voce confirma em `/admin` com o `ADMIN_TOKEN`, ou:

```powershell
curl -X POST http://localhost:3000/api/admin/orders/SEU_ORDER_ID/confirm -H "x-admin-token: SEU_TOKEN"
```

A pagina do cliente atualiza sozinha a cada 8 segundos.

### mercadopago

1. Preencha `MP_ACCESS_TOKEN` (e `MP_WEBHOOK_SECRET`, se usar assinatura).
2. Coloque `PAYMENT_MODE=mercadopago`.
3. Configure a URL publica em `PUBLIC_URL` (precisa ser https e acessivel pelo MP).
4. O webhook e `POST /api/webhooks/mercadopago`.

## Planos e addons

Planos atuais (mesmo acesso nos dois; muda so o ciclo de cobranca):

- **Mensal** - R$ 17,90/mes.
- **Anual** - R$ 149,90/ano (equivale a R$ 12,49/mes; economia de R$ 64,90
  sobre doze meses avulsos).

> A cobranca recorrente automatica ainda nao esta ligada. Hoje o checkout cobra
> uma vez; a assinatura no cartao com cobranca depois do teste fica para a
> proxima etapa.

## Assinaturas e renovacao

- Cada pedido pago cria ou estende uma assinatura: Mensal soma 1 mes e Anual
  soma 12 meses. Renovar antes de vencer preserva os dias restantes.
- O painel `/admin` mostra quem vence primeiro, destaca os proximos 7 dias,
  copia o aviso para WhatsApp, renova no plano Mensal ou Anual e suspende na hora.
- Quando vence sem pagamento, o agendador remove os addons do cliente e marca a
  assinatura como suspensa. Ao renovar, o site reinstala os addons guardados.
- O pagamento segue manual por Pix; a confirmacao e a renovacao sao feitas no
  painel.

- `src/plans.js` - nome, preco, o que cada plano inclui.
- `src/catalog.js` - addons, opcoes e como a URL do manifest e montada.

Para adicionar um quarto addon: crie a entrada em `addonCatalog`, adicione a chave
no plano e, se ele tiver opcoes, descreva os campos. A tela se monta sozinha.

> Toda instalacao remove automaticamente o **WatchHub** (`org.stremio.watchhub`)
> da colecao da conta, inclusive quando os addons do site ja estavam instalados.

## Seguranca e privacidade

- A senha nunca e gravada nem logada.
- A `authKey` fica em um cookie `httpOnly` criptografado (AES-256-GCM) que expira em
  60 minutos. No teste gratis e nas assinaturas ativas ela tambem fica no banco,
  criptografada, para permitir atualizacoes, suspensao e reativacao.
- O banco guarda pedidos (plano, valor, status e e-mail opcional), testes (e-mail,
  validade e `authKey` criptografada), assinaturas (e-mail, vencimento, `authKey`
  criptografada e URLs dos addons) e contadores anonimos de instalacao. Nenhuma
  senha e gravada.
- CSP restritiva, sem script ou estilo inline, `X-Frame-Options: DENY`.
- Rate limit por IP em registro, login, pedidos, testes e instalacao.
- Verificacao de origem nos POSTs.
- Criar conta e entrar sao gratuitos; o pagamento libera a instalacao. Cada pedido
  so libera uma instalacao. Se a sessao expirar antes de instalar, o pedido ja
  consumido nao serve para entrar de novo - e preciso um novo pedido ou atendimento
  manual. Um teste gratis ativo dispensa o pedido ate vencer.

## Teste de ponta a ponta ja executado

- `register` real na API da Stremio: OK.
- `addonCollectionGet` / `addonCollectionSet`: OK.
- Os quatro grupos instalados e relidos na conta de teste: OK.
- Teste gratis criado com e-mail + senha gerada: OK.
- Instalacao sem pagamento durante o teste: OK.
- Encerramento manual e automatico: addons removidos, `logout` OK e
  `deleteAccount` solicitado.

## Limites

- `api.strem.io` nao e uma API oficial com contrato. Pode mudar, limitar ou pedir
  captcha. Se o registro falhar, o site mostra o erro e nao cria nada.
- FenixFlix, FrostStream e Torrentio sao projetos de terceiros. Podem sair do ar ou
  mudar as opcoes sem aviso. O site valida o manifest antes de instalar.
- O valor do plano e pelo acesso/configuracao assistida. O Stremio em si e gratuito.
- Para vender, use gateway que aceite o seu modelo e confira o enquadramento do
  servico e do conteudo dos addons.
