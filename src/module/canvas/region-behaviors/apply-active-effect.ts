import { ActorPTR2e } from "@actor";
import { ActiveEffectPTR2e } from "@effects";
import { Predicate } from "@system/predication/predication.ts";
import { PredicateField } from "@system/predication/schema-data-fields.ts";
import type { RegionBehaviorType } from "types/foundry/client-esm/data/region-behaviors/base.js";

type AllianceTarget = "ally" | "enemy" | "all";
type EffectEndCondition = "duration" | "regionExit";

const RegionBehaviorTypeClass = (
  foundry.data as typeof foundry.data & {
    regionBehaviors: { RegionBehaviorType: new (...args: never[]) => RegionBehaviorType };
  }
).regionBehaviors.RegionBehaviorType;

interface RegionBehaviorToken {
  actor: unknown;
  pauseMovement?: () => () => Promise<void>;
}

interface RegionTokenEvent {
  user: { isSelf: boolean };
  data: {
    token: RegionBehaviorToken;
    movement?: unknown;
  };
}

interface ProjectedRegionDocument {
  uuid: string;
  tokens: Iterable<{ actor: unknown }>;
}

interface SceneWithProjectedRegions {
  regions?: { contents: ProjectedRegionDocument[] };
}

interface ApplyActiveEffectRegionBehaviorSchema extends foundry.data.fields.DataSchema {
  effects: foundry.data.fields.SetField<
    foundry.data.fields.DocumentUUIDField<string, true, false, true>,
    string[],
    Set<string>,
    true,
    false,
    true
  >;
  affects: foundry.data.fields.StringField<AllianceTarget, AllianceTarget, true, false, true>;
  predicate: PredicateField<false, false, true>;
  endCondition: foundry.data.fields.StringField<EffectEndCondition, EffectEndCondition, true, false, true>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isRegionTokenEvent(value: unknown): value is RegionTokenEvent {
  if (!isRecord(value) || !isRecord(value.user) || !isRecord(value.data) || !isRecord(value.data.token)) {
    return false;
  }
  return typeof value.user.isSelf === "boolean" && "actor" in value.data.token;
}

export class PTR2eApplyActiveEffectRegionBehaviorType extends RegionBehaviorTypeClass {
  declare effects: Set<string>;
  declare affects: AllianceTarget;
  declare predicate: Predicate;
  declare endCondition: EffectEndCondition;

  static LOCALIZATION_PREFIXES = [
    "PTR2E.RegionBehavior.ApplyActiveEffect",
    "BEHAVIOR.TYPES.applyActiveEffect",
    "BEHAVIOR.TYPES.base",
  ];

  static defineSchema(): ApplyActiveEffectRegionBehaviorSchema {
    const fields = foundry.data.fields;
    return {
      effects: new fields.SetField(new fields.DocumentUUIDField({ type: "ActiveEffect", nullable: false })),
      affects: new fields.StringField<AllianceTarget, AllianceTarget, true, false, true>({
        required: true,
        nullable: false,
        initial: "all",
        choices: {
          ally: "PTR2E.RegionBehavior.ApplyActiveEffect.choices.ally",
          enemy: "PTR2E.RegionBehavior.ApplyActiveEffect.choices.enemy",
          all: "PTR2E.RegionBehavior.ApplyActiveEffect.choices.all",
        },
        label: "PTR2E.RegionBehavior.ApplyActiveEffect.affects.label",
        hint: "PTR2E.RegionBehavior.ApplyActiveEffect.affects.hint",
      }),
      predicate: new PredicateField<false, false, true>({
        required: false,
        nullable: false,
        initial: [],
        label: "PTR2E.RegionBehavior.ApplyActiveEffect.predicate.label",
        hint: "PTR2E.RegionBehavior.ApplyActiveEffect.predicate.hint",
      }),
      endCondition: new fields.StringField<EffectEndCondition, EffectEndCondition, true, false, true>({
        required: true,
        nullable: false,
        initial: "regionExit",
        choices: {
          duration: "PTR2E.RegionBehavior.ApplyActiveEffect.choices.duration",
          regionExit: "PTR2E.RegionBehavior.ApplyActiveEffect.choices.regionExit",
        },
        label: "PTR2E.RegionBehavior.ApplyActiveEffect.endCondition.label",
        hint: "PTR2E.RegionBehavior.ApplyActiveEffect.endCondition.hint",
      }),
    };
  }

