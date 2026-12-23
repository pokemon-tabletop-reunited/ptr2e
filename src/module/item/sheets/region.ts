import { RegionPTR2e } from "@item";
import { ScenePTR2e } from "@module/canvas/scene.ts";
import ItemSheetPTR2e from "./base.ts";
import { DocumentSheetConfiguration, Tab } from "./document.ts";

interface RegionDocumentLike {
  documentName: "Region";
  name: string;
  uuid: string;
  toObject(): Record<string, unknown>;
}

interface SceneWithRegions extends ScenePTR2e {
  regions?: {
    contents: RegionDocumentLike[];
  };
}

export default class RegionSheet extends ItemSheetPTR2e<RegionPTR2e["system"]> {
  static override DEFAULT_OPTIONS = {
    classes: ["region-sheet"],
  };

  static override readonly overviewTemplate = "systems/ptr2e/templates/items/region/region-overview.hbs";
  static override readonly detailsTemplate = "systems/ptr2e/templates/items/region/region-details.hbs";

  static override PARTS: Record<string, foundry.applications.api.HandlebarsTemplatePart> =
    (() => {
      const parts = fu.mergeObject(super.PARTS, {
        overview: { template: RegionSheet.overviewTemplate },
        details: { template: RegionSheet.detailsTemplate },
      }, { inplace: false });
      delete parts.actions;
      delete parts.effects;
      return parts;
    })();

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
  };

  override async _prepareContext() {
    const context = await super._prepareContext();
    const regionName = this.document.system.region.name;
    return {
      ...context,
      regionJSON: JSON.stringify(this.document.system.region, null, 2),
      regionName: typeof regionName === "string" ? regionName : "",
    };
  }

  override _attachPartListeners(
    partId: string,
    htmlElement: HTMLElement,
    options: DocumentSheetConfiguration<RegionPTR2e>,
  ): void {
    super._attachPartListeners(partId, htmlElement, options);
    if (partId !== "details") return;

    htmlElement.querySelector<HTMLButtonElement>("[data-action='select-region']")?.addEventListener("click", async () => {
      await this._selectSceneRegion();
    });
  }

  private async _selectSceneRegion(): Promise<void> {
    if (!this.document.isOwner) return;

    const regions = (game.scenes.contents as SceneWithRegions[]).flatMap((scene) =>
      (scene.regions?.contents ?? []).map((region) => ({
        region,
        label: `${scene.name} / ${region.name}`,
      })),
    );
    if (!regions.length) {
      ui.notifications.warn("No scene regions are available to select.");
      return;
    }

    const options = regions.map(({ region, label }) =>
      `<option value="${Handlebars.escapeExpression(region.uuid)}">${Handlebars.escapeExpression(label)}</option>`,
    ).join("");
    const selectedUuid = await foundry.applications.api.DialogV2.prompt<string>({
      window: { title: "Select Scene Region" },
      content: `<div class="form-group"><label for="region-source">Scene Region</label><select id="region-source" name="region-source">${options}</select></div>`,
      ok: {
        action: "store",
        label: "Store Region",
        callback: (_event, _button, dialog) =>
          dialog?.element?.querySelector<HTMLSelectElement>("select[name='region-source']")?.value ?? "",
      },
    });
    if (typeof selectedUuid !== "string" || !selectedUuid) return;

    const selected = regions.find(({ region }) => region.uuid === selectedUuid)?.region;
    if (!selected) {
      ui.notifications.error("The selected scene region could not be found.");
      return;
    }

    await this.document.update({ "system.region": selected.toObject() });
    ui.notifications.info(`Stored scene region "${selected.name}".`);
  }

  override async _onDrop(event: DragEvent): Promise<void> {
    const data = foundry.applications.ux.TextEditor.getDragEventData<{
      type: string;
      uuid?: string;
    }>(event);

    if (data.type !== "Region") return super._onDrop(event);
    event.preventDefault();

    if (!this.document.isOwner) return;
    if (Hooks.call("dropItemSheetData", this.document, data, event) === false) return;
    if (!data.uuid) {
      ui.notifications.warn("Could not resolve the dropped scene region.");
      return;
    }

    const region = await fromUuid(data.uuid);
    if (!region || region.documentName !== "Region") {
      ui.notifications.warn("The dropped document is not a scene region.");
      return;
    }

    await this.document.update({ "system.region": region.toObject() });
    ui.notifications.info(`Stored scene region "${region.name}".`);
  }
}
