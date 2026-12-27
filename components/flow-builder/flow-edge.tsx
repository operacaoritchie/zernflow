"use client";

import { BaseEdge, getBezierPath, getSmoothStepPath, useInternalNode, type EdgeProps } from "@xyflow/react";

const CLEARANCE = 24;

/** A curve to the next step; a way back (loop) goes around, under both blocks, instead of across them. */
export function FlowEdge({
  id, source, target, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, style, markerEnd,
}: EdgeProps) {
  const from = useInternalNode(source);
  const to = useInternalNode(target);
  const ends = { sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition };

  if (targetX >= sourceX) {
    return <BaseEdge id={id} path={getBezierPath(ends)[0]} style={style} markerEnd={markerEnd} />;
  }

  const bottoms = [from, to].map((node) => (node ? node.internals.positionAbsolute.y + (node.measured.height ?? 0) : 0));
  const [path] = getSmoothStepPath({
    ...ends,
    centerY: Math.max(sourceY, targetY, ...bottoms) + CLEARANCE,
    borderRadius: 12,
    offset: CLEARANCE,
  });
  return <BaseEdge id={id} path={path} style={style} markerEnd={markerEnd} />;
}
