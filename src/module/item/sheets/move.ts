import { ItemPTR2e, ItemSystemPTR, MovePTR2e } from "@item";
import { Tab, DocumentSheetConfiguration } from "./document.ts";
import { default as ItemSheetPTR2e } from "./base.ts";

export default class MoveSheet extends ItemSheetPTR2e<MovePTR2e["system"]> {
  static override DEFAULT_OPTIONS = {
    classes: ["move-sheet"],
  };

  static override readonly overviewTemplate =
    "systems/ptr2e/templates/items/move/move-overview.hbs";
  static override readonly detailsTemplate =
    "systems/ptr2e/templates/items/move/move-details.hbs";
  override noActions = false;

  static override PARTS: Record<string, foundry.applications.api.HandlebarsTemplatePart> =
    fu.mergeObject(
      super.PARTS,
      {
        overview: {
          template: MoveSheet.overviewTemplate,
        },
        details: {
          template: MoveSheet.detailsTemplate,
        },
        // attack: {
        //     id: "attack",
        //     template: "systems/ptr2e/templates/items/move/move-attack.hbs",
        //     scrollable: [".scroll"],
        //     forms: {
        //         "#attack": {
        //             handler: this._submitAttack,
        //             closeOnSubmit: false,
        //             submitOnChange: true,
        //         },
        //     },
        // },
      },
      { inplace: false }
    );

  override tabs: Record<string, Tab> = {
    overview: {
      id: "overview",
      group: "sheet",
      icon: "fa-solid fa-house",
      label: "PTR2E.ItemSheet.Tabs.overview.label",
    },
    details: {
      id: "details",
      group: "sheet",
      icon: "fa-solid fa-cogs",
      label: "PTR2E.ItemSheet.Tabs.details.label",
    },
    // attack: {
    //     id: "attack",
    //     group: "sheet",
    //     icon: "fa-solid fa-bullseye",
    //     label: "PTR2E.ItemSheet.Tabs.attack.label",
    // },
    actions: {
      id: "actions",
      group: "sheet",
      icon: "fa-solid fa-bullseye",
      label: "PTR2E.ItemSheet.Tabs.actions.label",
    },
    effects: {
      id: "effects",
      group: "sheet",
      icon: "fa-solid fa-star",
      label: "PTR2E.ItemSheet.Tabs.effects.label",
    },
  };

  override changeTab(
    tab: string,
    group: string,
    {
      event,
      navElement,
      force = false,
      updatePosition = true,
    }: { event?: Event; navElement?: HTMLElement; force: boolean; updatePosition: boolean } = {
        force: false,
        updatePosition: true,
      }
  ): void {
    super.changeTab(tab, group, { event, navElement, force, updatePosition });
    if (!updatePosition) return;

    if (tab === "attack") {
      this.setPosition({ height: 700 });
    } else {
      this.setPosition({ height: 500 });
    }
  }

  override async _prepareContext() {
    const attack = this.document.system.attack;
    const regionUuid = this.document.system.regionUuid;
    const regionItem = regionUuid ? await fu.fromUuid<ItemPTR2e>(regionUuid) : null;

    return {
      ...(await super._prepareContext()),
      attack: {
        attack: attack,
        source: attack?._source,
        fields: attack?.schema.fields,
        enrichedDescription: await foundry.applications.ux.TextEditor.enrichHTML(attack?.description ?? null),
      },
      regionItemName: regionItem?.type === "region" ? regionItem.name : null,
    };
  }

  override _attachPartListeners(
    partId: string,
    htmlElement: HTMLElement,
    options: DocumentSheetConfiguration<MovePTR2e>,
  ): void {
    super._attachPartListeners(partId, htmlElement, options);
    if (partId !== "details") return;

    htmlElement.querySelector<HTMLButtonElement>("[data-action='select-region-item']")?.addEventListener("click", async () => {
      await this._selectRegionItem();
    });
    htmlElement.querySelector<HTMLButtonElement>("[data-action='clear-region-item']")?.addEventListener("click", async () => {
      await this.document.update({ "system.regionUuid": null });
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
      content: `<div class="form-group"><label for="move-region-source">Scene Region</label><select id="move-region-source" name="move-region-source">${options}</select></div>`,
      ok: {
        action: "store",
        label: "Use Region",
        callback: (_event, _button, dialog) =>
          dialog?.element?.querySelector<HTMLSelectElement>("select[name='move-region-source']")?.value ?? "",
      },
    });
    if (!selectedUuid) return;
    await this.document.update({ "system.regionUuid": selectedUuid });
  }

  // static async _submitAttack(
  //     this: MoveSheet,
  //     _event: SubmitEvent | Event,
  //     _form: HTMLFormElement,
  //     formData: FormDataExtended
  // ) {
  //     const actions = fu.duplicate(this.document.system._source.actions);
  //     const attackIndex = actions.findIndex((action) => action.type === "attack");
  //     if (attackIndex === -1) return;

  //     const expanded = fu.expandObject(formData.object) as AttackPTR2e["_source"];
  //     actions[attackIndex] = fu.mergeObject(actions[attackIndex], expanded, { inplace: false });
  //     actions[attackIndex].slug = sluggify(actions[attackIndex].name);
  //     await this.document.update({ "system.actions": actions });
  // }
}
