import { ItemPTR2e } from "@item";
import { HasDescription, HasMigrations, HasPublication, HasSlug, HasTraits } from "@module/data/index.ts";
import { BaseItemSourcePTR2e, ItemSystemSource } from "./system.ts";
import { DescriptionSchema } from "@module/data/mixins/has-description.ts";
import { MigrationSchema } from "@module/data/mixins/has-migrations.ts";
import { PublicationSchema } from "@module/data/mixins/has-publication.ts";
import { SlugSchema } from "@module/data/mixins/has-slug.ts";
import { TraitsSchema } from "@module/data/mixins/has-traits.ts";

const RegionExtension = HasMigrations(
  HasPublication(HasTraits(HasDescription(HasSlug(foundry.abstract.TypeDataModel)))),
);

export default abstract class RegionSystem extends RegionExtension {
  declare parent: ItemPTR2e<RegionSystem>;

  static override defineSchema(): RegionSystemSchema {
    const fields = foundry.data.fields;
    return {
      ...super.defineSchema() as RegionSystemSchemaExtension,
      region: new fields.ObjectField({ required: true, nullable: false, initial: {} }),
    };
  }
}

export default interface RegionSystem extends ModelPropsFromSchema<RegionSystemSchema> {
  region: Record<string, unknown>;
  _source: SourceFromSchema<RegionSystemSchema>;
}

interface RegionSystemSchema extends foundry.data.fields.DataSchema, RegionSystemSchemaExtension {
  region: foundry.data.fields.ObjectField<Record<string, unknown>, Record<string, unknown>, true, false, true>;
}

type RegionSystemSchemaExtension = SlugSchema & DescriptionSchema & TraitsSchema & PublicationSchema & MigrationSchema;

interface RegionSystemSource extends Omit<ItemSystemSource, "actions"> {
  region: Record<string, unknown>;
}

export type RegionSource = BaseItemSourcePTR2e<"region", RegionSystemSource>;
