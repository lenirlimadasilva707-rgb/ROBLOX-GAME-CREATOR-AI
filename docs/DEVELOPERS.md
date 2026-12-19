# Guia para Desenvolvedores — ROBLOX GAME CREATOR AI

## Arquitetura

- **Frontend (`src/`)**: React 19 + TypeScript + Vite 8 + Tailwind CSS v4.
  - `src/components/`: módulos independentes (AI Game Builder, Script Studio, UI Builder, Media Studio, Studio Connector, Visual AI & Testes, Creator Store, Tools, Projects, UpdatesModal).
  - `src/lib/api.ts`: cliente HTTP tipado comunicando com `/api/*`.
  - `src/lib/firebase.ts` e `src/lib/db.ts`: integração Firestore com tratamento estruturado de erros (`handleFirestoreError`) e validação de payloads.
  - `src/lib/localImages.ts`: persistência local (IndexedDB) para imagens geradas, evitando o limite de 1 MB por documento no Firestore.
- **Backend (`server.ts`)**: Express + WebSocket (`ws`) + SDK oficial `@google/genai` (Interactions API).
  - Nunca expõe `GEMINI_API_KEY` ao navegador.
  - Todas as entradas são validadas com `zod`.
  - Proxy da Creator Store restrito a `https://apis.roblox.com`.
  - Consulta de atualizações restrita a `https://api.github.com`.
- **Companion (`companion/roblox-studio-bridge.mjs`)**: ponte Node.js entre WebSocket seguro e o processo local do servidor MCP oficial do Roblox Studio (`spawn` com `shell: false`).
- **Android (`android/`)**: projeto Gradle/Kotlin (`MainActivity.kt`) com WebView segura, upload de arquivos para o Visual AI Agent, suporte a download e abertura externa de links de Release no navegador.

---

## Rotas Principais da API

| Rota | Método | Finalidade |
| --- | --- | --- |
| `/api/health` | GET | Verifica disponibilidade do servidor e chave Gemini. |
| `/api/ai/chat` | POST | Chat especializado em Roblox/LuaU. |
| `/api/ai/game-plan` | POST | Gera blueprint estruturado JSON do jogo. |
| `/api/ai/script` | POST | Gera script LuaU com nome e caminho no Explorer. |
| `/api/ai/ui-builder` | POST | Gera código `Instance.new` + prévia responsiva. |
| `/api/ai/vision` | POST | Analisa capturas de tela (multimodal). |
| `/api/ai/tool` | POST | Executa Description, Idea, Fixer, Gamepass, Update, Teacher, Store Audit e Test Diagnose. |
| `/api/ai/image` | POST | Gera thumbnails (16:9) e ícones (1:1). |
| `/api/creator-store/search` | GET | Proxy seguro para busca na Creator Store. |
| `/api/bridge/create-session` | POST | Cria código temporário de pareamento MCP. |
| `/api/bridge/status/:sessionId` | GET | Status real do Companion e ferramentas MCP. |
| `/api/bridge/command` | POST | Envia comando JSON-RPC MCP ao Companion conectado. |
| `/api/companion/download` | GET | Baixa `roblox-studio-bridge.mjs`. |
| `/api/updates/check` | GET | Consulta Releases oficiais no GitHub. |

---

## Comandos Úteis

```bash
npm run dev      # Inicia frontend + API + WebSocket em localhost:3000
npm run lint     # Checa tipos TypeScript (tsc --noEmit)
npm run build    # Gera bundle de produção em dist/
```

---

## Boas Práticas para Contribuições

1. Atualize `firebase-blueprint.json` e `firestore.rules` sempre que modificar entidades ou campos do Firestore.
2. Nunca insira chaves, tokens ou keystores no código.
3. Mantenha `APP_VERSION` (`src/types.ts`), `package.json` (`version`) e `android/app/build.gradle.kts` (`versionName`) sincronizados antes de criar uma tag `vX.Y.Z`.
4. Atualize o `CHANGELOG.md` a cada Release.
