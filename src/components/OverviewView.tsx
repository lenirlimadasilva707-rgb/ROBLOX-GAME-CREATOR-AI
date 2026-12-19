import React from 'react';
import {
  ArrowRight,
  BrainCircuit,
  Code2,
  Eye,
  FolderKanban,
  Image as ImageIcon,
  Layout,
  Plug,
  ShoppingBag,
  Sparkles,
  Wrench,
} from 'lucide-react';
import {
  GENRE_LABELS,
  SHOWCASE_IMAGES,
  STATUS_LABELS,
  type AppView,
  type GameProject,
} from '../types';

interface OverviewViewProps {
  activeProject: GameProject | null;
  projectsCount: number;
  isAuthenticated: boolean;
  onNavigate: (view: AppView) => void;
  onStartTemplate: (prompt: string, genre: GameProject['genre']) => void;
  onSignIn: () => void;
}

const TEMPLATES = [
  {
    id: 'mining',
    title: 'Simulador de Mineração Cristal',
    genre: 'simulator' as const,
    meta: 'Simulador · Economia · Rebirth',
    image: SHOWCASE_IMAGES.mining,
    description: 'Picaretas progressivas, veios de minério por raridade, loja, mochila, rebirth e mapa em camadas.',
    prompt:
      'Crie um simulador de mineração com picaretas, minérios raros, mochila com capacidade, loja de venda, sistema de dinheiro, rebirth, upgrades e mapa profissional em ilha flutuante.',
  },
  {
    id: 'obby',
    title: 'Sky Tower Obby Futurista',
    genre: 'obby' as const,
    meta: 'Obby · Checkpoints · Ranking',
    image: SHOWCASE_IMAGES.obby,
    description: 'Fases verticais progressivas, checkpoints salvos em DataStore, cronômetro e loja de efeitos.',
    prompt:
      'Crie um Obby vertical futurista branco e azul acima das nuvens com 50 fases, checkpoints salvos em DataStore, cronômetro de speedrun, leaderstats de vitórias e HUD mobile responsiva.',
  },
  {
    id: 'tycoon',
    title: 'Tech City Tycoon',
    genre: 'tycoon' as const,
    meta: 'Tycoon · Automação · Gamepasses',
    image: SHOWCASE_IMAGES.tycoon,
    description: 'Esteiras automáticas, geração de energia solar, expansão de andares, coleta de renda e DataStore.',
    prompt:
      'Crie um Tycoon de cidade tecnológica com terreno próprio por jogador, botões de compra de máquinas, esteiras com minérios/peças, coleta automática opcional via gamepass e salvamento seguro.',
  },
];

const QUICK_MODULES: Array<{
  view: AppView;
  title: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    view: 'builder',
    title: 'AI Game Builder',
    desc: 'Planeje mapa, sistemas, scripts LuaU e checklist completo.',
    icon: Sparkles,
  },
  {
    view: 'scripts',
    title: 'Script Generator',
    desc: 'Código LuaU completo com nome e caminho exato no Explorer.',
    icon: Code2,
  },
  {
    view: 'ui-builder',
    title: 'Professional UI Builder',
    desc: 'Lojas, inventários, rebirth e HUDs com Instance.new real.',
    icon: Layout,
  },
  {
    view: 'rustudio',
    title: 'Conectar ao Rustudio',
    desc: 'Conexão direta ao Rustudio via configuração JSON MCP.',
    icon: Plug,
  },
  {
    view: 'visual-tests',
    title: 'Visual AI & Testes',
    desc: 'Visão computacional para capturas e análise de console.',
    icon: Eye,
  },
  {
    view: 'store',
    title: 'Creator Store Access',
    desc: 'Pesquise recursos e audite scripts antes de inserir.',
    icon: ShoppingBag,
  },
  {
    view: 'media',
    title: 'Thumbnails e Ícones',
    desc: 'Geração de arte 16:9 e 1:1 integrada ao Roblox Game Creator AI.',
    icon: ImageIcon,
  },
  {
    view: 'ai-core',
    title: 'Núcleo IA & Evolução',
    desc: 'Memória de longo prazo, benchmarks, versão própria e gratuidade permanente.',
    icon: BrainCircuit,
  },
  {
    view: 'tools',
    title: 'Outras Ferramentas',
    desc: 'Script Fixer, Gamepasses, Descrições, Updates e Teacher.',
    icon: Wrench,
  },
];

