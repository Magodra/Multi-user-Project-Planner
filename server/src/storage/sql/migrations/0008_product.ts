/**
 * Products (entity `product`), their uses by WBS elements and tasks
 * (`productLink`) and saved product views (`productView`).
 *
 * Never modify this file once it has been run — add a new migration instead.
 */
import { sql } from "kysely";
import type { Migration } from "kysely/migration";
import type { SqlDialectName } from "../db.js";

const TABLES: Record<string, string[]> = {
  product: ["project_id"],
  product_link: ["project_id", "product_id", "wbs_element_id", "task_id"],
  product_view: ["project_id"],
};

export function migration(dialect: SqlDialectName): Migration {
  const jsonType =
    dialect === "mssql" ? sql`nvarchar(max)` : dialect === "mariadb" ? sql`longtext` : sql`text`;
  return {
    async up(db) {
      for (const [table, columns] of Object.entries(TABLES)) {
        let builder = db.schema
          .createTable(table)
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
          await db.schema.createIndex(`ix_${table}_${column}`).on(table).column(column).execute();
      }
    },
    async down(db) {
      for (const table of Object.keys(TABLES).reverse()) await db.schema.dropTable(table).execute();
    },
  };
}
