"use client";

import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  addEdge,
  useNodesState,
  useEdgesState,
  type Connection,
  type OnConnectEnd,
  type Node,
  type Edge,
  type NodeTypes,
  ReactFlowProvider,
  useReactFlow,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";

import { useCallback, useRef, useState, type DragEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Save, Rocket, Loader2, History, Play, Download, Trash2, BarChart3, Plus, PauseCircle, Workflow } from "lucide-react";
import { cn } from "@/lib/utils";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { createClient } from "@/lib/supabase/client";
import type { Database, FlowStatus, Json } from "@/lib/types/database";

import { NodePalette, type PaletteItem } from "./node-palette";
import { TriggerNode } from "./nodes/trigger-node";
import { SendMessageNode } from "./nodes/send-message-node";
import { ConditionNode } from "./nodes/condition-node";
import { DelayNode } from "./nodes/delay-node";
import { ActionNode } from "./nodes/action-node";
import { AiResponseNode } from "./nodes/AiResponseNode";
import { NodeConfigSidebar } from "./panels/NodeConfigSidebar";
import { VersionHistoryPanel } from "./panels/VersionHistoryPanel";
import { TestPanel } from "./panels/TestPanel";
import { useT, useFormatter } from "@/lib/i18n/provider";
import { FlowAnalyticsProvider, useFlowAnalytics } from "./analytics-context";
import { toEditorEdges, toEditorNodes } from "@/lib/flow-engine/normalize-nodes";
import { arrangeLeftToRight, isTopDown } from "@/lib/flow-layout";
import { FlowEdge } from "./flow-edge";
import { NextBlockMenu } from "./next-block-menu";
import { HEADER_HANDLE } from "./nodes/handle-style";
import { optionsOf, questionOf, type MessageBlock } from "@/lib/flow-engine/message-block";

type Flow = Database["public"]["Tables"]["flows"]["Row"];

const nodeTypes: NodeTypes = {
  trigger: TriggerNode,
  sendMessage: SendMessageNode,
  condition: ConditionNode,
  delay: DelayNode,
  action: ActionNode,
  aiResponse: AiResponseNode,
};

interface PendingConnection {
  source: string;
  sourceHandle: string | null;
  /** Where the pointer let go, in the window. */
  x: number;
  y: number;
}

interface FlowCanvasProps {
  flow: Flow;
}

let nodeId = 0;
function getNodeId() {
  return `node_${Date.now()}_${nodeId++}`;
}

function getDefaultData(type: string, actionType?: string): Record<string, unknown> {
  switch (type) {
    case "trigger":
      return { triggerType: "keyword", keywords: [] };
    case "sendMessage":
      return { messages: [{ text: "" }] };
    case "condition":
      return { conditions: [], logic: "and" };
    case "delay":
      return { duration: 5, unit: "minutes" };
    case "aiResponse":
      return { systemPrompt: "", model: "openai/gpt-4o-mini", temperature: 0.7, maxTokens: 500, contextMessages: 10 };
    case "action":
      return { actionType: actionType || "addTag" };
    default:
      return {};
  }
}

/**
 * Summary bar displayed at the top of the canvas when analytics are active.
 * Shows flow-level stats: starts, completions, drop-off rate, messages sent/failed.
 */
function AnalyticsSummaryBar() {
  const { analytics, showAnalytics, loading } = useFlowAnalytics();
  const t = useT("builder");

  if (!showAnalytics) return null;

  if (loading) {
    return (
      <div className="flex items-center justify-center border-b border-border bg-blue-50 dark:bg-blue-950/30 px-4 py-2">
        <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />
        <span className="ml-2 text-xs text-blue-600">{t("analytics.loading")}</span>
      </div>
    );
  }

  if (!analytics) return null;

  const { summary } = analytics;

  return (
    <div className="flex items-center gap-4 overflow-x-auto whitespace-nowrap border-b border-border bg-blue-50 px-4 py-2 md:gap-6 dark:bg-blue-950/30">
      <div className="flex items-center gap-1.5">
        <span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{t("analytics.starts")}</span>
        <span className="text-sm font-semibold text-foreground">{summary.starts.toLocaleString()}</span>
      </div>
      <div className="flex items-center gap-1.5">
        <span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{t("analytics.completions")}</span>
        <span className="text-sm font-semibold text-foreground">{summary.completions.toLocaleString()}</span>
      </div>
      <div className="flex items-center gap-1.5">
        <span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{t("analytics.dropOff")}</span>
        <span className="text-sm font-semibold text-red-600">{summary.dropOffRate}%</span>
      </div>
      <div className="h-4 w-px bg-border" />
      <div className="flex items-center gap-1.5">
        <span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{t("analytics.sent")}</span>
        <span className="text-sm font-semibold text-emerald-600">{summary.messagesSent.toLocaleString()}</span>
      </div>
      <div className="flex items-center gap-1.5">
        <span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{t("analytics.failed")}</span>
        <span className="text-sm font-semibold text-red-600">{summary.messagesFailed.toLocaleString()}</span>
      </div>
    </div>
  );
}

