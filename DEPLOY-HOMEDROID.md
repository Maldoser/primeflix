# Subir o Prime Flix no HomeDroid

Guia da hospedagem real: celular Android antigo rodando o HomeDroid 1.1.0, servidor Node.js do Prime Flix e acesso público por Cloudflare Tunnel.

O pacote pronto está em `primeflix-homedroid.zip` (4,1 MB). Ele não leva `.env`, banco de teste nem backups.

SHA-256 do zip:

```
996F4638413111E1E79835A9CC830D761D733E40EB4F960AC441FEEDA0FE0485
```

---

## O que já está preparado

- `DATA_DIR` no `src/config.js`: o banco pode ficar fora da pasta do deploy.
- `APP_SECRET` e `ADMIN_TOKEN` de produção gerados em `deployment-secrets.txt`.
- Zip sem segredos e sem dados de teste.
- Log de inicialização mostra porta e pasta do banco.

**Regra de ouro:** no HomeDroid, o deploy apaga e recria a pasta do projeto a cada atualização (mantém só `node_modules` e `.venv`). Por isso o banco **não pode** ficar em `.data` dentro do projeto. Vamos usar:

```
DATA_DIR=/srv/primeflix-data
```

Essa pasta fica fora do projeto e sobrevive a redeploys.

---

## Etapa 0 — o que precisa ter

- Celular Android 8.0+ (64 bits recomendado), 2 GB de RAM ou mais.
- Carregador e Wi-Fi estável. O servidor precisa ficar ligado 24h.
- Conta Cloudflare e um domínio com DNS na Cloudflare.
- Este PC para abrir o dashboard e enviar o zip.

Não precisa de root, Termux, porta aberta no roteador ou IP fixo.

---

## Etapa 1 — instalar e preparar o HomeDroid

1. Baixe o APK arm64 no celular:

   ```
   https://github.com/sudiptacmd/homedroid/releases/download/v1.1.0/homedroid-1.1.0-arm64-v8a.apk
   ```

   Se o celular for 32 bits, use `homedroid-1.1.0-armeabi-v7a.apk`. Na dúvida, o universal.

2. Abra o APK e permita instalar de fontes desconhecidas para o navegador/gerenciador de arquivos.

3. Abra o HomeDroid e toque em **Start server**.

4. Anote o endereço mostrado, algo como `http://192.168.1.20:8800`, e a senha do dashboard (**Dashboard login**).

5. No celular: **Settings → Battery settings → allow** (permitir sem restrição).
   - Samsung: adicione o HomeDroid em **Apps que nunca dormem**.
   - Xiaomi/Motorola/etc.: desative a otimização de bateria para o app.

6. No roteador, reserve o IP do celular (DHCP reservation) para o endereço não mudar.

7. Ainda nas configurações do HomeDroid, ligue **Start on boot** (iniciar com o celular). Assim o servidor volta sozinho depois de uma queda de energia ou reinício.

8. Abra o dashboard no PC: `http://IP-DO-CELULAR:8800`.

> Deixe o celular ventilado e, se possível, use limite de carga (80%) ou a função Battery guard com tomada inteligente. Bateria estufada não pode ficar em serviço.

---

## Etapa 2 — Cloudflare Tunnel (HTTPS público)

O cliente precisa abrir os addons por HTTPS de qualquer lugar. O túnel resolve isso sem abrir porta no roteador.

1. Coloque o domínio na Cloudflare (nameservers da Cloudflare no registrador).

2. No painel Cloudflare, vá em **Zero Trust → Networks → Tunnels → Create a tunnel**.

3. Escolha **Cloudflared**, dê um nome (ex.: `primeflix`) e crie.

4. Na tela do conector, copie **somente o token** que aparece depois de `--token`.

5. No dashboard do HomeDroid: **Modules → Cloudflare Tunnel**.
   - Cole o token.
   - Ligue o módulo (**Turn on**).
   - Espere ficar conectado.

6. Ainda no túnel da Cloudflare, abra **Public Hostname → Add a public hostname**:
   - Subdomain: `primeflix` (ou outro)
   - Domain: seu domínio
   - Path: vazio
   - Service: **HTTP**
   - URL: `localhost:3000`

   O resultado será algo como `https://primeflix.seudominio.com`.

7. Cloudflare → **SSL/TLS → Overview**: modo **Full**.
   Em **Edge Certificates**, ligue **Always Use HTTPS**.

> A porta 3000 é a do deploy que vamos criar. Antes do deploy, o hostname pode responder 502 — é normal.

---

## Etapa 3 — criar o deploy no HomeDroid

No dashboard do PC:

1. Vá em **Deployments → New deployment** e escolha **Upload** (arquivo), não Git.

2. Preencha:

   | Campo | Valor |
   |---|---|
   | Name | `primeflix` |
   | Port | `3000` |
   | Runtime | `node` |
   | Build command | deixe vazio |
   | Start command | `npm start` |
   | Archive | `primeflix-homedroid.zip` |

