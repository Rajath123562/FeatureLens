import React, { useMemo, useState, useCallback, useEffect } from "react";
import {
  ReactFlow,
  ReactFlowProvider,
  MiniMap,
  Controls,
  Background,
  BackgroundVariant,
  Handle,
  Position,
  Node,
  Edge,
  useReactFlow,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Activity, Code2, Database, Globe, Layers } from "lucide-react";
import { InspectorDetails } from "../types";
import { StatusBadge } from "./Primitives";

export interface GraphEntityItem {
  id: string;
  kind: string;
  stableKey: string;
  metadata?: {
    provenance?: string;
    sourceFile?: string;
    line?: number;
  };
}

export interface GraphRelationItem {
  id?: string;
  fromId: string;
  toId: string;
  provenance?: string;
  kind?: string;
}

type NodeDataPayload = {
  entity: GraphEntityItem;
  provenance: "OBSERVED" | "STATIC" | "UNKNOWN";
  selected: boolean;
  onSelect: (
    entity: GraphEntityItem,
    provenance: "OBSERVED" | "STATIC" | "UNKNOWN",
  ) => void;
};

function iconForKind(kind: string) {
  const upper = String(kind || "").toUpperCase();
  if (
    upper.includes("ROUTE") ||
    upper.includes("API") ||
    upper.includes("HTTP")
  ) {
    return <Globe size={14} />;
  }
  if (
    upper.includes("DB") ||
    upper.includes("TABLE") ||
    upper.includes("SQL")
  ) {
    return <Database size={14} />;
  }
  if (upper.includes("SOURCE") || upper.includes("FILE")) {
    return <Code2 size={14} />;
  }
  if (upper.includes("UI") || upper.includes("COMPONENT")) {
    return <Layers size={14} />;
  }
  return <Activity size={14} />;
}

function GraphiteNodeCard({ data }: { data: NodeDataPayload }) {
  const { entity, provenance, selected, onSelect } = data;
  const provCls =
    provenance === "OBSERVED"
      ? "fl-node-card--observed"
      : provenance === "UNKNOWN"
        ? "fl-node-card--unknown"
        : "";
  const selCls = selected ? "is-selected" : "";

  return (
    <button
      type="button"
      onClick={() => onSelect(entity, provenance)}
      className={`fl-node-card ${provCls} ${selCls}`}
      aria-label={`${entity.kind} ${entity.stableKey} (${provenance})`}
    >
      <Handle type="target" position={Position.Left} />
      <div className="fl-row-between-center">
        <span className="fl-row-sm fl-label-xs">
          {iconForKind(entity.kind)}
          <span>{entity.kind}</span>
        </span>
        <StatusBadge label={provenance} />
      </div>
      <div className="fl-mono-sm fl-label-sm">
        {String(entity.stableKey).slice(0, 32)}
      </div>
      <Handle type="source" position={Position.Right} />
    </button>
  );
}

const NODE_TYPES = {
  graphiteNode: GraphiteNodeCard,
};

