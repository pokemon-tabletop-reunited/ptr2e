import { ActorPTR2e } from "@actor";
import { AbilityPTR2e, ItemPTR2e, PerkPTR2e } from "@item";
import type { RegionPTR2e } from "@item";
import { PTRHook } from "@scripts/hooks/data.ts";

type RegionHolderItem = AbilityPTR2e | PerkPTR2e;

interface ProjectionToken {
  id: string;
  uuid: string;
  x: number;
  y: number;
  width: number;
  height: number;
  actor: ActorPTR2e | null;
  parent?: ProjectionScene;
}

interface ProjectionRegion {
  id: string;
  flags: Record<string, unknown>;
}

interface ProjectionScene {
  id: string;
  grid: { size: number; distance: number };
  tokens: { contents: ProjectionToken[] };
  regions: { contents: ProjectionRegion[] };
  createEmbeddedDocuments(
    embeddedName: "Region",
    data: Record<string, unknown>[],
  ): Promise<ProjectionRegion[]>;
  deleteEmbeddedDocuments(embeddedName: "Region", ids: string[]): Promise<ProjectionRegion[]>;
}

interface RegionPoint {
  x: number;
  y: number;
}

interface ProjectionMetadata {
  holderUuid: string;
  actorUuid: string;
  tokenUuid: string;
  regionItemUuid: string;
}

const pendingSyncs = new Map<string, Promise<void>>();

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isActiveGM(): boolean {
  return game.user.isGM && game.user.id === game.users.activeGM?.id;
}

function isRegionHolder(item: ItemPTR2e): item is RegionHolderItem {
  return item.type === "ability" || item.type === "perk";
}

function getProjectionSettings(item: RegionHolderItem) {
  if (item.type === "ability") {
    return {
      actor: item.actor,
      regionUuid: item.system.regionUuid,
      enabled: item.system.regionMode === "projection" && item.system.regionEnabled,
    };
  }
  return {
    actor: item.actor,
    regionUuid: item.system.regionUuid,
    enabled: item.system.regionMode === "projection" && item.system.regionEnabled,
  };
}

function asProjectionToken(value: unknown): ProjectionToken | null {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.uuid !== "string" ||
    typeof value.x !== "number" ||
    typeof value.y !== "number" ||
    typeof value.width !== "number" ||
    typeof value.height !== "number" ||
    !(value.actor === null || value.actor instanceof ActorPTR2e)
  ) return null;
  return value as unknown as ProjectionToken;
}

function getAbilityActor(item: ItemPTR2e): ActorPTR2e | null {
  if (item.parent instanceof ActorPTR2e) return item.parent;
  return item.actor instanceof ActorPTR2e ? item.actor : null;
}

function getProjectionMetadata(region: ProjectionRegion): Partial<ProjectionMetadata> {
  const metadata = fu.getProperty(region, "flags.ptr2e.itemRegionProjection");
  if (isRecord(metadata)) return metadata as Partial<ProjectionMetadata>;

  const legacyMetadata = fu.getProperty(region, "flags.ptr2e.abilityRegionProjection");
  if (!isRecord(legacyMetadata)) return {};
  return {
    holderUuid: typeof legacyMetadata.abilityUuid === "string" ? legacyMetadata.abilityUuid : undefined,
    actorUuid: typeof legacyMetadata.actorUuid === "string" ? legacyMetadata.actorUuid : undefined,
    tokenUuid: typeof legacyMetadata.tokenUuid === "string" ? legacyMetadata.tokenUuid : undefined,
    regionItemUuid: typeof legacyMetadata.regionItemUuid === "string" ? legacyMetadata.regionItemUuid : undefined,
  };
}

function removeEmbeddedIds(value: unknown): void {
  if (Array.isArray(value)) {
    for (const entry of value) removeEmbeddedIds(entry);
  } else if (isRecord(value)) {
    delete value._id;
    delete value._stats;
    for (const entry of Object.values(value)) removeEmbeddedIds(entry);
  }
}

