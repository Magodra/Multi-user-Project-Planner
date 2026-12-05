/**
 * Work Breakdown Structure (WBS) tables: projects, elements, activity networks,
 * and their links. Also adds wbs_work_package_id column to plan_item for linking
 * tasks to WBS work packages.
 *
 * Never modify this file once it has been run — add a new migration instead.
 */
import { sql, type Kysely } from "kysely";
import type { Migration } from "kysely/migration";
import type { AnyDb, SqlDialectName } from "../db.js";

export function migration(dialect: SqlDialectName): Migration {
  const jsonType =
    dialect === "mssql" ? sql`nvarchar(max)` : dialect === "mariadb" ? sql`longtext` : sql`text`;
  const str = "varchar(255)" as const;
  const id = "varchar(64)" as const;
  const tableOptions =
    dialect === "mariadb"
      ? sql`engine=InnoDB default charset=utf8mb4 collate=utf8mb4_nopad_bin`
      : null;

  async function entityTable(db: Kysely<AnyDb>, table: string, columns: string[]): Promise<void> {
    let builder = db.schema
      .createTable(table)
      .addColumn("id", id, (c) => c.primaryKey())
      .addColumn("version", "integer", (c) => c.notNull())
      .addColumn("created_at", "varchar(32)", (c) => c.notNull())
      .addColumn("updated_at", "varchar(32)", (c) => c.notNull())
      .addColumn("data", jsonType, (c) => c.notNull());
    for (const column of columns) builder = builder.addColumn(column, str);
    if (tableOptions) builder = builder.modifyEnd(tableOptions);
    await builder.execute();
    for (const column of columns) {
      await db.schema.createIndex(`ix_${table}_${column}`).on(table).column(column).execute();
    }
  }

  return {
    async up(db) {
      // WBSProject: root level of a WBS in a project
      await entityTable(db, "wbs_project", ["project_id", "sort_order"]);

      // WBSElement: nodes in the WBS tree (can be container or work package/leaf)
      await entityTable(db, "wbs_element", [
        "wbs_project_id",
        "parent_id",
        "is_work_package",
        "sort_order",
      ]);

      // ActivityNetwork: named graph of work package dependencies
      await entityTable(db, "activity_network", ["project_id", "wbs_project_id"]);

      // ActivityNetworkLink: edges (dependencies) in an activity network
      await entityTable(db, "activity_network_link", [
        "activity_network_id",
        "from_work_package_id",
        "to_work_package_id",
      ]);

      // Add wbs_work_package_id column to plan_item (FK to wbs_element, only valid if isWorkPackage=true)
      await db.schema.alterTable("plan_item").addColumn("wbs_work_package_id", id).execute();
      await db.schema
        .createIndex("ix_plan_item_wbs_work_package_id")
        .on("plan_item")
        .column("wbs_work_package_id")
        .execute();
    },

    async down(db) {
      // Remove the wbs_work_package_id column
      await db.schema.alterTable("plan_item").dropColumn("wbs_work_package_id").execute();

      // Drop WBS tables
      await db.schema.dropTable("activity_network_link").execute();
      await db.schema.dropTable("activity_network").execute();
      await db.schema.dropTable("wbs_element").execute();
      await db.schema.dropTable("wbs_project").execute();
    },
  };
}
