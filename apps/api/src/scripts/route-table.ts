import { readFile, writeFile } from "node:fs/promises";
import { format } from "prettier";
import { replaceRouteTable } from "../http/route-policy.js";

export const SECURITY_DOC = new URL("../../../../docs/security.md", import.meta.url);

const before = await readFile(SECURITY_DOC, "utf8");
const after = await format(replaceRouteTable(before), { parser: "markdown" });
await writeFile(SECURITY_DOC, after, "utf8");
console.log(
  before === after
    ? "docs/security.md is up to date"
    : "Updated the route table in docs/security.md",
);
