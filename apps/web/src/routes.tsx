import type { RouteObject } from "react-router";
import { Layout } from "./components/Layout";
import { DemoLayout } from "./dashboard/DemoLayout";
import { DemoIssuePage } from "./pages/DemoIssuePage";
import { DemoIssuesPage } from "./pages/DemoIssuesPage";
import { DemoOverviewPage } from "./pages/DemoOverviewPage";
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
      { path: "*", element: <NotFoundPage /> },
    ],
  },
];