const edgeTypes = { default: FlowEdge };

/** A horizontal flow is wide: allow zooming out far enough to see all of it. */
const MIN_ZOOM = 0.15;
const FIT_VIEW = { padding: 0.1, maxZoom: 1 };

function FlowCanvasInner({ flow }: FlowCanvasProps) {
  const router = useRouter();
  const reactFlowWrapper = useRef<HTMLDivElement>(null);
  const { screenToFlowPosition, fitView } = useReactFlow();
  const supabase = createClient();

  const [initial] = useState(() => {
    const nodes = Array.isArray(flow.nodes) ? toEditorNodes(flow.nodes as unknown as Node[]) : [];
    const edges = Array.isArray(flow.edges) ? toEditorEdges(nodes, flow.edges as unknown as Edge[]) : [];
    // Flows drawn before the editor was horizontal open already arranged. Only
    // the screen changes: positions are stored when the person saves.
    return { nodes: isTopDown(nodes, edges) ? arrangeLeftToRight(nodes, edges) : nodes, edges };
  });

  const [nodes, setNodes, onNodesChange] = useNodesState(initial.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initial.edges);
  const [flowName, setFlowName] = useState(flow.name);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [lastSaved, setLastSaved] = useState<Date | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const t = useT("builder");
  const tf = useT("flows");
  const tc = useT("common");
  const format = useFormatter();
  const [versionPanelOpen, setVersionPanelOpen] = useState(false);
  const [testPanelOpen, setTestPanelOpen] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmUnpublish, setConfirmUnpublish] = useState(false);
  const [unpublishing, setUnpublishing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  // Analytics toggle and data fetching from the context provider
  const { showAnalytics, setShowAnalytics, fetchAnalytics, loading: analyticsLoading } = useFlowAnalytics();

  /** Toggle analytics overlay on/off. Fetches data on first enable. */
  const handleToggleAnalytics = useCallback(() => {
    const next = !showAnalytics;
    setShowAnalytics(next);
    if (next) {
      fetchAnalytics(flow.id);
    }
  }, [showAnalytics, setShowAnalytics, fetchAnalytics, flow.id]);

  const selectedNode = selectedNodeId
    ? nodes.find((n) => n.id === selectedNodeId) || null
    : null;

  const onConnect = useCallback(
    (connection: Connection) => {
      setEdges((eds) =>
        addEdge(
          {
            ...connection,
            animated: true,
            style: { stroke: "var(--border)", strokeWidth: 2 },
          },
          // An output leads to one place: the engine follows a single connection.
          eds.filter((e) => e.source !== connection.source || (e.sourceHandle ?? null) !== (connection.sourceHandle ?? null))
        )
      );
    },
    [setEdges]
  );

  // Letting go of a connection on empty canvas offers the block that comes next.
  const [pending, setPending] = useState<PendingConnection | null>(null);
  const onConnectEnd = useCallback<OnConnectEnd>((event, connection) => {
    if (connection.isValid || connection.toNode || connection.fromHandle?.type !== "source" || !connection.fromNode) return;
    const { clientX, clientY } = "changedTouches" in event ? event.changedTouches[0] : event;
    setPending({ source: connection.fromNode.id, sourceHandle: connection.fromHandle.id ?? null, x: clientX, y: clientY });
  }, []);

  const addConnected = useCallback(
    (item: PaletteItem) => {
      if (!pending) return;
      const id = getNodeId();
      const at = screenToFlowPosition({ x: pending.x, y: pending.y });
      setNodes((nds) => [
        ...nds,
        // The entry sits at the header, so the block opens level with the pointer.
        { id, type: item.type, position: { x: at.x, y: at.y - HEADER_HANDLE.top }, data: getDefaultData(item.type, item.actionType || item.nodeType) },
      ]);
      onConnect({ source: pending.source, sourceHandle: pending.sourceHandle, target: id, targetHandle: null });
      setPending(null);
      setVersionPanelOpen(false);
      setTestPanelOpen(false);
      setSelectedNodeId(id);
    },
    [pending, screenToFlowPosition, setNodes, onConnect]
  );

  const onDragOver = useCallback((event: DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
  }, []);

  const onDrop = useCallback(
    (event: DragEvent) => {
      event.preventDefault();

      const raw = event.dataTransfer.getData("application/reactflow");
      if (!raw) return;

      const { type, nodeType, actionType } = JSON.parse(raw) as {
        type: string;
        nodeType: string;
        actionType?: string;
      };

      const position = screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });

      const newNode: Node = {
        id: getNodeId(),
        type,
        position,
        data: getDefaultData(type, actionType || nodeType),
      };

      setNodes((nds) => [...nds, newNode]);
    },
    [screenToFlowPosition, setNodes]
  );

  // Touch screens cannot drag from the palette, so nodes are added by tap,
  // placed near the center of the visible canvas.
  const addNodeFromPalette = useCallback(
    (item: PaletteItem) => {
      const rect = reactFlowWrapper.current?.getBoundingClientRect();
      const position = screenToFlowPosition({
        x: rect ? rect.left + rect.width / 2 - 112 : 120,
        y: rect ? rect.top + rect.height / 3 : 120,
      });

      const newNode: Node = {
        id: getNodeId(),
        type: item.type,
        position,
        data: getDefaultData(item.type, item.actionType || item.nodeType),
      };

      setNodes((nds) => [...nds, newNode]);
      setPaletteOpen(false);
      setVersionPanelOpen(false);
      setTestPanelOpen(false);
      setSelectedNodeId(newNode.id);
    },
    [screenToFlowPosition, setNodes]
  );

  const onNodeClick = useCallback(
    (_event: React.MouseEvent, node: Node) => {
      setSelectedNodeId(node.id);
    },
    []
  );

  const onPaneClick = useCallback(() => {
    setSelectedNodeId(null);
  }, []);

  const arrange = useCallback(() => {
    setNodes((nds) => arrangeLeftToRight(nds, edges));
    requestAnimationFrame(() => fitView({ ...FIT_VIEW, duration: 300 }));
  }, [setNodes, edges, fitView]);

  const onNodeDataChange = useCallback(
    (nodeId: string, newData: Record<string, unknown>) => {
      setNodes((nds) =>
        nds.map((n) =>
          n.id === nodeId ? { ...n, data: newData } : n
        )
      );
      // A removed button or question takes its connection along.
      const node = nodes.find((n) => n.id === nodeId);
      if (node?.type === "sendMessage") {
        const block = newData as MessageBlock;
        const outputs = new Set(optionsOf(block).map((o) => o.handle));
        if (questionOf(block)) outputs.add("timeout");
        setEdges((eds) => eds.filter((e) => e.source !== nodeId || !e.sourceHandle || outputs.has(e.sourceHandle)));
      }
    },
    [nodes, setNodes, setEdges]
  );

  const closeSidebar = useCallback(() => {
    setSelectedNodeId(null);
  }, []);

  const deleteNode = useCallback(
    (nodeId: string) => {
      setNodes((nds) => nds.filter((n) => n.id !== nodeId));
      setEdges((eds) => eds.filter((e) => e.source !== nodeId && e.target !== nodeId));
      setSelectedNodeId(null);
    },
    [setNodes, setEdges]
  );

  const saveFlow = useCallback(
    async (status?: FlowStatus) => {
      if (status === "published") {
        setPublishing(true);
      } else {
        setSaving(true);
      }

      try {
        const update: Database["public"]["Tables"]["flows"]["Update"] = {
          name: flowName,
          nodes: nodes as unknown as Json,
          edges: edges as unknown as Json,
          updated_at: new Date().toISOString(),
        };

        if (status) {
          update.status = status;
          if (status === "published") {
            update.published_at = new Date().toISOString();
          }
        }

        const { error } = await supabase
          .from("flows")
          .update(update)
          .eq("id", flow.id);

        if (error) {
          console.error("Failed to save flow:", error);
          setSaveError(t("saveFailed"));
          setTimeout(() => setSaveError(null), 3000);
          return;
        }

        setSaveError(null);
        setLastSaved(new Date());
      } finally {
        setSaving(false);
        setPublishing(false);
      }
    },
    [flowName, nodes, edges, flow.id, supabase, t]
  );

  const handleSave = useCallback(() => saveFlow(), [saveFlow]);
  const handleDelete = useCallback(async () => {
    setDeleting(true);
    try {
      const res = await fetch(`/api/v1/flows/${flow.id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        console.error("Failed to delete flow");
        setSaveError(t("deleteFailed"));
        setTimeout(() => setSaveError(null), 3000);
        setDeleting(false);
        return;
      }
      router.push("/dashboard/flows");
    } catch (err) {
      console.error("Failed to delete flow:", err);
      setSaveError(t("deleteFailed"));
      setTimeout(() => setSaveError(null), 3000);
      setDeleting(false);
    }
  }, [flow.id, router, t]);
  const handlePublish = useCallback(async () => {
    setPublishing(true);
    try {
      // First save the current state
      await saveFlow();
      // Then call the publish API which increments version and saves snapshot
      const res = await fetch(`/api/v1/flows/${flow.id}/publish`, {
        method: "POST",
      });
      if (!res.ok) {
        console.error("Failed to publish flow");
        setSaveError(t("publishFailed"));
        setTimeout(() => setSaveError(null), 3000);
        return;
      }
      setSaveError(null);
      setLastSaved(new Date());
      router.refresh();
    } finally {
      setPublishing(false);
    }
  }, [saveFlow, flow.id, t]);

  // Turns the flow off: back to draft, triggers inactive, running sessions cancelled.
  const handleUnpublish = useCallback(async () => {
    setUnpublishing(true);
    try {
      const res = await fetch(`/api/v1/flows/${flow.id}/unpublish`, {
        method: "POST",
      });
      if (!res.ok) {
        console.error("Failed to unpublish flow");
        setSaveError(t("unpublishFailed"));
        setTimeout(() => setSaveError(null), 3000);
        return;
      }
      setSaveError(null);
      router.refresh();
    } finally {
      setUnpublishing(false);
    }
  }, [flow.id, router, t]);

  return (
    <div className="flex h-full flex-col">
      {/* Toolbar */}
      <div className="flex items-center justify-between gap-2 overflow-x-auto border-b border-border bg-card px-2 py-2 md:px-4">
        <div className="flex min-w-0 shrink items-center gap-2 md:gap-3">
          <button
            onClick={() => router.push("/dashboard/flows")}
            aria-label={tc("back")}
            className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm text-muted-foreground hover:bg-accent hover:text-accent-foreground transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            <span className="hidden md:inline">{tc("back")}</span>
          </button>
          <div className="hidden h-5 w-px bg-border md:block" />
          <input
            type="text"
            value={flowName}
            onChange={(e) => setFlowName(e.target.value)}
            className="w-auto min-w-0 max-w-[110px] border-none bg-transparent text-sm font-semibold outline-none focus:ring-0 sm:max-w-[200px]"
            style={{ width: `${Math.max(flowName.length, 8)}ch` }}
            placeholder={t("flowName")}
          />
          <span
            className={cn(
              "hidden rounded-full px-2 py-0.5 text-[10px] font-medium sm:inline-flex",
              flow.status === "published"
                ? "bg-emerald-100 text-emerald-800"
                : flow.status === "archived"
                  ? "bg-amber-100 text-amber-800"
                  : "bg-muted text-muted-foreground"
            )}
          >
            {tf(`status.${flow.status}`)}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5 md:gap-2">
          {saveError && (
            <span className="text-xs font-medium text-destructive">
              {saveError}
            </span>
          )}
          {!saveError && lastSaved && (
            <span className="hidden text-xs text-muted-foreground lg:inline">
              {t("savedAt", { time: format.time(lastSaved) })}
            </span>
          )}
          <button
            onClick={handleToggleAnalytics}
            disabled={analyticsLoading}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg border h-9 px-2.5 py-1.5 text-sm font-medium md:h-auto md:px-3 transition-colors",
              showAnalytics
                ? "border-blue-500 bg-blue-500/10 text-blue-600"
                : "border-border bg-background hover:bg-accent"
            )}
          >
            {analyticsLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <BarChart3 className="h-3.5 w-3.5" />
            )}
            <span className="hidden md:inline">{t("analytics.toggle")}</span>
          </button>
          <button
            onClick={arrange}
            disabled={nodes.length === 0}
            title={t("arrangeHint")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background h-9 px-2.5 py-1.5 text-sm font-medium md:h-auto md:px-3 hover:bg-accent transition-colors disabled:opacity-50"
          >
            <Workflow className="h-3.5 w-3.5" />
            <span className="hidden md:inline">{t("arrange")}</span>
          </button>
          <button
            onClick={() => {
              setTestPanelOpen(!testPanelOpen);
              if (!testPanelOpen) {
                setVersionPanelOpen(false);
                setSelectedNodeId(null);
              }
            }}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg border h-9 px-2.5 py-1.5 text-sm font-medium md:h-auto md:px-3 transition-colors",
              testPanelOpen
                ? "border-primary bg-primary/10 text-primary"
                : "border-border bg-background hover:bg-accent"
            )}
          >
            <Play className="h-3.5 w-3.5" />
            <span className="hidden md:inline">{t("testButton")}</span>
          </button>
          <button
            onClick={() => {
              setVersionPanelOpen(!versionPanelOpen);
              if (!versionPanelOpen) {
                setTestPanelOpen(false);
                setSelectedNodeId(null);
              }
            }}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg border h-9 px-2.5 py-1.5 text-sm font-medium md:h-auto md:px-3 transition-colors",
              versionPanelOpen
                ? "border-primary bg-primary/10 text-primary"
                : "border-border bg-background hover:bg-accent"
            )}
          >
            <History className="h-3.5 w-3.5" />
            <span className="hidden md:inline">{t("history")}</span>
          </button>
          <button
            onClick={() => {
              const exportData = {
                name: flowName,
                description: flow.description || null,
                nodes,
                edges,
                version: flow.version || 1,
                exportedAt: new Date().toISOString(),
                source: "zernflow",
              };
              const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: "application/json" });
              const url = URL.createObjectURL(blob);
              const a = document.createElement("a");
              a.href = url;
              a.download = `${flowName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.flow.json`;
              a.click();
              URL.revokeObjectURL(url);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background h-9 px-2.5 py-1.5 text-sm font-medium md:h-auto md:px-3 hover:bg-accent transition-colors"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden md:inline">{t("export")}</span>
          </button>
          <button
            onClick={handleSave}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background h-9 px-2.5 py-1.5 text-sm font-medium md:h-auto md:px-3 hover:bg-accent transition-colors disabled:opacity-50"
          >
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            <span className="hidden md:inline">{tc("save")}</span>
          </button>
          <button
            onClick={handlePublish}
            disabled={publishing}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary h-9 px-2.5 py-1.5 text-sm font-medium md:h-auto md:px-3 text-primary-foreground hover:opacity-90 transition-opacity disabled:opacity-50"
          >
            {publishing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Rocket className="h-3.5 w-3.5" />
            )}
            <span className="hidden md:inline">{t("publish")}</span>
          </button>
          {flow.status === "published" && (
            <button
              onClick={() => setConfirmUnpublish(true)}
              disabled={unpublishing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background h-9 px-2.5 py-1.5 text-sm font-medium md:h-auto md:px-3 hover:bg-accent transition-colors disabled:opacity-50"
              title={t("unpublishTitle")}
            >
              {unpublishing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <PauseCircle className="h-3.5 w-3.5" />
              )}
              <span className="hidden md:inline">{t("unpublish")}</span>
            </button>
          )}
          <ConfirmDialog
            open={confirmUnpublish}
            title={t("unpublishTitle")}
            message={t("unpublishMessage", { name: flowName })}
            confirmLabel={t("unpublishConfirm")}
            destructive
            onConfirm={() => {
              setConfirmUnpublish(false);
              handleUnpublish();
            }}
            onCancel={() => setConfirmUnpublish(false)}
          />
          <button
            onClick={() => setConfirmDelete(true)}
            disabled={deleting}
            className="shrink-0 rounded-lg p-2.5 text-muted-foreground hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-900/20 dark:hover:text-red-400"
            title={tf("deleteTitle")}
          >
            {deleting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Trash2 className="h-4 w-4" />
            )}
          </button>
          <ConfirmDialog
            open={confirmDelete}
            title={tf("deleteTitle")}
            message={tf("deleteMessage", { name: flowName })}
            confirmLabel={tc("delete")}
            destructive
            onConfirm={() => {
              setConfirmDelete(false);
              handleDelete();
            }}
            onCancel={() => setConfirmDelete(false)}
          />
        </div>
      </div>

      {/* Analytics summary bar (visible when analytics toggle is on) */}
      <AnalyticsSummaryBar />

      {/* Canvas area */}
      <div className="relative flex flex-1 overflow-hidden">
        <div className="hidden md:flex">
          <NodePalette />
        </div>
        <div ref={reactFlowWrapper} className="min-w-0 flex-1">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onConnectEnd={onConnectEnd}
            onDrop={onDrop}
            onDragOver={onDragOver}
            onNodeClick={onNodeClick}
            onPaneClick={onPaneClick}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            fitView
            fitViewOptions={FIT_VIEW}
            minZoom={MIN_ZOOM}
            deleteKeyCode={["Backspace", "Delete"]}
            proOptions={{ hideAttribution: true }}
            className="bg-background"
          >
            <Background gap={16} size={1} className="!bg-background" />
            <Controls
              className="!border-border !bg-card !shadow-sm [&>button]:!border-border [&>button]:!bg-card [&>button]:!text-foreground [&>button:hover]:!bg-accent"
            />
            <MiniMap
              className="!hidden md:!block !border-border !bg-card"
              nodeColor={() => "var(--primary)"}
              maskColor="rgba(0, 0, 0, 0.1)"
            />
          </ReactFlow>
        </div>
        {pending && <NextBlockMenu at={pending} onPick={addConnected} onClose={() => setPending(null)} />}
        {/* Mobile: add-node button + bottom sheet */}
        <button
          onClick={() => setPaletteOpen(true)}
          aria-label={t("addNode")}
          className="absolute bottom-4 right-4 z-20 flex h-12 w-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg active:opacity-90 md:hidden"
        >
          <Plus className="h-6 w-6" />
        </button>
        {paletteOpen && (
          <div className="absolute inset-0 z-30 md:hidden">
            <div
              className="absolute inset-0 bg-black/40"
              onClick={() => setPaletteOpen(false)}
            />
            <div className="absolute inset-x-0 bottom-0 flex max-h-[75%] flex-col overflow-hidden rounded-t-xl border-t border-border shadow-2xl">
              <NodePalette
                onAdd={addNodeFromPalette}
                onClose={() => setPaletteOpen(false)}
              />
            </div>
          </div>
        )}
        {selectedNode && !versionPanelOpen && !testPanelOpen && (
          <NodeConfigSidebar
            node={selectedNode}
            nodes={nodes}
            edges={edges}
            onChange={onNodeDataChange}
            onClose={closeSidebar}
            onDelete={deleteNode}
          />
        )}
        {versionPanelOpen && (
          <VersionHistoryPanel
            flowId={flow.id}
            currentVersion={flow.version}
            onClose={() => setVersionPanelOpen(false)}
            onRestore={() => router.refresh()}
          />
        )}
        {testPanelOpen && (
          <TestPanel
            nodes={nodes}
            edges={edges}
            onClose={() => setTestPanelOpen(false)}
            onHighlightNode={(nodeId) => {
              // Scroll to and highlight the node
              const node = nodes.find((n) => n.id === nodeId);
              if (node) setSelectedNodeId(nodeId);
            }}
          />
        )}
      </div>
    </div>
  );
}

export function FlowCanvas({ flow }: FlowCanvasProps) {
  return (
    <ReactFlowProvider>
      <FlowAnalyticsProvider>
        <FlowCanvasInner flow={flow} />
      </FlowAnalyticsProvider>
    </ReactFlowProvider>
  );
}
