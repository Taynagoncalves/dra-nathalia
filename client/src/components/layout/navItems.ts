import {
  BookOpenText,
  Briefcase,
  FileDown,
  Trophy,
  CalendarDays,
  ChartLine,
  FolderKanban,
  LayoutDashboard,
  ListChecks,
  NotebookPen,
  Presentation,
  Scale,
  Sparkles,
  UserRound,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** rótulo curto para o menu inferior do celular */
  short?: string;
}

const DASHBOARD: NavItem = { to: '/', label: 'Dashboard', short: 'Início', icon: LayoutDashboard };
const PROJECTS: NavItem = { to: '/projetos', label: 'Projetos', icon: FolderKanban };
const QUESTIONS: NavItem = { to: '/questoes', label: 'Questões', icon: ListChecks };
const QUIZZES: NavItem = { to: '/quizzes', label: 'Quizzes com IA', short: 'Quizzes', icon: Sparkles };
export const PROFILE: NavItem = { to: '/perfil', label: 'Perfil', icon: UserRound };

export interface NavGroup {
  /** título da seção (sem título = itens soltos no topo) */
  label: string | null;
  items: NavItem[];
}

/** Menu lateral, em seções. O Perfil fica separado, no rodapé. */
export const NAV_GROUPS: NavGroup[] = [
  { label: null, items: [DASHBOARD] },
  {
    label: 'Estudar',
    items: [
      PROJECTS,
      { to: '/caderno', label: 'Caderno IA', short: 'Caderno', icon: BookOpenText },
      { to: '/professora', label: 'Modo Professora', short: 'Professora', icon: Presentation },
      { to: '/calendario', label: 'Calendário', icon: CalendarDays },
    ],
  },
  {
    label: 'Praticar',
    items: [
      QUESTIONS,
      QUIZZES,
      { to: '/simulador', label: 'Simulador Jurídico', short: 'Simulador', icon: Scale },
      { to: '/pratica', label: 'Um dia na prática', short: 'Prática', icon: Briefcase },
      { to: '/erros', label: 'Caderno de Erros', short: 'Erros', icon: NotebookPen },
    ],
  },
  {
    label: 'Acompanhar',
    items: [
      { to: '/desempenho', label: 'Desempenho', icon: ChartLine },
      { to: '/conquistas', label: 'Conquistas', icon: Trophy },
      { to: '/relatorios', label: 'Relatórios', icon: FileDown },
    ],
  },
];

/** Todos os itens (na mesma ordem do menu). */
export const MAIN_NAV: NavItem[] = [...NAV_GROUPS.flatMap((g) => g.items), PROFILE];

/** Menu inferior do celular: 4 atalhos (o 5º botão abre o menu completo). */
export const MOBILE_BAR_NAV: NavItem[] = [DASHBOARD, PROJECTS, QUESTIONS, QUIZZES];


export interface SoonItem {
  slug: string;
  label: string;
  icon: LucideIcon;
  stage: string;
  description: string;
}

/** Funções das próximas etapas: aparecem com o selo "Em breve". */
export const SOON_NAV: SoonItem[] = [];
