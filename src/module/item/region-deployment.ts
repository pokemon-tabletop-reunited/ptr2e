import { ItemPTR2e } from "@item";

type Point = { x: number; y: number };

interface SceneWithRegionCreation {
  createEmbeddedDocuments(
    embeddedName: "Region",
    data: Record<string, unknown>[],
  ): Promise<{ name: string }[]>;
}

type PlacementCanvas = Canvas & {
  app: { view: HTMLCanvasElement };
  canvasCoordinatesFromClient(point: Point): Point;
};

let activePlacementCleanup: (() => void) | null = null;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getRegionAnchor(shapes: Record<string, unknown>[]): Point | null {
  for (const shape of shapes) {
    if (typeof shape.x === "number" && typeof shape.y === "number") {
      return { x: shape.x, y: shape.y };
    }

    if (isRecord(shape.origin) && typeof shape.origin.x === "number" && typeof shape.origin.y === "number") {
      return { x: shape.origin.x, y: shape.origin.y };
    }

    if (Array.isArray(shape.points) && typeof shape.points[0] === "number" && typeof shape.points[1] === "number") {
      return { x: shape.points[0], y: shape.points[1] };
    }
  }

  return null;
}

function translateRegionShapes(shapes: Record<string, unknown>[], x: number, y: number, anchor: Point): void {
  const offsetX = x - anchor.x;
  const offsetY = y - anchor.y;

  for (const shape of shapes) {
    if (typeof shape.x === "number") shape.x += offsetX;
    if (typeof shape.y === "number") shape.y += offsetY;

    if (isRecord(shape.origin)) {
      if (typeof shape.origin.x === "number") shape.origin.x += offsetX;
      if (typeof shape.origin.y === "number") shape.origin.y += offsetY;
    }

    if (Array.isArray(shape.points)) {
      shape.points = shape.points.map((coordinate, index) =>
        typeof coordinate === "number" ? coordinate + (index % 2 === 0 ? offsetX : offsetY) : coordinate,
      );
    }
  }
}

export async function createSceneRegionFromItem(
  item: ItemPTR2e,
  targetCanvas: Canvas,
  point: Point,
  deployerActorUuid?: string,
): Promise<void> {
  if (item.type !== "region" || !isRecord(item.system) || !isRecord(item.system.region)) {
    ui.notifications.error(`"${item.name}" is not a valid Scene Region item.`);
    return;
  }

  const sceneDocument = targetCanvas.scene;
  if (!sceneDocument) {
    ui.notifications.warn("There is no active scene to create this region in.");
    return;
  }
  if (!sceneDocument.isOwner) {
    ui.notifications.warn("You do not have permission to create regions in the active scene.");
    return;
  }

  const regionSource = fu.duplicate(item.system.region);
  fu.setProperty(regionSource, "flags.ptr2e.regionDeployment.deployerActorUuid", deployerActorUuid ?? null);
  const sourceShapes = regionSource.shapes;
  if (!Array.isArray(sourceShapes) || !sourceShapes.every(isRecord) || !sourceShapes.length) {
    ui.notifications.warn(`Region item "${item.name}" does not contain any shapes.`);
    return;
  }

  const anchor = getRegionAnchor(sourceShapes);
  if (anchor) translateRegionShapes(sourceShapes, point.x, point.y, anchor);
  else ui.notifications.warn("This region has no movable shape anchor; it will be created at its saved coordinates.");

  delete regionSource._id;
  delete regionSource._stats;
  const scene = sceneDocument as unknown as SceneWithRegionCreation;
  try {
    const [region] = await scene.createEmbeddedDocuments("Region", [regionSource]);
    if (!region) {
      ui.notifications.error(`Foundry did not create scene region "${item.name}".`);
      return;
    }
    ui.notifications.info(`Created scene region "${region.name}".`);
  } catch (error) {
    console.error(`PTR2e | Failed to create scene region from "${item.name}".`, error);
    ui.notifications.error(`Failed to create scene region "${item.name}". Check the console for details.`);
  }
}

export async function beginRegionPlacement(regionUuid: string, deployerActorUuid?: string): Promise<void> {
  let item: ItemPTR2e | null = null;
  try {
    item = await fu.fromUuid<ItemPTR2e>(regionUuid);
  } catch (error) {
    console.error(`PTR2e | Failed to resolve Scene Region item "${regionUuid}".`, error);
    ui.notifications.error("Could not load the linked Scene Region item.");
    return;
  }
  if (!item || item.type !== "region") {
    ui.notifications.error("The linked Scene Region item could not be found.");
    return;
  }
  const regionItem = item;

  const targetCanvas = canvas as unknown as PlacementCanvas;
  if (!targetCanvas.scene) {
    ui.notifications.warn("There is no active scene to create this region in.");
    return;
  }
  if (!targetCanvas.scene.isOwner) {
    ui.notifications.warn("You do not have permission to create regions in the active scene.");
    return;
  }

  const view = targetCanvas.app?.view;
  if (!view) {
    ui.notifications.error("The active scene canvas is not ready for region placement.");
    return;
  }

  activePlacementCleanup?.();

  let onPointerDown: (event: PointerEvent) => void;
  let onKeyDown: (event: KeyboardEvent) => void;
  const cleanup = () => {
    view.removeEventListener("pointerdown", onPointerDown, true);
    window.removeEventListener("keydown", onKeyDown);
    if (activePlacementCleanup === cleanup) activePlacementCleanup = null;
  };

  onPointerDown = (event) => {
    if (event.button !== 0 || !event.isPrimary) return;
    const point = targetCanvas.canvasCoordinatesFromClient({ x: event.clientX, y: event.clientY });
    event.preventDefault();
    event.stopImmediatePropagation();
    cleanup();
    void createSceneRegionFromItem(regionItem, targetCanvas, point, deployerActorUuid);
  };
  onKeyDown = (event) => {
    if (event.key !== "Escape") return;
    cleanup();
    ui.notifications.info("Scene Region placement cancelled.");
  };

  activePlacementCleanup = cleanup;
  view.addEventListener("pointerdown", onPointerDown, true);
  window.addEventListener("keydown", onKeyDown);
  ui.notifications.info("Click the canvas to place the Scene Region. Press Escape to cancel.");
}
