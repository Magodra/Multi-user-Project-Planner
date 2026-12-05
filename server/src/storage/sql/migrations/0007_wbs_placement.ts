/**
 * Work packages shared by every WBS of a project: an element's place in each
 * WBS (parent, order, code) moves to `wbs_placement`, and `wbs_element` gets a
 * `project_id` column to find a project's work packages. Stored elements are
 * converted at startup (`WBSService.convertToPlacements`).
 *
 * Never modify this file once it has been run — add a new migration instead.
 */
import { sql } from "kysely";
import type { Migration } from "kysely/migration";
import type { SqlDialectName } from "../db.js";

export function migration(dialect: SqlDialectName): Migration {
  const jsonType =
    dialect === "mssql" ? sql`nvarchar(max)` : dialect === "mariadb" ? sql`longtext` : sql`text`;
  const columns = ["project_id", "wbs_project_id", "element_id", "parent_id"];
  return {
    async up(db) {
      let builder = db.schema
        .createTable("wbs_placement")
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
          .createIndex(`ix_wbs_placement_${column}`)
          .on("wbs_placement")
          .column(column)
          .execute();

      await db.schema.alterTable("wbs_element").addColumn("project_id", "varchar(255)").execute();
      await db.schema
        .createIndex("ix_wbs_element_project_id")
        .on("wbs_element")
        .column("project_id")
        .execute();
    },
    async down(db) {
      await db.schema.dropIndex("ix_wbs_element_project_id").on("wbs_element").execute();
      await db.schema.alterTable("wbs_element").dropColumn("project_id").execute();
      await db.schema.dropTable("wbs_placement").execute();
    },
  };
}
