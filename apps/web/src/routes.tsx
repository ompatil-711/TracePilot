import type { RouteObject } from "react-router";
import { AdminPage } from "./admin/AdminPage";
import { AppLayout } from "./app/AppLayout";
import { ProjectLayout } from "./app/ProjectLayout";
import { ProjectSettingsPage } from "./app/ProjectSettingsPage";
import { ProjectSetupPage } from "./app/ProjectSetupPage";
import { ProjectsPage } from "./app/ProjectsPage";
import { Layout } from "./components/Layout";
import { DemoLayout } from "./dashboard/DemoLayout";
import { LoginPage, SignupPage } from "./pages/AuthPages";
import { DemoIssuePage, IssueScreen } from "./pages/DemoIssuePage";
import { DemoIssuesPage, IssuesScreen } from "./pages/DemoIssuesPage";
import { DemoOverviewPage, OverviewScreen } from "./pages/DemoOverviewPage";
import { DemoPage } from "./pages/DemoPage";
import { HomePage } from "./pages/HomePage";
import { NotFoundPage } from "./pages/NotFoundPage";

export const routes: RouteObject[] = [
  {
    element: <Layout />,
    children: [
      { index: true, element: <HomePage /> },
      {
        path: "demo",
        element: <DemoLayout />,
        children: [
          { index: true, element: <DemoPage /> },
          { path: "overview", element: <DemoOverviewPage /> },
          { path: "issues", element: <DemoIssuesPage /> },
          { path: "issues/:issueId", element: <DemoIssuePage /> },
        ],
      },
      { path: "login", element: <LoginPage /> },
      { path: "signup", element: <SignupPage /> },
      {
        path: "app",
        element: <AppLayout />,
        children: [
          { index: true, element: <ProjectsPage /> },
          { path: "admin", element: <AdminPage /> },
          {
            path: "projects/:projectId",
            element: <ProjectLayout />,
            children: [
              { index: true, element: <OverviewScreen /> },
              { path: "issues", element: <IssuesScreen /> },
              { path: "issues/:issueId", element: <IssueScreen /> },
              { path: "setup", element: <ProjectSetupPage /> },
              { path: "settings", element: <ProjectSettingsPage /> },
            ],
          },
        ],
      },
      { path: "*", element: <NotFoundPage /> },
    ],
  },
];
