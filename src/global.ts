/* eslint-disable @typescript-eslint/no-namespace */
import { ActorPTR2e, ActorSystemPTR2e } from "@actor";
import { CombatPTR2e, CombatantPTR2e, CombatTrackerPTR2e } from "@combat";
import { ItemPTR2e, ItemSystemPTR, PerkPTR2e } from "@item";
import { PerkManager } from "@module/apps/perk-manager/perk-manager.ts";
import { PerkDirectory } from "@module/apps/sidebar/perks-directory.ts";
import { ScenePTR2e } from "@module/canvas/scene.ts";
import { TokenDocumentPTR2e } from "@module/canvas/token/document.ts";
import { TokenPTR2e } from "@module/canvas/token/object.ts";
import { ArtMapCollection, ChangeModel, ClockDatabase, SkillsCollection, TraitsCollection } from "@data";
import TooltipsPTR2e from "@module/tooltips/tooltips.ts";
import { PTRCONFIG } from "@scripts/config/index.ts";
import { ImageResolver, sluggify } from "@utils";
import type EnJSON from "static/lang/en.json";
import ClockPanel from "@module/apps/clocks/clock-panel.ts";
import TokenPanel from "@module/apps/token-panel.ts";
import { remigrate } from "@system/remigrate.ts";
import { CompendiumBrowserSettings, CompendiumBrowserSources } from "@module/apps/compendium-browser/data.ts";
import { CompendiumBrowser } from "@module/apps/compendium-browser/index.ts";
import { TutorListSettings } from "@system/tutor-list/setting-model.ts";
import { TutorListApp } from "@module/apps/tutor-list.ts";
import GithubManager from "@module/apps/github.ts";
import { ExpTrackerSettings } from "@system/exp-tracker-model.ts";
import { type TypeEffectiveness } from "@scripts/config/effectiveness.ts";
import { GeneratorConfig, PerkWorkerConfig } from "@module/data/models/generator-config.ts";
import { PerkGeneratorResult } from "./worker/types.js";
import { PickableThing } from "@module/apps/pick-a-thing-prompt.ts";
import { SocketManagerPTR2e } from "@scripts/sockets/socket.ts";

interface GamePTR2e
  extends Game<
    ActorPTR2e<ActorSystemPTR2e, null>,
    Actors<ActorPTR2e<ActorSystemPTR2e, null>>,
    ChatMessage,
    Combat,
    ItemPTR2e<ItemSystemPTR, null>,
    Macro,
    Scene,
    User<ActorPTR2e<ActorSystemPTR2e, null>>
  > {
  ptr: {
    util: {
      sluggify: typeof sluggify;
      image: ImageResolver;
      github: typeof GithubManager
    };
    compendiumBrowser: CompendiumBrowser;
    data: {
      traits: TraitsCollection;
      skills: SkillsCollection;
      artMap: ArtMapCollection;
      afflictions: Map<string, StatusEffect>;
      tutorList: TutorListSettings;
    };
    perks: PerkManager;
    tooltips: TooltipsPTR2e;
    clocks: {
      db: typeof ClockDatabase;
      panel: ClockPanel;
    };
    tokenPanel: TokenPanel;
    tutorList: TutorListApp;
    system: {
      remigrate: typeof remigrate;
    }
    settings: {
      tokens: {
        autoscale: boolean;
      }
    }
    sockets: SocketManagerPTR2e;
  };
  workers: {
    get(name: string): {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      executeFunction<T>(fn: string, args?: any[]): Promise<[T]>;
    }
    get(name: "PerkWorker"): {
      executeFunction(fn: "initialized"): Promise<boolean>;
      executeFunction(fn: "initializePerks", args: [{perks: PerkPTR2e['_source'][]}]): Promise<void>;
      executeFunction(fn: "generate", args: [{
        actor: ActorPTR2e['_source'],
        options: string[],
        config: PerkWorkerConfig
      }]): Promise<PerkGeneratorResult[number]>;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      executeFunction<T>(fn: string, args?: any[]): Promise<T>;
    }
  }
}

