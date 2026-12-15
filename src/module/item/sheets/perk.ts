import { ItemPTR2e, ItemSystemPTR, PerkPTR2e, SpeciesPTR2e } from "@item";
import { default as ItemSheetPTR2e } from "./base.ts";
import { sluggify } from "@utils";
import { DocumentSheetConfiguration } from "./document.ts";

export default class PerkSheet extends ItemSheetPTR2e<PerkPTR2e["system"]> {
  static override DEFAULT_OPTIONS = {
    classes: ["ability-sheet"],
    actions: {
      "add-node": async function (this: PerkSheet, event: MouseEvent) {
        event.preventDefault();
        const nodes = this.document.system.toObject().nodes as Required<DeepPartial<PerkPTR2e['system']['nodes']>>
        nodes.push(this.document.system.variant === "tiered" ? {
          tier: {
            rank: nodes.length + 1,
            uuid: ""
          }
        } : {});
        await this.document.update({ "system.nodes": nodes });
      },
      "delete-node": async function (this: PerkSheet, event: MouseEvent) {
        event.preventDefault();
        const index = Number((event.target as HTMLElement)?.dataset?.index);
        if (isNaN(index)) return;
        const nodes = this.document.system.toObject().nodes;
        nodes.splice(index, 1);
        await this.document.update({ "system.nodes": nodes });
      },
      "delete-web": async function (this: PerkSheet, event: MouseEvent) {
        event.preventDefault();
        const uuid = (event.target as HTMLElement).parentElement?.dataset?.key;
        if (!uuid || !this.document.system.webs.has(uuid)) return;
        const webs = this.document.system.toObject().webs;
        webs.splice(webs.indexOf(uuid), 1);
        await this.document.update({ "system.webs": webs });
      }
    },
  };

  static override readonly overviewTemplate = "systems/ptr2e/templates/items/perk/perk-overview.hbs";
  static override readonly detailsTemplate = "systems/ptr2e/templates/items/perk/perk-details.hbs";
  override noActions = false;

  override async _prepareContext() {
    const regionUuid = this.document.system.regionUuid;
    const region = regionUuid ? await fu.fromUuid<ItemPTR2e>(regionUuid) : null;
    return {
      ...(await super._prepareContext()),
      prerequisites: this.document.system.getPredicateStrings(),
      debug: game.user.isGM && !!game.settings.get("ptr2e", "dev-mode"),
      regionItemName: region?.type === "region" ? region.name : null,
      regionActions: Array.from(this.document.system.actions.values())
        .filter((action) => action.type !== "passive" && !action.ephemeralVariant)
        .map((action) => ({ slug: action.slug, name: action.name })),
    }
  }

  override _attachPartListeners(
    partId: string,
    htmlElement: HTMLElement,
    options: DocumentSheetConfiguration<PerkPTR2e>,
  ): void {
    super._attachPartListeners(partId, htmlElement, options);
    if (partId !== "details") return;

    htmlElement.querySelector<HTMLButtonElement>("[data-action='select-region-item']")?.addEventListener("click", async () => {
      await this._selectRegionItem();
    });
    htmlElement.querySelector<HTMLButtonElement>("[data-action='clear-region-item']")?.addEventListener("click", async () => {
      await this.document.update({
        "system.regionUuid": null,
        "system.regionMode": null,
        "system.regionActionSlug": null,
      });
    });
  }