3. Em **Environment variables**, adicione exatamente estas:

   ```
   PUBLIC_URL=https://primeflix.seudominio.com
   PAYMENT_MODE=manual
   PIX_KEY=chave-pix-real
   PIX_NAME=Nome do recebedor
   PIX_CITY=Cidade
   ADMIN_TOKEN=<copie de deployment-secrets.txt>
   APP_SECRET=<copie de deployment-secrets.txt>
   DATA_DIR=/srv/primeflix-data
   TRIAL_ENABLED=true
   TRIAL_MINUTES=2880
   TRIAL_PLAN=mensal
   RENEWAL_ENABLED=true
   RENEWAL_DAYS=7
   ```

   Opcionais, só quando usar:

   ```
   TELEGRAM_BOT_TOKEN=
   TELEGRAM_CHAT_ID=
   MP_ACCESS_TOKEN=
   MP_WEBHOOK_SECRET=
   ```

4. Clique em **Create**. O HomeDroid vai descompactar, instalar e iniciar.

5. Abra o deploy e acompanhe o log. O final deve mostrar algo como:

   ```
   Site em https://primeflix.seudominio.com
   Porta: 3000
   Banco: /srv/primeflix-data
   Pagamento: manual
   Teste gratis: 48 horas no plano mensal
   ```

6. Se o log disser `runtime: static`, edite o deploy e force **Runtime: node**.

---

## Etapa 4 — conferir se subiu

No PC:

1. Local: `http://IP-DO-CELULAR:3000/api/health` deve responder `{"ok":true}`.
2. Público: `https://primeflix.seudominio.com/api/health` deve responder igual.
3. Abra o site público e navegue: home, planos, tutoriais.
4. Abra `/admin`, cole o `ADMIN_TOKEN` e clique em **Atualizar tudo**.
5. Confira se os addons aparecem como **No ar** em Saúde dos addons.

Se o túnel der 502, veja o log do deploy: o app provavelmente não iniciou.

---

## Etapa 5 — teste de ponta a ponta

Faça com um e-mail seu, não de cliente:

1. Abra `/teste` no domínio público.
2. Crie o teste de 48h.
3. Copie o e-mail e a senha gerados.
4. No Stremio (celular/PC), entre com essa conta e confira se os addons do Prime Flix aparecem.
5. Abra um título e veja se as fontes respondem.
6. No `/admin`, confira o teste ativo, o pedido e a assinatura.
7. Confirme um Pix manual de teste e veja o acesso virar assinatura.
8. Use o addon **Renovação** dentro do Stremio e abra o link pessoal `/renovar/...`.

Só depois disso libere para os conhecidos do beta.

> O teste de 48h apaga a conta e os addons quando vence. Para não perder um teste seu, transforme em assinatura antes do prazo ou encerre pelo painel.

---

## Etapa 6 — atualizações e backup

### Atualizar o código

1. Gere um zip novo (sem `.env`, sem `.data`, sem backups).
2. **Deployments → primeflix → Upload** do novo arquivo ou **Redeploy**.
3. O banco continua em `/srv/primeflix-data`.

### Backup do banco

O arquivo real fica em `/srv/primeflix-data/app.db` dentro do Alpine.

Opções:

- **Admin → Baixar backup do banco**: gera e baixa um `.db` já com o WAL consolidado.
- Pelo dashboard do HomeDroid, verifique **Databases**.
- Por SSH/SFTP no HomeDroid, entre no Alpine e copie o arquivo para uma pasta acessível.

Faça backup antes de qualquer atualização grande.

### Atualizar o HomeDroid

Dashboard → **Settings → App updates**. As atualizações mantêm apps e dados.

---

## Problemas comuns

| Sintoma | Causa provável | Correção |
|---|---|---|
| Deploy fica em `runtime: static` | o runtime não foi reconhecido | edite e escolha `node` |
| `ERR_UNKNOWN_BUILTIN_MODULE: node:sqlite` | Node antigo no Alpine | atualize o HomeDroid (Alpine 3.24 traz Node 24) |
| `EADDRINUSE` | porta 3000 ocupada | use outra porta e ajuste o túnel |
| Site local abre, público dá 502 | túnel apontando para porta errada | serviço `HTTP` → `localhost:3000` |
| Addons não abrem no Stremio | `PUBLIC_URL` errado | coloque a URL pública exata, sem barra no final, e redeploy |
| Banco some depois de atualizar | `DATA_DIR` não definido | defina `/srv/primeflix-data` e redeploy |
| App para sozinho | economia de bateria | libere o HomeDroid e trave o app em segundo plano |
| Webhook do Mercado Pago não chega | `PUBLIC_URL`/túnel | confirme a URL pública em `/api/health` e no painel do MP |

---

## Ordem resumida

1. Instalar APK e iniciar servidor.
2. Liberar bateria e reservar IP.
3. Criar túnel Cloudflare e hostname para `localhost:3000`.
4. Criar deploy Upload, runtime node, porta 3000, variáveis.
5. Testar `/api/health` local e público.
6. Abrir `/admin` e conferir addons.
7. Rodar um teste de 48h e validar no Stremio.
8. Trocar Pix de teste pelos dados reais.
9. Só então convidar o pessoal do beta.
