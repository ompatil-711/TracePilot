import { parseArgs } from "node:util";
import { createInviteCode } from "../admin/bootstrap.js";
import { withDatabase } from "./run.js";

const { values } = parseArgs({
  options: { days: { type: "string" }, ai: { type: "boolean", default: false } },
});

await withDatabase(async (db) => {
  const { code, expiresAt } = await createInviteCode(db, {
    days: values.days ?? 7,
    aiAllowed: values.ai,
  });
  console.log(`Invite code (shown once, works once): ${code}`);
  console.log(`Expires: ${expiresAt.toISOString()}`);
});
