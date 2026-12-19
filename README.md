# ROBLOX GAME CREATOR AI

> **Sua ideia. Seu jogo. Nossa inteligência.**

Uma inteligência artificial especializada em criação de jogos Roblox, geração de scripts LuaU, criação de thumbnails, desenvolvimento de interfaces, construção de mapas e integração com Roblox Studio via protocolo MCP.

---

## Recursos Principais

- **AI Game Builder**: Transforma descrições em blueprints completos (zonas de mapa, pastas do Explorer, sistemas, scripts LuaU, interfaces UI, pesquisas recomendadas na Creator Store e checklist de testes) e inclui chat inteligente.
- **Script Generator (LuaU)**: Gera sistemas completos (DataStore, leaderstats, pets, lojas, gamepasses, economia, eventos, NPCs e raridade) sempre indicando nome e caminho exato no Explorer.
- **Professional UI Builder**: Constrói interfaces responsivas para PC e celular usando instâncias reais (`ScreenGui`, `Frame`, `UICorner`, `UIStroke`, `TweenService`) com prévia interativa.
- **Thumbnail & Icon Generator**: Gera artes 16:9 e 1:1 com a API Gemini Image Generation e mantém galeria local no dispositivo.
- **Studio Connector & MCP**: Conecta o aplicativo Web/Android ao servidor MCP oficial do Roblox Studio através do Companion Node.js (`companion/roblox-studio-bridge.mjs`).
- **Visual AI Agent & Testes**: Analisa capturas de tela reais do Roblox Studio com visão computacional e diagnostica erros do Output/console.
- **Creator Store Access**: Pesquisa modelos na Creator Store e audita scripts desconhecidos antes da inserção.
- **Outras Ferramentas**: Game Description Generator, Game Idea Generator, Script Fixer, Gamepass Creator, Update Announcement Generator e Roblox Teacher.
- **Sistema de Projetos**: Autenticação Google e sincronização em nuvem no Firebase Firestore (projetos, scripts, interfaces, assets e histórico).
- **Verificador de Atualizações**: Consulta Releases oficiais no GitHub e direciona para a página oficial de download (sem instalações silenciosas).

---

## Estrutura do Repositório

```text
roblox-game-creator-ai/
├── android/                           # Projeto Android nativo (Gradle + Kotlin)
│   ├── app/src/main/java/...          # MainActivity.kt (WebView segura + uploads)
│   ├── app/src/main/res/              # Ícones, tema branco e azul, strings
│   └── app/build.gradle.kts           # Build e assinatura via GitHub Secrets
├── companion/
│   └── roblox-studio-bridge.mjs       # Aplicativo auxiliar PC <-> Roblox Studio MCP
├── docs/
│   ├── INSTALLATION.md                # Guia de instalação completo
│   ├── CONFIGURATION.md               # Variáveis, Firebase e GitHub Secrets
│   ├── DEVELOPERS.md                  # Arquitetura e guia para desenvolvedores
│   └── GITHUB_PUBLISHING.md           # Passo a passo para publicar e gerar APK
├── public/                            # Manifesto PWA e ícone SVG
├── src/
│   ├── assets/images/                 # Imagens de referência do estúdio
│   ├── components/                    # Telas e componentes React modulares
│   ├── lib/                           # API client, Firebase, Firestore e IndexedDB
│   ├── App.tsx                        # Shell principal e navegação responsiva
│   ├── index.css                      # Tema Tailwind v4 (branco e azul cobalto)
│   └── types.ts                       # Tipos e enums compartilhados
├── .github/workflows/
│   ├── ci.yml                         # Verificação contínua (lint + build web)
│   └── android-release.yml            # Build do APK + publicação na GitHub Release
├── .env.example                       # Modelo de variáveis sem credenciais reais
├── firebase-blueprint.json            # Esquema de entidades e coleções Firestore
├── firestore.rules                    # Regras de segurança do Firestore
├── security_spec.md                   # Invariantes de segurança
├── server.ts                          # Backend Express + Relay WebSocket MCP + IA
├── CHANGELOG.md                       # Histórico de versões
└── LICENSE                            # Licença MIT
```

---

## Início Rápido (Desenvolvimento)

```bash
# 1. Instalar dependências
npm install

# 2. Copiar variáveis de ambiente (preencha suas chaves localmente)
cp .env.example .env

# 3. Iniciar servidor full-stack (Frontend + API + WebSocket MCP)
npm run dev
```

Acesse `http://localhost:3000`.

---

## Documentação

- [Instalação](docs/INSTALLATION.md)
- [Configuração e Secrets](docs/CONFIGURATION.md)
- [Guia para Desenvolvedores](docs/DEVELOPERS.md)
- [Publicação no GitHub e Geração de APK](docs/GITHUB_PUBLISHING.md)
- [Histórico de Versões](CHANGELOG.md)

---

## Segurança

- Nenhuma chave de API (`GEMINI_API_KEY`, tokens, keystores ou senhas) deve ser enviada ao GitHub.
- Todas as chamadas à IA e à busca da Creator Store passam pelo backend (`server.ts`).
- O aplicativo Android respeita integralmente as permissões do sistema: ele **não** faz instalações silenciosas nem solicita `REQUEST_INSTALL_PACKAGES`.
- Revise e teste as regras em `firestore.rules` antes de distribuir seu próprio projeto em produção.

---

## Licença

Distribuído sob a licença [MIT](LICENSE).