type ConfiguredConfig = Config<
  AmbientLightDocument<ScenePTR2e | null>,
  ActiveEffect<ActorPTR2e | ItemPTR2e | null>,
  ActorPTR2e,
  ActorDelta<TokenDocumentPTR2e>,
  ChatLog,
  ChatMessage,
  CombatPTR2e,
  CombatantPTR2e<CombatPTR2e | null>,
  CombatTrackerPTR2e<CombatPTR2e | null>,
  CompendiumDirectory,
  Hotbar,
  ItemPTR2e,
  Macro,
  MeasuredTemplateDocument<ScenePTR2e | null>,
  TileDocument<ScenePTR2e | null>,
  TokenDocumentPTR2e,
  WallDocument<ScenePTR2e | null>,
  ScenePTR2e,
  User,
  EffectsCanvasGroup
>;

declare global {
  interface ConfigPTR2e extends ConfiguredConfig {
    PTR: typeof PTRCONFIG & {
      data: {
        types: string[]
      }
      options: Record<string, PickableThing[]>
    };
    ui: ConfiguredConfig["ui"] & {
      perksTab: new () => PerkDirectory;
    };
    Change: {
      documentClass: typeof ChangeModel;
      dataModels: Record<string, Partial<foundry.abstract.TypeDataModel>>;
    };
    RegionBehavior: {
      dataModels: Record<string, object>;
    };
  }

  const CONFIG: ConfigPTR2e;
  const canvas: Canvas<
    ScenePTR2e,
    AmbientLight<AmbientLightDocument<ScenePTR2e>>,
    MeasuredTemplate<MeasuredTemplateDocument<ScenePTR2e>>,
    TokenPTR2e<TokenDocumentPTR2e<ScenePTR2e>>,
    EffectsCanvasGroup
  >;

  interface ClientSettings {
    get(module: "ptr2e", key: "compendiumBrowserSources"): CompendiumBrowserSources
    get(module: "ptr2e", key: "compendiumBrowserPacks"): CompendiumBrowserSettings
    get(module: "ptr2e", key: "tutorListData"): TutorListSettings
    get(module: "ptr2e", key: "expTrackerData"): ExpTrackerSettings
    get(module: "ptr2e", key: "tokens.autoscale" | "preferences.expand-rolls" | "preferences.must-target"): boolean
    get(module: "ptr2e", key: "pokemonTypes"): TypeEffectiveness
    get(module: "ptr2e", key: "global-perk-configs"): GeneratorConfig['_source'][]
    get(module: "ptr2e", key: "blueprint.level" | "blueprint.nature" | "blueprint.perk"): string | null
    get(module: "ptr2e", key: "blueprint.gender"): "random" | "male" | "female" | "genderless" | null
    get(module: "ptr2e", key: "blueprint.shiny"): number;
    get(module: "ptr2e", key: "metagame.show-accuracy" | "metagame.show-damage" | "metagame.show-effect-rolls"): "full" | "result" | "allyOnlyResult" | "none"
    get(module: "ptr2e", key: "metagame.show-damage-taken"): "show" | "hide"
    set(module: "ptr2e", key: "expTrackerData", value: ExpTrackerSettings['_source']): ExpTrackerSettings
  }

  interface ClientSettingsMap {
    get(key: "ptr2e.pokemonTypes"): {default: TypeEffectiveness}
    get(key: "ptr2e.custom-art-map"): {type: foundry.data.fields.JSONField}
  }

  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace globalThis {
    let game: GamePTR2e;

    let fu: typeof foundry.utils;

    let ui: FoundryUI<
      ActorDirectory<ActorPTR2e<ActorSystemPTR2e, null>>,
      ItemDirectory<ItemPTR2e<ItemSystemPTR, null>>,
      ChatLog,
      CompendiumDirectory,
      CombatTracker<Combat | null>
    > & {
      perksTab: PerkDirectory;
    };

    function getTexture(src: string): PIXI.Texture | PIXI.Spritesheet | null;

    let actor: () => ActorPTR2e<ActorSystemPTR2e, TokenDocumentPTR2e<ScenePTR2e> | null> | null;

    let _maxZ: number;

    function saveDataToFile(data: unknown, filetype: string, filename: string): void;
    function readTextFromFile(file: File): Promise<string>;
  }

  const BUILD_MODE: "development" | "production";
  const EN_JSON: typeof EnJSON;
}