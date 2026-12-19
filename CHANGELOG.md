# Histórico de Versões — ROBLOX GAME CREATOR AI

Todas as mudanças relevantes deste projeto são documentadas neste arquivo seguindo [Semantic Versioning](https://semver.org/).

## [1.0.0] — 2026-12-18

### Adicionado
- Identidade visual completa em branco e azul cobalto com layout responsivo para web e Android.
- **AI Game Builder** com geração de blueprints completos (mapa, pastas no Explorer, sistemas, scripts LuaU, UIs, consultas da Creator Store e checklist de testes) e chat inteligente persistente.
- **Script Generator (LuaU)** com categorias especializadas, nome exato do arquivo, caminho no Explorer, cópia, download `.lua` e envio via MCP.
- **Professional UI Builder** com prévia responsiva PC/celular, hierarquia de instâncias reais e código LuaU com `Instance.new` e `TweenService`.
- **Thumbnails & Ícones** (16:9 e 1:1) com integração ao modelo de imagem Gemini e galeria local via IndexedDB.
- **Studio Connector & MCP** com relay WebSocket seguro, geração de código de pareamento e Companion para desktop (`companion/roblox-studio-bridge.mjs`).
- **Visual AI Agent & Testes** com análise multimodal de capturas de tela do Roblox Studio e diagnóstico de logs de console.
- **Creator Store Access** com proxy de busca seguro e auditoria de scripts contra backdoors.
- **Outras Ferramentas**: Game Description, Game Idea, Script Fixer, Gamepass Creator, Update Announcement e Roblox Teacher.
- **Sistema de Projetos** com autenticação Google e persistência no Firebase Firestore (projetos, scripts, interfaces, assets e histórico).
- **Aplicativo Android (Gradle)** em `android/` com suporte a upload de imagens, downloads e abertura segura de links externos.
- **GitHub Actions** para CI (`ci.yml`) e compilação/publicação automática de APK em Releases (`android-release.yml`).
- **Verificador de Atualizações** dentro do app consultando Releases oficiais do GitHub sem instalação silenciosa.
