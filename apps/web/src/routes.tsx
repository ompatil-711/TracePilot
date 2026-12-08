import type { RouteObject } from "react-router";
import { Layout } from "./components/Layout";
import { DemoIssuePage } from "./pages/DemoIssuePage";
import { DemoPage } from "./pages/DemoPage";
import { HomePage } from "./pages/HomePage";
import { NotFoundPage } from "./pages/NotFoundPage";

export const routes: RouteObject[] = [
  {
    element: <Layout />,
    children: [
      { index: true, element: <HomePage /> },
      { path: "demo", element: <DemoPage /> },
      { path: "demo/issues/:issueId", element: <DemoIssuePage /> },
      { path: "*", element: <NotFoundPage /> },
    ],
  },
];
