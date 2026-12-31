/**
 * The drawing-tool framework (F-011): pure, framework-free tool state machines plus the
 * snapping hook the UI decorates. `ToolController` in `packages/ui` drives these with
 * real pointer/key events and turns their commits into document commands.
 */

export {
  identityResolver,
  type DrawGeometry,
  type DrawRole,
  type NumericValue,
  type PointerInput,
  type PointerResolver,
  type PreviewShape,
  type ResolveContext,
  type ResolvedPoint,
  type SegmentDraft,
  type SnapResult,
  type ToolDef,
  type ToolId,
  type ToolInput,
  type ToolStep,
} from './types'

export { constrainAngle, lineDirectionsAt, placeNumeric } from './constrain'
export { isNumericChar, parseNumericEntry } from './numeric'
export {
  ellipseDrafts,
  rectangleCorners,
  rectangleDrafts,
  regularPolygonDrafts,
  regularPolygonVertices,
} from './shapes'

export { GUIDE_MODES, guideTool, type GuideState } from './guide'
export { lineTool, type LineState } from './line'
export {
  arcFromCenter,
  arcThroughPoints,
  arcTool,
  circumcenter,
  type ArcMode,
  type ArcState,
} from './arc'
export { bezierTool, type BezierAnchor, type BezierState } from './bezier'
export {
  borderTool,
  circleTool,
  makeSpanTool,
  POLYGON_SIDES,
  polygonTool,
  rectangleTool,
  type SpanState,
} from './spantools'

export {
  OFFSET_MODES,
  offsetDrafts,
  offsetDistance,
  pickOffsetPath,
  type OffsetMode,
} from './offset'
export { planInset } from './inset'
export { measureTool } from './measure'
