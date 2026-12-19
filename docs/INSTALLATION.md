# Guia de Instalação — ROBLOX GAME CREATOR AI

## Pré-requisitos
- **Node.js 22+** (ou 20+ com `tsx`)
- **npm** (incluso com o Node.js)
- Conta no **Google AI Studio / Gemini API** para gerar `GEMINI_API_KEY`
- Projeto **Firebase** (Authentication com Google + Cloud Firestore)
- *(Opcional para PC)* **Roblox Studio** e o servidor **MCP oficial do Roblox Studio**
- *(Opcional para APK local)* **JDK 17** e **Android Studio** (API 35)

---

## 1. Instalação Web / Backend Local

```bash
git clone https://github.com/SEU-USUARIO/roblox-game-creator-ai.git
cd roblox-game-creator-ai
npm install
cp .env.example .env
```

Edite `.env` localmente (nunca envie esse arquivo ao GitHub) e preencha `GEMINI_API_KEY`.

Para iniciar em desenvolvimento:
```bash
npm run dev
```

Para compilar e rodar em produção:
```bash
npm run build
NODE_ENV=production npm start
```

---

## 2. Companion para Computador (Roblox Studio MCP)

1. Abra o aplicativo no menu **Studio Connector**.
2. Clique em **Baixar Companion (.mjs)** (ou use `companion/roblox-studio-bridge.mjs` do repositório).
3. Clique em **Gerar pareamento** no app para obter o código temporário de 6 caracteres.
4. No terminal do computador com o Roblox Studio aberto, execute:

```bash
RELAY_URL="wss://SEU-APP-PUBLICO/ws/bridge" \
PAIR_CODE="XXXXXX" \
STUDIO_MCP_CMD="rbx-studio-mcp" \
node roblox-studio-bridge.mjs
```

No Windows (PowerShell):
```powershell
$env:RELAY_URL="wss://SEU-APP-PUBLICO/ws/bridge"
$env:PAIR_CODE="XXXXXX"
$env:STUDIO_MCP_CMD="rbx-studio-mcp"
node roblox-studio-bridge.mjs
```

---

## 3. Instalação no Android (APK)

1. Baixe o arquivo `.apk` da seção **Releases** do repositório no GitHub.
2. No dispositivo Android, abra o APK baixado.
3. Caso solicitado pelo sistema, autorize a instalação a partir do navegador/gerenciador de arquivos escolhido.
4. O aplicativo não executa instalações silenciosas e sempre respeita a confirmação manual do usuário.
