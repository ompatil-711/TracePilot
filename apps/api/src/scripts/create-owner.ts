import { parseArgs } from "node:util";
import { createOwner } from "../admin/bootstrap.js";
import { askHidden } from "./prompt.js";
import { withDatabase } from "./run.js";

const { values } = parseArgs({ options: { email: { type: "string" } } });

await withDatabase(async (db) => {
  if (!values.email) throw new Error("Usage: npm run owner:create -- --email you@example.com");
  const password = await askHidden("Password (at least 12 characters, not shown): ");
  const again = await askHidden("Type it again: ");
  if (password !== again) throw new Error("The passwords do not match");
  const owner = await createOwner(db, { email: values.email, password });
  console.log(`Owner account created for ${owner.email}`);
});
