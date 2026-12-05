/**
 * Activity Networks List: List and manage activity networks in a project.
 */
import { useEffect, useState } from "react";
import type { UUID, ActivityNetwork } from "@planning/shared";
import { api } from "../../api/client";

export interface Props {
  projectId: UUID;
  onSelectNetwork?: (networkId: UUID) => void;
}

export function ActivityNetworksList({ projectId, onSelectNetwork }: Props) {
  const [networks, setNetworks] = useState<ActivityNetwork[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");

  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        const nets = await api.activityNetworks.list(projectId);
        setNetworks(nets);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load activity networks");
      } finally {
        setLoading(false);
      }
    };

    load();
  }, [projectId]);

  const handleCreate = async () => {
    if (!newName.trim()) return;

    try {
      setError(null);
      const network = await api.activityNetworks.create(projectId, {
        name: newName,
        description: "",
        wbsProjectId: null, // Project-wide by default
      });
      setNetworks([...networks, network]);
      setNewName("");
      setCreating(false);
      onSelectNetwork?.(network.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create network");
    }
  };

  const handleDelete = async (networkId: UUID) => {
    if (!confirm("Delete this activity network?")) return;

    try {
      setError(null);
      await api.activityNetworks.delete(networkId);
      setNetworks(networks.filter((n) => n.id !== networkId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete network");
    }
  };

  if (loading) {
    return <div className="p-4">Loading activity networks...</div>;
  }

  return (
    <div className="flex flex-col h-full">
      <div className="p-4 border-b border-gray-200">
        <h2 className="font-semibold mb-2">Activity Networks</h2>
        {error && <div className="text-red-600 text-sm mb-2">{error}</div>}

        {creating ? (
          <div className="flex gap-2">
            <input
              type="text"
              placeholder="Network name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="flex-1 px-2 py-1 border border-gray-300 rounded text-sm"
              onKeyDown={(e) => {
                if (e.key === "Enter") handleCreate();
                if (e.key === "Escape") {
                  setCreating(false);
                  setNewName("");
                }
              }}
              autoFocus
            />
            <button
              onClick={handleCreate}
              className="px-2 py-1 bg-blue-600 text-white rounded text-sm hover:bg-blue-700"
            >
              Create
            </button>
            <button
              onClick={() => {
                setCreating(false);
                setNewName("");
              }}
              className="px-2 py-1 bg-gray-300 text-gray-800 rounded text-sm hover:bg-gray-400"
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            onClick={() => setCreating(true)}
            className="w-full px-2 py-1 bg-blue-600 text-white rounded text-sm hover:bg-blue-700"
          >
            + New Network
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto">
        {networks.length === 0 ? (
          <div className="p-4 text-gray-600 text-sm">No activity networks created yet.</div>
        ) : (
          <ul className="divide-y divide-gray-200">
            {networks.map((network) => (
              <li key={network.id} className="p-3 hover:bg-gray-100 cursor-pointer group">
                <div
                  onClick={() => onSelectNetwork?.(network.id)}
                  className="flex-1"
                >
                  <div className="font-semibold text-sm">{network.name}</div>
                  {network.description && (
                    <div className="text-xs text-gray-600">{network.description}</div>
                  )}
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    handleDelete(network.id);
                  }}
                  className="mt-1 px-2 py-1 text-xs bg-red-600 text-white rounded opacity-0 group-hover:opacity-100 transition-opacity"
                >
                  Delete
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
