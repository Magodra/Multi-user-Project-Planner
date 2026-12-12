/**
 * Project panel: the structure tree of plans, WBS, timelines and subprojects,
 * with + Project for a new subproject.
 * New plans are created from the top bar's Plans menu; members have their own panel.
 */
import { ProjectStructure } from "./ProjectStructure";

export function ProjectView() {
  return (
    <div className="pp-panel pp-scroll">
      <ProjectStructure />
    </div>
  );
}
