/**
 * Migration registry. Migrations are imported statically (no file scanning),
 * so they work the same from tsx, tsc output and tests.
 * `npm run migrate:make <name>` appends new entries here.
 */
import type { Migration } from "kysely/migration";
import type { SqlDialectName } from "../db.js";
import { migration as m0001 } from "./0001_initial.js";
import { migration as m0002 } from "./0002_oauth_client.js";
import { migration as m0003 } from "./0003_timeline_entry_layout.js";
import { migration as m0004 } from "./0004_timeline_callout_offset.js";
import { migration as m0005 } from "./0005_wbs.js";
import { migration as m0006 } from "./0006_wbs_dependency.js";
import { migration as m0007 } from "./0007_wbs_placement.js";
import { migration as m0008 } from "./0008_product.js";
import { migration as m0009 } from "./0009_task_work_package.js";
import { migration as m0010 } from "./0010_organization.js";

export function getMigrations(dialect: SqlDialectName): Record<string, Migration> {
  return {
    "0001_initial": m0001(dialect),
    "0002_oauth_client": m0002(dialect),
    "0003_timeline_entry_layout": m0003(dialect),
    "0004_timeline_callout_offset": m0004(dialect),
    "0005_wbs": m0005(dialect),
    "0006_wbs_dependency": m0006(dialect),
    "0007_wbs_placement": m0007(dialect),
    "0008_product": m0008(dialect),
    "0009_task_work_package": m0009(dialect),
    "0010_organization": m0010(dialect),
  };
}
