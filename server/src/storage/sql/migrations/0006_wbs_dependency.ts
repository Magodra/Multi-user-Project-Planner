/**
 * Dependencies between WBS elements (entity `wbsDependency`), shown by every
 * activity network of the WBS. They replace the per-network links of
 * `activity_network_link`, which are converted at startup.
 *
 * Never modify this file once it has been run — add a new migration instead.
 */
import { sql } from "kysely";
import type { Migration } from "kysely/migration";
import type { SqlDialectName } from "../db.js";

export function migration(dialect: SqlDialectName): Migration {
  const jsonType =
    dialect === "mssql" ? sql`nvarchar(max)` : dialect === "mariadb" ? sql`longtext` : sql`text`;
  const columns = ["project_id", "wbs_project_id", "from_element_id", "to_element_id"];
  return {
    async up(db) {
      let builder = db.schema
        .createTable("wbs_dependency")
        .addColumn("id", "varchar(64)", (c) => c.primaryKey())
        .addColumn("version", "integer", (c) => c.notNull())
        .addColumn("created_at", "varchar(32)", (c) => c.notNull())
        .addColumn("updated_at", "varchar(32)", (c) => c.notNull())
        .addColumn("data", jsonType, (c) => c.notNull());
      for (const column of columns) builder = builder.addColumn(column, "varchar(255)");
      if (dialect === "mariadb")
        builder = builder.modifyEnd(
          sql`engine=InnoDB default charset=utf8mb4 collate=utf8mb4_nopad_bin`,
        );
      await builder.execute();
      for (const column of columns)
        await db.schema
          .createIndex(`ix_wbs_dependency_${column}`)
          .on("wbs_dependency")
          .column(column)
          .execute();
    },
    async down(db) {
      await db.schema.dropTable("wbs_dependency").execute();
    },
  };
}
