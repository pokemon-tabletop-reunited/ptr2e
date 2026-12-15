import { AbilityPTR2e, ItemPTR2e, ItemSystemPTR } from "@item";
import { default as ItemSheetPTR2e } from "./base.ts";
import { DocumentSheetConfiguration } from "./document.ts";

export default class AbilitySheet extends ItemSheetPTR2e<AbilityPTR2e["system"]> {
  static override DEFAULT_OPTIONS =
    {
      classes: ["ability-sheet"],
    }

  static override readonly overviewTemplate = "systems/ptr2e/templates/items/ability/ability-overview.hbs";
  static override readonly detailsTemplate = "systems/ptr2e/templates/items/ability/ability-details.hbs";
  override noActions = false;

  static override PARTS: Record<string, foundry.applications.api.HandlebarsTemplatePart> =
    fu.mergeObject(super.PARTS, {
      overview: {
        template: AbilitySheet.overviewTemplate,
      },
      details: {
        template: AbilitySheet.detailsTemplate,
      },
    }, { inplace: false });

  override async _prepareContext() {
    const regionUuid = this.document.system.regionUuid;
    const region = regionUuid ? await fu.fromUuid<ItemPTR2e>(regionUuid) : null;
    return {
      ...(await super._prepareContext()),
      regionItemName: region?.type === "region" ? region.name : null,
      regionActions: Array.from(this.document.system.actions.values())
        .filter((action) => action.type !== "passive" && !action.ephemeralVariant)
        .map((action) => ({ slug: action.slug, name: action.name })),
    };
  }

  override _attachPartListeners(
    partId: string,
    htmlElement: HTMLElement,
    options: DocumentSheetConfiguration<AbilityPTR2e>,
  ): void {
    super._attachPartListeners(partId, htmlElement, options);
    if (partId !== "details") return;

    htmlElement.querySelector<HTMLButtonElement>("[data-action='select-region-item']")?.addEventListener("click", async () => {
      await this._selectRegionItem();
    });
    htmlElement.querySelector<HTMLButtonElement>("[data-action='clear-region-item']")?.addEventListener("click", async () => {
      await this.document.update({
        "system.regionUuid": null,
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
      content: `<div class="form-group"><label for="ability-region-source">Scene Region</label><select id="ability-region-source" name="ability-region-source">${options}</select></div>`,
      ok: {
        action: "store",
        label: "Use Region",
        callback: (_event, _button, dialog) =>
          dialog?.element?.querySelector<HTMLSelectElement>("select[name='ability-region-source']")?.value ?? "",
      },
    });
    if (!selectedUuid) return;
    await this.document.update({ "system.regionUuid": selectedUuid });
  }
}