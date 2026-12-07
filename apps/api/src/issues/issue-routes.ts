import { Router } from "express";
import type { DataSource } from "typeorm";
import { validate } from "../http/validate.js";
import { projectAccessOf, requireProjectRole } from "../projects/access.js";
import { getIssueDetail, issueListQuery, issueParams, listIssues } from "./issue-queries.js";

export function issuesRouter(db: DataSource): Router {
  const router = Router({ mergeParams: true });
  router.use(requireProjectRole(db, "viewer"));

  router.get("/", async (req, res) => {
    const { project } = projectAccessOf(req);
    const query = validate(issueListQuery, req.query);
    res.json({ issues: await listIssues(db, project.id, query) });
  });

  router.get("/:issueId", async (req, res) => {
    const { project } = projectAccessOf(req);
    const { issueId } = validate(issueParams, req.params);
    res.json(await getIssueDetail(db, project.id, issueId));
  });

  return router;
}
