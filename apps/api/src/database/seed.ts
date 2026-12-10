import { employees, workspaces } from "./schema.js";

import type { Database } from "./client.js";

export const FICTIONAL_WORKSPACE_ID = "workspace_logiflow";
export const FICTIONAL_EMPLOYEE_ID = "employee_ava_patel";

export const seedFictionalWorkspace = async (db: Database): Promise<void> => {
  await db.insert(workspaces)
    .values({
      id: FICTIONAL_WORKSPACE_ID,
      slug: "logiflow-demo",
      name: "LogiFlow Demo Company",
    })
    .onConflictDoNothing()
    .run();

  await db.insert(employees)
    .values({
      id: FICTIONAL_EMPLOYEE_ID,
      workspaceId: FICTIONAL_WORKSPACE_ID,
      displayName: "Ava Patel",
      email: "ava.patel@example.test",
      expertiseJson: JSON.stringify(["product", "operations"]),
      presence: "available",
    })
    .onConflictDoNothing()
    .run();
};
