// import { ActorSheetPTR2e } from "@actor";
import { ItemPTR2e } from "@item";
import { BlueprintSystemModel } from "@item/data/index.ts";
import { BlueprintSheetPTR2e } from "@item/sheets/index.ts";

type Point = { x: number; y: number };

interface SceneWithRegionCreation {
  createEmbeddedDocuments(
    embeddedName: "Region",
    data: Record<string, unknown>[],
  ): Promise<{ name: string }[]>;
}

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

export const DropCanvasData = {
  listen() {
    Hooks.on("dropCanvasData", async (canvas, drop) => {
      if (drop.type === "Item") {
        const item = await ItemPTR2e.fromDropData(drop);
        if (item?.type === "region") {
          if (!canvas.scene) {
            ui.notifications.warn("There is no active scene to create this region in.");
            return;
          }

          if (!isRecord(item.system) || !isRecord(item.system.region)) {
            ui.notifications.error(`Region item "${item.name}" does not contain valid region data.`);
            return;
          }

          const regionSource = fu.duplicate(item.system.region);
          const sourceShapes = regionSource.shapes;
          if (!Array.isArray(sourceShapes) || !sourceShapes.every(isRecord) || !sourceShapes.length) {
            ui.notifications.warn(`Region item "${item.name}" does not contain any shapes.`);
            return;
          }

          const anchor = getRegionAnchor(sourceShapes);
          if (anchor) translateRegionShapes(sourceShapes, drop.x, drop.y, anchor);
          else ui.notifications.warn("This region has no movable shape anchor; it will be created at its saved coordinates.");

          delete regionSource._id;
          delete regionSource._stats;
          const scene = canvas.scene as unknown as SceneWithRegionCreation;
          let region: { name: string };
          try {
            [region] = await scene.createEmbeddedDocuments("Region", [regionSource]);
          } catch (error) {
            console.error(`PTR2e | Failed to create scene region from "${item.name}".`, error);
            ui.notifications.error(`Failed to create scene region "${item.name}". Check the console for details.`);
            return;
          }

          ui.notifications.info(`Created scene region "${region.name}".`);
          return;
        }

        if (["species", "ptr2e-digimon-expansion.digimonSpecies"].includes(item?.type ?? "")) {
          const folder = await (async () => {
            const folder = game.actors.folders.getName(game.scenes.current!.name);
            if (folder) return folder;
            return await Folder.create({
              name: game.scenes.current!.name,
              type: "Actor"
            });
          })()

          const blueprint = new ItemPTR2e(
            {
              name: item!.name,
              type: "blueprint",
              folder: folder?.id,
              system: {
                blueprints: [{
                  species: item!.uuid,
                }]
              },
              ownership: {default: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER}
            }
          );
          if(!blueprint || !canvas.scene) return;

          const x = Math.floor(drop.x / canvas.scene.grid.size) * canvas.scene.grid.size
          const y = Math.floor(drop.y / canvas.scene.grid.size) * canvas.scene.grid.size

          //@ts-expect-error - This is a valid document.
          return void new BlueprintSheetPTR2e({ document: blueprint, generation: {
            x, y, canvas, temporary: true
          } }).render(true);
        }
        if(item?.type === "blueprint") {
          const blueprint = item as ItemPTR2e<BlueprintSystemModel, null>;
          if(!blueprint || !canvas.scene) return;

          const x = Math.floor(drop.x / canvas.scene.grid.size) * canvas.scene.grid.size
          const y = Math.floor(drop.y / canvas.scene.grid.size) * canvas.scene.grid.size

          //@ts-expect-error - This is a valid document.
          return void new BlueprintSheetPTR2e({ document: blueprint, generation: {
            x, y, canvas, temporary: false
          } }).render(true);
        }
      }
    });

    // TODO: V14
    // // Handle dropping items onto tokens
    // Hooks.on("dropCanvasData", (_canvas, data) => {
    //   const rect = new PIXI.Rectangle(data.x, data.y, 0, 0);
    //   const dropTarget = Array.from(canvas.tokens.quadtree.getObjects(rect, {collisionTest: o => o.t.hitArea.contains(data.x - o.t.x, data.y - o.t.y)})).at(0);

    //   const actor = dropTarget?.actor;
    //   if (actor && ["Affliction", "Item", "ActiveEffect"].includes(data.type!)) {
    //     (actor.sheet as unknown as ActorSheetPTR2e).emulateItemDrop(data);
    //     return false; // Prevent modules from doing anything further
    //   }

    //   return true;
    // });
  }
}