export function OverviewView({
  activeProject,
  projectsCount,
  isAuthenticated,
  onNavigate,
  onStartTemplate,
  onSignIn,
}: OverviewViewProps) {
  return (
    <div className="space-y-10 animate-rise">
      {/* Hero Split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="lg:col-span-6 p-7 sm:p-10 flex flex-col justify-between gap-6">
          <div className="space-y-4">
            <div className="text-xs font-medium text-[#0B57D0]">
              Roblox Game Creator AI
            </div>
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 leading-[1.12]">
              Sua ideia. Seu jogo. Nossa inteligência.
            </h1>
            <p className="text-[15px] text-slate-600 leading-relaxed max-w-xl">
              Projete jogos Roblox completos com arquitetura LuaU profissional, interfaces
              responsivas, visão computacional para inspeção do Studio, auditoria de assets
              da Creator Store e ponte real via protocolo MCP.
            </p>
          </div>

          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('builder')}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0B57D0] hover:bg-[#0842A0] text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Abrir AI Game Builder
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('rustudio')}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-white hover:bg-slate-50 text-slate-900 border border-slate-300 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Conectar ao Rustudio
              </button>
            </div>

            <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-600">
              <span className="tabular-nums">
                {isAuthenticated ? `${projectsCount} projeto(s) na nuvem` : 'Entre com Google para sincronizar projetos'}
              </span>
              {activeProject && (
                <>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span className="truncate max-w-[260px]">
                    Ativo: <strong className="text-slate-900 font-medium">{activeProject.name}</strong> ({GENRE_LABELS[activeProject.genre]} · {STATUS_LABELS[activeProject.status]})
                  </span>
                </>
              )}
              {!isAuthenticated && (
                <button
                  type="button"
                  onClick={onSignIn}
                  className="text-[#0B57D0] font-medium hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Entrar agora
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="lg:col-span-6 relative min-h-[260px] lg:min-h-full bg-slate-100">
          <img
            src={SHOWCASE_IMAGES.hero}
            alt="Cenário 3D de simulador de mineração em ilha flutuante branca e azul"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/60 via-transparent to-transparent pointer-events-none" />
          <div className="absolute bottom-4 left-5 right-5 flex items-end justify-between text-white">
            <div>
              <div className="text-xs text-blue-100">Fluxo integrado</div>
              <div className="text-sm font-semibold">Ideia · Planejamento · LuaU · UI · MCP · Testes</div>
            </div>
          </div>
        </div>
      </section>

      {/* Modules Grid */}
      <section className="space-y-4">
        <div className="flex items-end justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold text-slate-900">Módulos do Estúdio</h2>
            <p className="text-sm text-slate-600">
              Cada ferramenta opera diretamente com a IA e salva no projeto ativo.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('projects')}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#0B57D0] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FolderKanban className="w-4 h-4" />
            Meus projetos
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {QUICK_MODULES.map((mod) => {
            const Icon = mod.icon;
            return (
              <button
                key={mod.view}
                type="button"
                onClick={() => onNavigate(mod.view)}
                className="group text-left bg-white border border-slate-200 hover:border-[#0B57D0]/50 rounded-xl p-5 transition-colors cursor-pointer flex flex-col gap-3"
              >
                <div className="w-9 h-9 rounded-lg bg-[#EFF6FF] text-[#0B57D0] flex items-center justify-center group-hover:bg-[#0B57D0] group-hover:text-white transition-colors">
                  <Icon className="w-4 h-4" />
                </div>
                <div className="space-y-1">
                  <div className="text-sm font-semibold text-slate-900">{mod.title}</div>
                  <div className="text-xs text-slate-600 leading-relaxed">{mod.desc}</div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Starter Templates */}
      <section className="space-y-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Modelos iniciais para começar rápido</h2>
          <p className="text-sm text-slate-600">
            Selecione um ponto de partida para enviar direto ao AI Game Builder.
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {TEMPLATES.map((tpl) => (
            <div
              key={tpl.id}
              className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col"
            >
              <div className="aspect-[16/9] bg-slate-100 overflow-hidden">
                <img
                  src={tpl.image}
                  alt={tpl.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="text-xs text-slate-500">{tpl.meta}</div>
                  <h3 className="text-base font-semibold text-slate-900">{tpl.title}</h3>
                  <p className="text-xs text-slate-600 leading-relaxed">{tpl.description}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onStartTemplate(tpl.prompt, tpl.genre)}
                  className="inline-flex items-center justify-center gap-2 w-full px-4 py-2 text-xs font-medium text-[#0B57D0] bg-[#EFF6FF] hover:bg-[#DBEAFE] rounded-lg transition-colors cursor-pointer"
                >
                  Planejar este jogo
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
