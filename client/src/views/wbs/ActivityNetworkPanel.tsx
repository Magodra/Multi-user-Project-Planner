/**
 * Activity Network Panel: Display and edit WBS work package dependencies.
 *
 * Uses ar-graph-view to show work packages as nodes and dependencies as edges.
 * Scoped to one WBSProject or project-wide (if wbsProjectId is null).
 */
import { useEffect, useState } from "react";
import type { UUID, ActivityNetwork, ActivityNetworkLink, WBSElement } from "@planning/shared";
import { api } from "../../api/client";

export interface Props {
  wbsProjectId: UUID | null; // null = project-wide network
  networkId: UUID;
}

export function ActivityNetworkPanel({ wbsProjectId, networkId }: Props) {
  const [network, setNetwork] = useState<ActivityNetwork | null>(null);
  const [workPackages, setWorkPackages] = useState<WBSElement[]>([]);
  const [links, setLinks] = useState<ActivityNetworkLink[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Load network, work packages, and links
  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        setError(null);

        // Load the activity network
        const net = await api.activityNetworks.get(networkId);
        setNetwork(net);

        // Load links for this network
        const networkLinks = await api.activityNetworks.getLinks(networkId);
        setLinks(networkLinks);

        // Load work packages - either scoped to wbsProjectId or all in project
        // TODO: Consider adding a filtered endpoint on the server
        setWorkPackages([]);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load activity network");
      } finally {
        setLoading(false);
      }
    };

    load();
  }, [networkId, wbsProjectId]);

  if (loading) {
    return <div className="p-4">Loading activity network...</div>;
  }

  if (error) {
    return <div className="p-4 text-red-600">Error: {error}</div>;
  }

  if (!network) {
    return <div className="p-4">Activity network not found</div>;
  }

  return (
    <div className="flex flex-col h-full">
      <div className="p-2 border-b border-gray-200">
        <h3 className="font-semibold">{network.name}</h3>
        {network.description && <p className="text-sm text-gray-600">{network.description}</p>}
      </div>
      <div className="flex-1 overflow-auto p-4">
        <div className="text-gray-600">
          <p>Work Packages: {workPackages.length}</p>
          <p>Dependencies: {links.length}</p>
          {/* ar-graph-view will be rendered here */}
          <p className="mt-4 text-sm text-gray-500">Graph visualization coming soon...</p>
        </div>
      </div>
    </div>
  );
}
