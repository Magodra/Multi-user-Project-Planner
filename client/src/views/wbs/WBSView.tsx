/**
 * WBS Editor: Tree view of WBS Projects and Elements.
 *
 * Shows all WBS projects in the current project, with expandable element trees.
 * Supports create, edit, delete, and reorder/indent/outdent operations.
 */
import { useEffect, useState } from "react";
import type { UUID, WBSProject } from "@planning/shared";
import { useProject } from "../../workspace/ProjectContext";
import { useWorkspaceActions } from "../../workspace/panels";
import { api } from "../../api/client";
import { WBSProjectList } from "./WBSProjectList";
import { WBSProjectDialog } from "./WBSProjectDialog";
import "./wbs.css";

export interface Props {
  wbsProjectId?: UUID;
}

export function WBSView({ wbsProjectId }: Props) {
  const { project } = useProject();
  const { openPanel } = useWorkspaceActions();
  const [projects, setProjects] = useState<WBSProject[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedProjectId, setSelectedProjectId] = useState<UUID | null>(wbsProjectId ?? null);
  const [showNewProjectDialog, setShowNewProjectDialog] = useState(false);

  // Load WBS projects
  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        const data = await api.wbs.listProjects(project.id);
        setProjects(data);
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load WBS projects");
      } finally {
        setLoading(false);
      }
    };

    load();
  }, [project.id]);

  const handleCreateProject = async (name: string, description: string, projectNumber: string) => {
    try {
      const created = await api.wbs.createProject(project.id, {
        name,
        description,
        projectNumber: parseInt(projectNumber, 10),
      });
      setProjects([...projects, created]);
      setShowNewProjectDialog(false);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create WBS project");
    }
  };

  const handleDeleteProject = async (projectId: UUID) => {
    if (!confirm("Delete this WBS project? This cannot be undone.")) return;
    try {
      await api.wbs.deleteProject(projectId);
      setProjects(projects.filter((p) => p.id !== projectId));
      if (selectedProjectId === projectId) setSelectedProjectId(null);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete WBS project");
    }
  };

  return (
    <div className="wbs-view">
      <div className="wbs-toolbar">
        <button type="button" onClick={() => setShowNewProjectDialog(true)} className="btn-primary">
          + New WBS Project
        </button>
        <button
          type="button"
          onClick={() => {
            if (selectedProjectId) {
              openPanel("activityNetwork", { networkId: selectedProjectId }, "Activity Network");
            }
          }}
          disabled={!selectedProjectId}
          className="btn-secondary"
        >
          + Activity Network
        </button>
      </div>

      {error && <div className="error-message">{error}</div>}

      {loading ? (
        <div className="loading">Loading WBS projects...</div>
      ) : projects.length === 0 ? (
        <div className="empty-state">
          <p>No WBS projects yet. Create one to get started.</p>
        </div>
      ) : (
        <WBSProjectList
          projects={projects}
          selectedProjectId={selectedProjectId}
          onSelectProject={setSelectedProjectId}
          onDeleteProject={handleDeleteProject}
        />
      )}

      {showNewProjectDialog && (
        <WBSProjectDialog
          wbs={null}
          projectId={project.id}
          onClose={() => setShowNewProjectDialog(false)}
          onChanged={() => {
            setShowNewProjectDialog(false);
            // Reload projects
            const load = async () => {
              try {
                const data = await api.wbs.listProjects(project.id);
                setProjects(data);
                setError(null);
              } catch (err) {
                setError(err instanceof Error ? err.message : "Failed to load WBS projects");
              }
            };
            load();
          }}
        />
      )}
    </div>
  );
}
