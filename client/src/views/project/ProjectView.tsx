/**
 * Project panel: the structure tree of plans, WBS, timelines and subprojects.
 * New plans are created from the top bar's Plans menu; members have their own panel.
 */
import { ProjectStructure } from "./ProjectStructure";

export function ProjectView() {
  return (
    <div className="pp-panel pp-scroll">
      <section>
        <h3>Plans and subprojects</h3>
        <ProjectStructure />
      </section>
    </div>
  );
}