  private async _selectRegionItem(): Promise<void> {
    if (!this.document.isOwner) return;

    const pack = game.packs.get("ptr2e.core-scene-regions");
    const regions = (await pack?.getDocuments() ?? []).filter(
      (item): item is ItemPTR2e<ItemSystemPTR, null> => item instanceof ItemPTR2e && item.type === "region",
    );
    if (!regions.length) {
      ui.notifications.warn("No Region items are available in the Scene Regions compendium.");
      return;
    }

    const currentUuid = this.document.system.regionUuid;
    const options = regions.map((region) =>
      `<option value="${Handlebars.escapeExpression(region.uuid)}"${region.uuid === currentUuid ? " selected" : ""}>${Handlebars.escapeExpression(region.name)}</option>`,
    ).join("");
    const selectedUuid = await foundry.applications.api.DialogV2.prompt<string>({
      window: { title: "Select Scene Region" },
      content: `<div class="form-group"><label for="perk-region-source">Scene Region</label><select id="perk-region-source" name="perk-region-source">${options}</select></div>`,
      ok: {
        action: "store",
        label: "Use Region",
        callback: (_event, _button, dialog) =>
          dialog?.element?.querySelector<HTMLSelectElement>("select[name='perk-region-source']")?.value ?? "",
      },
    });
    if (!selectedUuid) return;
    await this.document.update({ "system.regionUuid": selectedUuid });
  }

  override async _onDropItem(event: DragEvent, data: object) {
    const item = await ItemPTR2e.fromDropData(data as DropCanvasData);
    if (!item || !["species", "ptr2e-digimon-expansion.digimonSpecies"].includes(item.type)) return super._onDropItem(event, data);

    if (this.document.system.webs.has(item.uuid)) return;

    const species = await fu.fromUuid<SpeciesPTR2e>(item.uuid);
    if (!species) return;

    const uuid = species.system.evolutions?.uuid ?? item.uuid;
    if (this.document.system.webs.has(uuid)) return;

    const webs = this.document.system.toObject().webs;
    webs.push(uuid);
    return void await this.document.update({ "system.webs": webs });
  }

  static override PARTS: Record<string, foundry.applications.api.HandlebarsTemplatePart> =
    fu.mergeObject(super.PARTS, {
      overview: {
        template: PerkSheet.overviewTemplate,
      },
      details: {
        template: PerkSheet.detailsTemplate,
      },
    }, { inplace: false });

  override _prepareSubmitData(
    _event: SubmitEvent,
    _form: HTMLFormElement,
    formData: FormDataExtended
  ) {
    const data = fu.expandObject(formData.object) as {
      [key: string]: unknown;
      system?: {
        prerequisites?: string | [];
        autoUnlock?: string | []
      }
    }

    if (data?.system?.prerequisites) {
      const prereqs = data.system.prerequisites;
      if (typeof prereqs === "string") {
        if (prereqs.trim() === "") delete data.system.prerequisites;
        else {
          try {
            data.system.prerequisites = JSON.parse(prereqs);
          } catch (error) {
            if (error instanceof Error) {
              ui.notifications.error(
                game.i18n.format("PTR2E.EffectSheet.ChangeEditor.Errors.ChangeSyntax", { message: error.message }),
              );
              throw error; // prevent update, to give the user a chance to correct, and prevent bad data
            }
          }
        }
      } else data.system.prerequisites = [];

      const autoUnlock = data.system.autoUnlock;
      if (typeof autoUnlock === "string") {
        if (autoUnlock.trim() === "") delete data.system.autoUnlock;
        else {
          try {
            data.system.autoUnlock = JSON.parse(autoUnlock);
          } catch (error) {
            if (error instanceof Error) {
              ui.notifications.error(
                game.i18n.format("PTR2E.EffectSheet.ChangeEditor.Errors.ChangeSyntax", { message: error.message }),
              );
              throw error; // prevent update, to give the user a chance to correct, and prevent bad data
            }
          }
        }
      } else data.system.autoUnlock = [];
    }

    if (
      "system" in data &&
      data.system &&
      typeof data.system === "object" &&
      "traits" in data.system &&
      Array.isArray(data.system.traits)
    ) {
      // Traits are stored as an array of objects, but we only need the values
      data.system.traits = data.system.traits.filter(t => !t.virtual).map((trait: { value: string }) =>
        sluggify(trait.value)
      );
    }

    return data;
  }
}