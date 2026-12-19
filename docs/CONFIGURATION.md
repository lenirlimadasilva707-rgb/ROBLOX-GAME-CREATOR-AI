# Configuração e Secrets — ROBLOX GAME CREATOR AI

## Variáveis de Ambiente (Servidor)

Copie `.env.example` para `.env` em desenvolvimento local ou configure no painel de secrets do seu provedor de hospedagem:

| Variável | Obrigatória | Descrição |
| --- | --- | --- |
| `PORT` | Não (`3000`) | Porta HTTP/WebSocket do servidor Express. |
| `GEMINI_API_KEY` | Sim | Chave da API Gemini mantida exclusivamente no backend. |
| `APP_URL` | Recomendada | URL HTTPS pública do app hospedado (ex.: Cloud Run). |
| `GITHUB_REPO` | Opcional | Repositório padrão para o verificador de atualizações (`usuario/roblox-game-creator-ai`). |
| `GITHUB_TOKEN` | Opcional | Token apenas no servidor caso precise aumentar o limite da API do GitHub. |

> **Importante:** Nunca use o prefixo `VITE_` em chaves privadas (`GEMINI_API_KEY`, `GITHUB_TOKEN`).

---

## Firebase (Banco de Dados e Login Google)

1. Use `firebase-applet-config.example.json` como modelo caso queira apontar o app para um projeto Firebase próprio.
2. Ative **Google** em *Firebase Console → Authentication → Sign-in method*.
3. Crie um banco **Cloud Firestore** e publique as regras de `firestore.rules`.
4. Adicione o domínio do app em *Authentication → Settings → Authorized domains*.

> As chaves web do Firebase (`apiKey`, `authDomain`, etc.) identificam o projeto no cliente, enquanto a proteção real dos dados é feita por `firestore.rules`.

---

## GitHub Secrets para Compilação do APK

Em *GitHub → Settings → Secrets and variables → Actions*, configure:

| Secret | Descrição |
| --- | --- |
| `APP_URL` | URL HTTPS pública carregada pelo aplicativo Android (WebView). |
| `GITHUB_REPO` | Ex.: `seu-usuario/roblox-game-creator-ai`. |
| `ANDROID_KEYSTORE_BASE64` | *(Opcional)* Keystore `.jks` codificada em Base64 para APK assinado de produção. |
| `ANDROID_KEYSTORE_PASSWORD` | *(Opcional)* Senha da keystore. |
| `ANDROID_KEY_ALIAS` | *(Opcional)* Alias da chave dentro da keystore. |
| `ANDROID_KEY_PASSWORD` | *(Opcional)* Senha da chave. |

Para converter sua keystore em Base64 (sem enviá-la ao Git):
```bash
base64 -w 0 release.jks > keystore.b64.txt
```
Copie o conteúdo de `keystore.b64.txt` para o Secret `ANDROID_KEYSTORE_BASE64` e apague o arquivo temporário imediatamente.

> Se os secrets de assinatura ainda não forem configurados, o GitHub Actions gera automaticamente um APK de compilação debug instalável para testes iniciais.
