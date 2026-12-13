/**
 * Tasks can be found by their work package: fills `plan_item.wbs_work_package_id`
 * (added by 0005, but not written until now) from the stored tasks.
 *
 * Never modify this file once it has been run — add a new migration instead.
 */
import type { Migration } from "kysely/migration";
import type { SqlDialectName } from "../db.js";

export function migration(_dialect: SqlDialectName): Migration {
  return {
    async up(db) {
      const rows = await db
        .selectFrom("plan_item")
        .select(["id", "data"])
        .where("data", "like", '%"wbsWorkPackageId":"%')
        .execute();
      for (const row of rows) {
        const task = JSON.parse(String(row.data)) as { wbsWorkPackageId?: string | null };
        if (task.wbsWorkPackageId)
          await db
            .updateTable("plan_item")
            .set({ wbs_work_package_id: task.wbsWorkPackageId })
            .where("id", "=", row.id)
            .execute();
      }
    },
    async down(db) {
      await db.updateTable("plan_item").set({ wbs_work_package_id: null }).execute();
    },
  };
}