  static events: Record<
    string,
    (this: PTR2eApplyActiveEffectRegionBehaviorType, event: unknown) => Promise<void>
  > = {
    [CONST.REGION_EVENTS.TOKEN_ENTER]: async function (event: unknown) {
      if (!isRegionTokenEvent(event) || !event.user.isSelf) return;
      const resumeMovement =
        event.data.movement && typeof event.data.token.pauseMovement === "function"
          ? event.data.token.pauseMovement()
          : undefined;
      try {
        const actor = event.data.token.actor;
        if (actor instanceof ActorPTR2e) await this.#applyEffects(actor);
      } finally {
        await resumeMovement?.();
      }
    },
    [CONST.REGION_EVENTS.TOKEN_EXIT]: async function (event: unknown) {
      if (!isRegionTokenEvent(event) || !event.user.isSelf || this.endCondition !== "regionExit") return;
      const actor = event.data.token.actor;
      if (!(actor instanceof ActorPTR2e)) return;
      if (
        this.behavior?.active &&
        [...(this.region?.tokens ?? [])].some((token) => token.actor === actor)
      ) {
        return;
      }
      if (this.#actorRemainsInSiblingProjection(actor)) return;

      const effectIds = this.#getAppliedEffects(actor).map((effect) => effect.id);
      if (!effectIds.length) return;
      const resumeMovement =
        event.data.movement && typeof event.data.token.pauseMovement === "function"
          ? event.data.token.pauseMovement()
          : undefined;
      try {
        await actor.deleteEmbeddedDocuments("ActiveEffect", effectIds);
      } finally {
        await resumeMovement?.();
      }
    },
  };

  _onUpdate(changed: object, options: object, userId: string): void {
    // @ts-expect-error Foundry's runtime TypeDataModel base includes this lifecycle hook.
    super._onUpdate(changed, options, userId);
    if (!this.behavior?.active || !("system" in changed)) return;
    void this.#recreateEffectsForCurrentTokens().catch((error: unknown) => {
      console.error("PTR2e | Failed to refresh Region Active Effects after a behavior update.", error);
      ui.notifications.error("Failed to refresh the Region's Active Effects. Check the console for details.");
    });
  }

  async #applyEffects(actor: ActorPTR2e): Promise<void> {
    const origin = await this.#getDeployer();
    if (this.affects !== "all") {
      if (!origin) {
        ui.notifications.warn(
          "Ally/Enemy Region effects require a Region deployed by an Actor.",
        );
        return;
      }
      if (this.affects === "ally" && actor !== origin && !actor.isAllyOf(origin)) return;
      if (this.affects === "enemy" && !actor.isEnemyOf(origin)) return;
    }

    const rollOptions = new Set([
      ...(origin?.getRollOptions() ?? []),
      ...actor.getSelfRollOptions("target"),
    ]);
    if (!this.predicate.test(rollOptions)) return;

    const effectOrigin = this.#getEffectOrigin();
    if (!effectOrigin) return;

    const toCreate: ActiveEffectPTR2e["_source"][] = [];
    for (const effectUuid of this.effects) {
      const effect = await fu.fromUuid<ActiveEffectPTR2e>(effectUuid);
      if (!(effect instanceof ActiveEffectPTR2e)) {
        console.error(`PTR2e | Region behavior could not resolve Active Effect "${effectUuid}".`);
        continue;
      }
      if (this.#getAppliedEffects(actor).some((applied) => this.#isSourceEffect(applied, effectUuid))) continue;

      const source = effect.toObject();
      source._id = fu.randomID();
      source.origin = effectOrigin;
      const holderUuid = this.#getProjectionHolderUuid();
      if (holderUuid) {
        fu.setProperty(source, "flags.ptr2e.itemRegionProjection.holderUuid", holderUuid);
      }
      Object.assign(source._stats, {
        duplicateSource: effect.compendium ? null : effect.uuid,
        compendiumSource: effect.compendium ? effect.uuid : null,
        exportSource: null,
      });
      toCreate.push(source);
    }
    if (toCreate.length) await actor.createEmbeddedDocuments("ActiveEffect", toCreate);
  }