function getRegionAnchor(shapes: Record<string, unknown>[]): RegionPoint | null {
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

function translateRegionShapes(shapes: Record<string, unknown>[], x: number, y: number, anchor: RegionPoint): void {
  const offsetX = x - anchor.x;
  const offsetY = y - anchor.y;

  for (const shape of shapes) {
    if (typeof shape.x === "number") shape.x += offsetX;
    if (typeof shape.y === "number") shape.y += offsetY;
    if (Array.isArray(shape.points)) {
      shape.points = shape.points.map((coordinate, index) =>
        typeof coordinate === "number" ? coordinate + (index % 2 === 0 ? offsetX : offsetY) : coordinate,
      );
    }
  }
}

function prepareRegionSource(
  regionItem: ItemPTR2e,
  scene: ProjectionScene,
  token: ProjectionToken,
  actor: ActorPTR2e,
  metadata: ProjectionMetadata,
): Record<string, unknown> {
  const source = fu.duplicate((regionItem as RegionPTR2e).system.region);
  removeEmbeddedIds(source);
  if (!isRecord(source)) throw new Error(`Region item "${regionItem.name}" has invalid source data.`);

  const shapes = source.shapes;
  if (!Array.isArray(shapes) || !shapes.every(isRecord) || !shapes.length) {
    throw new Error(`Region item "${regionItem.name}" does not contain any shapes.`);
  }

  const anchor = getRegionAnchor(shapes);
  if (!anchor) throw new Error(`Region item "${regionItem.name}" has no movable shape anchor.`);

  const x = token.x + token.width * scene.grid.size / 2;
  const y = token.y + token.height * scene.grid.size / 2;
  translateRegionShapes(shapes, x, y, anchor);

  const radius = fu.getProperty(source, "flags.ptr2e.abilityRegionProjection.radius");
  if (typeof radius === "number") {
    const distancePixels = scene.grid.size / (scene.grid.distance || 1);
    for (const shape of shapes) {
      if (shape.type === "circle") shape.radius = radius * distancePixels;
    }
  }

  const attachment = isRecord(source.attachment) ? source.attachment : {};
  attachment.token = token.id;
  source.attachment = attachment;
  fu.setProperty(source, "flags.ptr2e.regionDeployment.deployerActorUuid", actor.uuid);
  fu.setProperty(source, "flags.ptr2e.itemRegionProjection", metadata);
  return source;
}

async function syncRegionHolder(holderUuid: string, actorUuid: string): Promise<void> {
  if (!isActiveGM()) return;

  const resolved = await fu.fromUuid<ItemPTR2e>(holderUuid);
  const holder = resolved instanceof ItemPTR2e && isRegionHolder(resolved) ? resolved : null;
  const settings = holder ? getProjectionSettings(holder) : null;
  const actor = settings?.actor;
  const regionUuid = settings?.regionUuid;
  const resolvedRegion = regionUuid ? await fu.fromUuid<ItemPTR2e>(regionUuid) : null;
  const regionItem =
    resolvedRegion instanceof ItemPTR2e && resolvedRegion.type === "region"
      ? resolvedRegion as RegionPTR2e
      : null;
  if (settings?.enabled && regionUuid && !regionItem) {
    throw new Error(`Could not resolve the Scene Region "${regionUuid}" linked to "${holder?.name}".`);
  }
  const shouldProject = !!(
    holder &&
    actor instanceof ActorPTR2e &&
    actor.uuid === actorUuid &&
    settings?.enabled &&
    regionItem
  );
  const scenes = game.scenes.contents as unknown as ProjectionScene[];

  for (const scene of scenes) {
    const tokens = shouldProject
      ? scene.tokens.contents.filter((token) => token.actor?.uuid === actorUuid)
      : [];
    const existing = scene.regions.contents.filter((region) =>
      getProjectionMetadata(region).holderUuid === holderUuid,
    );
    const toDelete = existing.filter((region) => {
      const metadata = getProjectionMetadata(region);
      return !tokens.some((token) =>
        token.uuid === metadata.tokenUuid && regionUuid === metadata.regionItemUuid,
      );
    });

    if (toDelete.length) {
      await scene.deleteEmbeddedDocuments("Region", toDelete.map((region) => region.id));
    }

    if (!shouldProject || !actor || !regionItem) continue;
    for (const token of tokens) {
      if (existing.some((region) =>
        getProjectionMetadata(region).tokenUuid === token.uuid &&
        getProjectionMetadata(region).regionItemUuid === regionUuid,
      )) continue;

      const metadata: ProjectionMetadata = {
        holderUuid,
        actorUuid,
        tokenUuid: token.uuid,
        regionItemUuid: regionUuid!,
      };
      const source = prepareRegionSource(regionItem, scene, token, actor, metadata);
      const created = await scene.createEmbeddedDocuments("Region", [source]);
      if (!created.length) throw new Error(`Foundry did not create the projected Region for "${holder.name}".`);
    }
  }
}

function scheduleSync(holderUuid: string, actorUuid: string): void {
  const key = `${actorUuid}:${holderUuid}`;
  const prior = pendingSyncs.get(key) ?? Promise.resolve();
  const current = prior
    .catch(() => undefined)
    .then(() => syncRegionHolder(holderUuid, actorUuid))
    .catch((error: unknown) => {
      console.error(`PTR2e | Failed to synchronize the projected Region for item "${holderUuid}".`, error);
      ui.notifications.error("Failed to synchronize an item's Scene Region. Check the console for details.");
    })
    .finally(() => {
      if (pendingSyncs.get(key) === current) pendingSyncs.delete(key);
    });
  pendingSyncs.set(key, current);
}

function scheduleActorSync(actor: ActorPTR2e): void {
  for (const item of [...actor.itemTypes.ability, ...actor.itemTypes.perk]) {
    if (isRegionHolder(item)) scheduleSync(item.uuid, actor.uuid);
  }
}

function scheduleTokenCleanup(token: ProjectionToken, scene: ProjectionScene): void {
  if (!isActiveGM()) return;
  const ids = scene.regions.contents
    .filter((region) => getProjectionMetadata(region).tokenUuid === token.uuid)
    .map((region) => region.id);
  if (!ids.length) return;
  void scene.deleteEmbeddedDocuments("Region", ids).catch((error: unknown) => {
    console.error(`PTR2e | Failed to remove projected Regions for Token "${token.uuid}".`, error);
    ui.notifications.error("Failed to remove a Token's projected Scene Region. Check the console for details.");
  });
}

export const ItemRegionProjection: PTRHook = {
  listen() {
    Hooks.once("ready", () => {
      if (!isActiveGM()) return;
      for (const scene of game.scenes.contents as unknown as ProjectionScene[]) {
        for (const token of scene.tokens.contents) {
          if (token.actor instanceof ActorPTR2e) scheduleActorSync(token.actor);
        }
      }
    });

    Hooks.on("createItem", (...args: unknown[]) => {
      const item = args[0];
      if (!(item instanceof ItemPTR2e) || !isRegionHolder(item)) return;
      const actor = getAbilityActor(item);
      if (actor) {
        scheduleSync(item.uuid, actor.uuid);
      }
    });

    Hooks.on("updateItem", (...args: unknown[]) => {
      const [item, changes] = args;
      if (
        !(item instanceof ItemPTR2e) ||
        !isRegionHolder(item) ||
        !isRecord(changes) ||
        !isRecord(changes.system) ||
        !("regionUuid" in changes.system || "regionEnabled" in changes.system || "regionMode" in changes.system)
      ) return;
      const actor = getAbilityActor(item);
      if (actor) scheduleSync(item.uuid, actor.uuid);
    });

    Hooks.on("deleteItem", (...args: unknown[]) => {
      const item = args[0];
      if (!(item instanceof ItemPTR2e) || !isRegionHolder(item)) return;
      const actor = getAbilityActor(item);
      if (actor) {
        scheduleSync(item.uuid, actor.uuid);
      }
    });

    Hooks.on("createToken", (...args: unknown[]) => {
      const token = asProjectionToken(args[0]);
      if (!token) return;
      if (token.actor instanceof ActorPTR2e) scheduleActorSync(token.actor);
    });

    Hooks.on("deleteToken", (...args: unknown[]) => {
      const token = asProjectionToken(args[0]);
      if (!token) return;
      const scene = token.parent;
      if (scene) scheduleTokenCleanup(token, scene);
    });
  },
};
