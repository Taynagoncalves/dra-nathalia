import { lazy, Suspense, type ReactNode } from 'react';
import { createBrowserRouter, type RouteObject } from 'react-router-dom';
import { AppLayout } from '@/components/layout/AppLayout';
import { ProtectedRoute, PublicOnlyRoute } from '@/components/layout/RouteGuards';
import { FullPageSpinner, Spinner } from '@/components/ui/Feedback';
import ForgotPassword from '@/pages/auth/ForgotPassword';
import Login from '@/pages/auth/Login';
import Register from '@/pages/auth/Register';
import NotFound from '@/pages/NotFound';
import SetupRequired from '@/pages/SetupRequired';
import { isFirebaseConfigured } from '@/services/firebase/app';

// Páginas carregadas sob demanda (deixa o carregamento inicial mais leve).
const DashboardPage = lazy(() => import('@/pages/dashboard/DashboardPage'));
const PerformancePage = lazy(() => import('@/pages/performance/PerformancePage'));
const Profile = lazy(() => import('@/pages/Profile'));
const ComingSoon = lazy(() => import('@/pages/ComingSoon'));
const Projects = lazy(() => import('@/pages/projects/Projects'));
const ProjectDetail = lazy(() => import('@/pages/projects/ProjectDetail'));
const SubjectPage = lazy(() => import('@/pages/subjects/SubjectPage'));
const NoteEditorPage = lazy(() => import('@/pages/subjects/NoteEditorPage'));
const QuestionsPage = lazy(() => import('@/pages/questions/QuestionsPage'));
const SolvePage = lazy(() => import('@/pages/questions/SolvePage'));
const ImportReviewPage = lazy(() => import('@/pages/questions/ImportReviewPage'));
const ErrorNotebookPage = lazy(() => import('@/pages/errors/ErrorNotebookPage'));
const CalendarPage = lazy(() => import('@/pages/calendar/CalendarPage'));
const QuizzesPage = lazy(() => import('@/pages/quizzes/QuizzesPage'));
const QuizPage = lazy(() => import('@/pages/quizzes/QuizPage'));
const NotebookHome = lazy(() => import('@/pages/notebook/NotebookHome'));
const TeacherHome = lazy(() => import('@/pages/teacher/TeacherHome'));
const DeckEditor = lazy(() => import('@/pages/teacher/DeckEditor'));
const PresentPage = lazy(() => import('@/pages/teacher/PresentPage'));
const SimulatorHome = lazy(() => import('@/pages/simulator/SimulatorHome'));
const CasePage = lazy(() => import('@/pages/simulator/CasePage'));
const SimulationPage = lazy(() => import('@/pages/simulator/SimulationPage'));
const OabHome = lazy(() => import('@/pages/oab/OabHome'));
const OabExamsPage = lazy(() => import('@/pages/oab/OabExamsPage'));
const OabTrainingPage = lazy(() => import('@/pages/oab/OabTrainingPage'));
const AchievementsPage = lazy(() => import('@/pages/achievements/AchievementsPage'));
const PracticeHome = lazy(() => import('@/pages/practice/PracticeHome'));
const PracticeDayPage = lazy(() => import('@/pages/practice/PracticeDayPage'));
const ReportsPage = lazy(() => import('@/pages/reports/ReportsPage'));
const LiveGuest = lazy(() => import('@/pages/live/LiveGuest'));
const ThemePreview = lazy(() => import('@/pages/ThemePreview'));

const page = (node: ReactNode) => (
  <Suspense
    fallback={
      <div className="grid min-h-[50vh] place-items-center">
        <Spinner className="size-7" />
      </div>
    }
  >
    {node}
  </Suspense>
);

/** Página temporária de conferência do tema (funciona mesmo sem Firebase). */
const themePreviewRoute: RouteObject = {
  path: '/tema-preview',
  element: <Suspense fallback={<FullPageSpinner />}>{<ThemePreview />}</Suspense>,
};

const appRoutes: RouteObject[] = [
  {
    element: <PublicOnlyRoute />,
    children: [
      { path: '/login', element: <Login /> },
      { path: '/cadastro', element: <Register /> },
      { path: '/recuperar-senha', element: <ForgotPassword /> },
    ],
  },
  {
    element: <ProtectedRoute />,
    children: [
      {
        element: <AppLayout />,
        children: [
          { index: true, element: page(<DashboardPage />) },
          { path: '/projetos', element: page(<Projects />) },
          { path: '/projetos/:projectId', element: page(<ProjectDetail />) },
          { path: '/materias/:subjectId', element: page(<SubjectPage />) },
          { path: '/materias/:subjectId/anotacoes/:noteId', element: page(<NoteEditorPage />) },
          { path: '/questoes', element: page(<QuestionsPage />) },
          { path: '/questoes/resolver', element: page(<SolvePage />) },
          { path: '/questoes/importar/:importId', element: page(<ImportReviewPage />) },
          { path: '/erros', element: page(<ErrorNotebookPage />) },
          { path: '/calendario', element: page(<CalendarPage />) },
          { path: '/quizzes', element: page(<QuizzesPage />) },
          { path: '/quizzes/:quizId', element: page(<QuizPage />) },
          { path: '/caderno', element: page(<NotebookHome />) },
          { path: '/professora', element: page(<TeacherHome />) },
          { path: '/professora/:deckId', element: page(<DeckEditor />) },
          { path: '/professora/:deckId/apresentar', element: page(<PresentPage />) },
          { path: '/simulador', element: page(<SimulatorHome />) },
          { path: '/simulador/casos/:caseId', element: page(<CasePage />) },
          { path: '/simulador/pecas/:simId', element: page(<SimulationPage />) },
          { path: '/simulador/oab', element: page(<OabHome />) },
          { path: '/simulador/oab/provas', element: page(<OabExamsPage />) },
          { path: '/simulador/oab/treinos/:trainingId', element: page(<OabTrainingPage />) },
          { path: '/pratica', element: page(<PracticeHome />) },
          { path: '/pratica/:dayId', element: page(<PracticeDayPage />) },
          { path: '/conquistas', element: page(<AchievementsPage />) },
          { path: '/relatorios', element: page(<ReportsPage />) },
          { path: '/desempenho', element: page(<PerformancePage />) },
          { path: '/perfil', element: page(<Profile />) },
          { path: '/em-breve/:slug', element: page(<ComingSoon />) },
        ],
      },
    ],
  },
  themePreviewRoute,
  // "Tayna de verdade": quem pergunta entra sem conta
  { path: '/ao-vivo', element: <Suspense fallback={<FullPageSpinner />}><LiveGuest /></Suspense> },
  { path: '/ao-vivo/:code', element: <Suspense fallback={<FullPageSpinner />}><LiveGuest /></Suspense> },
  { path: '*', element: <NotFound /> },
];

/** Sem as credenciais do Firebase, mostra a tela de configuração (e a prévia do tema). */
const setupRoutes: RouteObject[] = [themePreviewRoute, { path: '*', element: <SetupRequired /> }];

export const router = createBrowserRouter(isFirebaseConfigured ? appRoutes : setupRoutes);
