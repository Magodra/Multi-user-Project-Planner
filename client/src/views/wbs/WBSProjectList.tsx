/**
 * WBS Project List: Tree view of WBS projects and their elements.
 */
import { useState } from "react";
import type { UUID, WBSProject } from "@planning/shared";
import { WBSElementTree } from "./WBSElementTree";

export interface Props {
  projects: WBSProject[];
  selectedProjectId: UUID | null;
  onSelectProject: (id: UUID | null) => void;
  onDeleteProject: (id: UUID) => void;
}

export function WBSProjectList({
  projects,
  selectedProjectId,
  onSelectProject,
  onDeleteProject,
}: Props) {
  const [expandedProjects, setExpandedProjects] = useState<Set<UUID>>(new Set());

  const toggleExpanded = (projectId: UUID) => {
    const next = new Set(expandedProjects);
    if (next.has(projectId)) {
      next.delete(projectId);
    } else {
      next.add(projectId);
    }
    setExpandedProjects(next);
  };

  return (
    <div className="wbs-project-list">
      {projects.map((project) => {
        const isExpanded = expandedProjects.has(project.id);
        const isSelected = selectedProjectId === project.id;

        return (
          <div key={project.id} className="wbs-project-item">
            <div className={`wbs-project-header ${isSelected ? "selected" : ""}`}>
              <button
                type="button"
                className="toggle-btn"
                onClick={() => toggleExpanded(project.id)}
                aria-label={isExpanded ? "Collapse" : "Expand"}
              >
                {isExpanded ? "▼" : "▶"}
              </button>

              <button
                type="button"
                className="project-name"
                onClick={() => onSelectProject(isSelected ? null : project.id)}
              >
                <strong>{project.name}</strong>
                {project.description && <span className="description">{project.description}</span>}
              </button>

              <button
                type="button"
                className="btn-icon"
                onClick={() => onDeleteProject(project.id)}
                title="Delete project"
              >
                🗑
              </button>
            </div>

            {isExpanded && <WBSElementTree wbsProjectId={project.id} />}
          </div>
        );
      })}
    </div>
  );
}
