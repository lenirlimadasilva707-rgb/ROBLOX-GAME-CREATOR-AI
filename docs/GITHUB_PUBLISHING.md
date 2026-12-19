# Como Publicar no GitHub e Gerar o Primeiro APK

Este guia mostra passo a passo como publicar o **ROBLOX GAME CREATOR AI** no GitHub, configurar os secrets e gerar automaticamente seu APK instalável na aba **Releases**.

> **Nota:** Nenhuma publicação é feita automaticamente sem a sua autorização. Siga os passos abaixo usando sua própria conta do GitHub.

---

## Passo 1 — Criar uma conta no GitHub
1. Acesse [github.com](https://github.com) e clique em **Sign up**.
2. Confirme seu e-mail e conclua a criação da conta.

---

## Passo 2 — Criar o repositório público
1. No GitHub, clique em **New repository**.
2. Defina o nome exatamente como: **`roblox-game-creator-ai`**
3. Selecione **Public**.
4. **Não** marque "Add a README file" nem `.gitignore` (o projeto já inclui ambos).
5. Clique em **Create repository**.

---

## Passo 3 — Enviar os arquivos do projeto

Você pode conectar e enviar diretamente pelo painel **GitHub** do AI Studio ou pelo terminal com Git:

```bash
git init
git branch -M main
git add .
git status   # Confira se nenhum arquivo .env, .jks ou senha aparece na lista!
git commit -m "chore: initial public release v1.0.0"
git remote add origin https://github.com/SEU-USUARIO/roblox-game-creator-ai.git
git push -u origin main
```

---

## Passo 4 — Revisar a segurança antes de divulgar
Confirme que:
- `.env` **não** está no repositório (apenas `.env.example`).
- Nenhuma chave `GEMINI_API_KEY`, token pessoal ou arquivo `.jks`/`.keystore` foi enviado.
- As regras em `firestore.rules` foram revisadas para o seu projeto Firebase.

---

## Passo 5 — Configurar GitHub Secrets
1. No seu repositório no GitHub, acesse **Settings → Secrets and variables → Actions**.
2. Clique em **New repository secret** e adicione:
   - `APP_URL`: URL HTTPS pública onde seu app web/backend está hospedado.
   - `GITHUB_REPO`: `SEU-USUARIO/roblox-game-creator-ai`.
3. *(Opcional — recomendado para produção)* Adicione os secrets de assinatura do Android (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`) conforme explicado em `docs/CONFIGURATION.md`.

---

## Passo 6 — Compilar e gerar seu primeiro APK + Release
Crie e envie a tag de versão `v1.0.0`:

```bash
git tag v1.0.0
git push origin v1.0.0
```

Alternativamente, acesse a aba **Actions** no GitHub → **Build Android APK & Release** → **Run workflow**.

O workflow irá:
1. Instalar dependências e validar `npm run lint` + `npm run build`.
2. Configurar JDK 17, Android SDK e Gradle.
3. Compilar o aplicativo Android e gerar o APK.
4. Verificar o arquivo APK e gerar o checksum `SHA256SUMS.txt`.
5. Publicar automaticamente uma **GitHub Release** com o APK anexado para download.

---

## Passo 7 — Compartilhar o link de download
1. Acesse a aba **Releases** no seu repositório:
   `https://github.com/SEU-USUARIO/roblox-game-creator-ai/releases`
2. Copie o link da Release mais recente (`releases/latest`) e compartilhe com outras pessoas.
3. Dentro do próprio aplicativo, o botão **Verificar atualizações** consultará essas Releases automaticamente.