  async #getDeployer(): Promise<ActorPTR2e | null> {
    const deployerUuid = fu.getProperty(
      this.region,
      "flags.ptr2e.regionDeployment.deployerActorUuid",
    );
    if (typeof deployerUuid !== "string") return null;
    const deployer = await fu.fromUuid<ActorPTR2e>(deployerUuid);
    return deployer instanceof ActorPTR2e ? deployer : null;
  }

  #getAppliedEffects(actor: ActorPTR2e): ActiveEffect<ActorPTR2e>[] {
    const origin = this.#getEffectOrigin();
    if (!origin) return [];
    const holderUuid = this.#getProjectionHolderUuid();
    return actor.effects.contents.filter((effect) =>
      effect.origin === origin &&
      (!holderUuid || this.#getProjectionHolderUuid(effect) === holderUuid),
    ) as ActiveEffect<ActorPTR2e>[];
  }

  #getEffectOrigin(): ActiveEffectPTR2e["_source"]["origin"] {
    const holderUuid = this.#getProjectionHolderUuid();
    const actorUuid = fu.getProperty(this.region, "flags.ptr2e.regionDeployment.deployerActorUuid");
    if (holderUuid && typeof actorUuid === "string" && actorUuid.startsWith("Actor.")) {
      return actorUuid as `Actor.${string}`;
    }
    return this.behavior?.uuid ?? null;
  }

  #getProjectionHolderUuid(document: unknown = this.region): string | null {
    if (!isRecord(document)) return null;
    const holderUuid = fu.getProperty(document, "flags.ptr2e.itemRegionProjection.holderUuid");
    if (typeof holderUuid === "string") return holderUuid;
    const legacyAbilityUuid = fu.getProperty(document, "flags.ptr2e.abilityRegionProjection.abilityUuid");
    return typeof legacyAbilityUuid === "string" ? legacyAbilityUuid : null;
  }

  #actorRemainsInSiblingProjection(actor: ActorPTR2e): boolean {
    const holderUuid = this.#getProjectionHolderUuid();
    if (!holderUuid) return false;

    const scenes = game.scenes.contents as unknown as SceneWithProjectedRegions[];
    return scenes.some((scene) =>
      (scene.regions?.contents ?? []).some((region) =>
        region.uuid !== this.region?.uuid &&
        this.#getProjectionHolderUuid(region) === holderUuid &&
        [...region.tokens].some((token) => token.actor === actor),
      ),
    );
  }

  #isSourceEffect(effect: ActiveEffect<ActorPTR2e>, sourceUuid: string): boolean {
    return (
      effect.flags?.core?.sourceId === sourceUuid ||
      fu.getProperty(effect, "_stats.compendiumSource") === sourceUuid ||
      fu.getProperty(effect, "_stats.duplicateSource") === sourceUuid
    );
  }

  async #recreateEffectsForCurrentTokens(): Promise<void> {
    const actors = new Set<ActorPTR2e>();
    for (const token of this.region?.tokens ?? []) {
      if (token.actor instanceof ActorPTR2e) actors.add(token.actor);
    }

    for (const actor of actors) {
      if (actor.primaryUpdater !== game.user) continue;
      const effectIds = this.#getAppliedEffects(actor).map((effect) => effect.id);
      if (effectIds.length) await actor.deleteEmbeddedDocuments("ActiveEffect", effectIds);
      await this.#applyEffects(actor);
    }
  }
}

export interface PTR2eApplyActiveEffectRegionBehaviorType
  extends ModelPropsFromSchema<ApplyActiveEffectRegionBehaviorSchema> {}

export default PTR2eApplyActiveEffectRegionBehaviorType;