function InnerArchFlow({
  entities,
  relations,
  selectedId,
  onSelectNode,
}: {
  entities: GraphEntityItem[];
  relations: GraphRelationItem[];
  selectedId: string | null;
  onSelectNode: (
    entity: GraphEntityItem,
    provenance: "OBSERVED" | "STATIC" | "UNKNOWN",
  ) => void;
}) {
  const { fitView } = useReactFlow();
  const [searchQuery, setSearchQuery] = useState("");

  const visibleEntities = useMemo(() => entities.slice(0, 36), [entities]);
  const visibleIds = useMemo(
    () => new Set(visibleEntities.map((e) => e.id)),
    [visibleEntities],
  );

  const nodes: Node<NodeDataPayload>[] = useMemo(
    () =>
      visibleEntities.map((ent, idx) => {
        const prov: "OBSERVED" | "STATIC" | "UNKNOWN" =
          ent.metadata?.provenance === "OBSERVED"
            ? "OBSERVED"
            : ent.metadata?.provenance === "UNKNOWN"
              ? "UNKNOWN"
              : "STATIC";
        const col = idx % 3;
        const row = Math.floor(idx / 3);
        return {
          id: ent.id,
          type: "graphiteNode",
          position: { x: 40 + col * 270, y: 36 + row * 100 },
          data: {
            entity: ent,
            provenance: prov,
            selected: selectedId === ent.id,
            onSelect: onSelectNode,
          },
        };
      }),
    [visibleEntities, selectedId, onSelectNode],
  );

  const edges: Edge[] = useMemo(
    () =>
      relations
        .filter((r) => visibleIds.has(r.fromId) && visibleIds.has(r.toId))
        .slice(0, 64)
        .map((r, idx) => {
          const isObserved = r.provenance === "OBSERVED";
          return {
            id: r.id || `edge-${idx}`,
            source: r.fromId,
            target: r.toId,
            animated: false,
            style: isObserved
              ? { stroke: "var(--accent-ink)", strokeWidth: 2 }
              : { stroke: "var(--text-muted)", strokeDasharray: "4 3" },
          };
        }),
    [relations, visibleIds],
  );

  const focusSearchMatch = useCallback(
    (q: string) => {
      setSearchQuery(q);
      const needle = q.trim().toLowerCase();
      if (!needle) return;
      const match = visibleEntities.find(
        (e) =>
          e.stableKey.toLowerCase().includes(needle) ||
          e.kind.toLowerCase().includes(needle),
      );
      if (match) {
        const prov: "OBSERVED" | "STATIC" | "UNKNOWN" =
          match.metadata?.provenance === "OBSERVED"
            ? "OBSERVED"
            : match.metadata?.provenance === "UNKNOWN"
              ? "UNKNOWN"
              : "STATIC";
        onSelectNode(match, prov);
        fitView({ nodes: [{ id: match.id }], duration: 160, maxZoom: 1.3 });
      }
    },
    [visibleEntities, onSelectNode, fitView],
  );

  // Keyboard traversal across visible nodes
  const handleContainerKeyDown = (e: React.KeyboardEvent) => {
    if (visibleEntities.length === 0) return;
    if (
      (e.key === "ArrowDown" || e.key === "ArrowRight") &&
      (e.target as HTMLElement)?.tagName !== "INPUT"
    ) {
      e.preventDefault();
      const idx = visibleEntities.findIndex((x) => x.id === selectedId);
      const next = visibleEntities[(idx + 1) % visibleEntities.length]!;
      const prov: "OBSERVED" | "STATIC" | "UNKNOWN" =
        next.metadata?.provenance === "OBSERVED"
          ? "OBSERVED"
          : next.metadata?.provenance === "UNKNOWN"
            ? "UNKNOWN"
            : "STATIC";
      onSelectNode(next, prov);
      fitView({ nodes: [{ id: next.id }], duration: 140, maxZoom: 1.3 });
    } else if (
      (e.key === "ArrowUp" || e.key === "ArrowLeft") &&
      (e.target as HTMLElement)?.tagName !== "INPUT"
    ) {
      e.preventDefault();
      const idx = visibleEntities.findIndex((x) => x.id === selectedId);
      const prevIdx = idx <= 0 ? visibleEntities.length - 1 : idx - 1;
      const prev = visibleEntities[prevIdx]!;
      const prov: "OBSERVED" | "STATIC" | "UNKNOWN" =
        prev.metadata?.provenance === "OBSERVED"
          ? "OBSERVED"
          : prev.metadata?.provenance === "UNKNOWN"
            ? "UNKNOWN"
            : "STATIC";
      onSelectNode(prev, prov);
      fitView({ nodes: [{ id: prev.id }], duration: 140, maxZoom: 1.3 });
    }
  };

  useEffect(() => {
    if (visibleEntities.length > 0) {
      fitView({ duration: 120, padding: 0.15 }).catch(() => {});
    }
  }, [visibleEntities.length, fitView]);

  return (
    <div className="fl-stack-md" onKeyDown={handleContainerKeyDown}>
      <div className="fl-row-between-center">
        <input
          type="search"
          className="fl-input fl-input-grow"
          aria-label="Search and focus graph node"
          placeholder="Search-to-focus node (file, route, component)..."
          value={searchQuery}
          onChange={(e) => focusSearchMatch(e.target.value)}
        />
        <button
          type="button"
          className="fl-btn"
          onClick={() => fitView({ duration: 160, padding: 0.15 })}
        >
          Fit View
        </button>
      </div>

      <div
        className="fl-xyflow-wrap"
        role="region"
        aria-label="Interactive Architecture Graph"
      >
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={NODE_TYPES}
          fitView
          proOptions={{ hideAttribution: true }}
          minZoom={0.25}
          maxZoom={2}
        >
          <Background variant={BackgroundVariant.Dots} gap={16} size={1} />
          <MiniMap pannable zoomable />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>
    </div>
  );
}

export function ArchGraphFlow({
  entities,
  relations,
  onInspect,
}: {
  entities: GraphEntityItem[];
  relations: GraphRelationItem[];
  onInspect: (details: InspectorDetails) => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const handleSelectNode = useCallback(
    (ent: GraphEntityItem, prov: "OBSERVED" | "STATIC" | "UNKNOWN") => {
      setSelectedId(ent.id);
      onInspect({
        title: ent.stableKey,
        kind: ent.kind,
        sourceFile: ent.metadata?.sourceFile || ent.stableKey,
        sourceLine: ent.metadata?.line,
        provenance: prov,
      });
    },
    [onInspect],
  );

  return (
    <ReactFlowProvider>
      <InnerArchFlow
        entities={entities}
        relations={relations}
        selectedId={selectedId}
        onSelectNode={handleSelectNode}
      />
    </ReactFlowProvider>
  );
}
