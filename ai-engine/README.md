# Arquitetura da Inteligência Própria — Roblox Game Creator AI

Esta pasta reúne a base estrutural real para evoluir o **Roblox Game Creator AI** de uma plataforma híbrida (bootstrapping) para uma inteligência artificial com pesos próprios e treinamento especializado em **Roblox e Luau**.

> **Transparência técnica:** O servidor Node.js/Express atual **não treina redes neurais** nem armazena bilhões de parâmetros em disco. O treinamento real de pesos (pre-training, fine-tuning ou LoRA) exige GPUs dedicadas externas (ex.: A100/H100 ou cluster próprio).

## O que já está ativo hoje
1. **Adaptador unificado (`server/aiCore.ts`)**: conecta automaticamente a um servidor próprio compatível com `/v1/chat/completions` (vLLM, TGI, Ollama ou servidor PyTorch próprio) assim que você configurar no backend:
   - `OWN_AI_ENDPOINT` (URL HTTPS pública do seu servidor de inferência)
   - `OWN_AI_MODEL` (identificador do seu modelo ou checkpoint LoRA)
   - `OWN_AI_API_KEY` (opcional, armazenado apenas em variável de ambiente no servidor)
2. **Memória de Longo Prazo**: decisões de arquitetura, convenções Luau e correções salvas no Firestore por usuário e injetadas no chat unificado e no agente autônomo.
3. **Suíte Reproduzível de Benchmarks (`server/benchmarkEngine.ts`)**: 10 testes objetivos com rubricas determinísticas (raciocínio matemático, Luau, arquitetura, segurança, debug, autonomia e UI).
4. **Exportação de Dataset (`JSONL`)**: disponível na tela **Núcleo IA & Evolução**, gerando amostras autorizadas prontas para fine-tuning/LoRA no formato `dataset_schema.json`.
5. **Portão de Avaliação (`eval_gate.json`)**: regras mínimas antes de promover qualquer nova versão para produção.

## Próximos passos (infraestrutura externa)
1. Provisionar servidor GPU com um modelo-base de código aberto licenciado para uso comercial/gratuito.
2. Curar e revisar amostras autorizadas em `dataset.jsonl` (nunca incluir tokens, senhas ou dados privados de terceiros).
3. Executar treinamento LoRA externo usando `lora_config.example.json` (ex.: PyTorch + PEFT + Transformers / Unsloth).
4. Servir o modelo resultante atrás de HTTPS com vLLM/Ollama e apontar `OWN_AI_ENDPOINT` + `OWN_AI_MODEL` no servidor.
5. Executar a mesma suíte de benchmarks e comparar resultados reais com versões anteriores (e com modelos de referência como `GPT-6.3 Astra` somente quando medidos no mesmo conjunto de testes).
