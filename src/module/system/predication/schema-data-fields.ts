import { Predicate, PredicateStatement, RawPredicate, StatementValidator } from "./predication.ts";

class PredicateStatementField extends foundry.data.fields.DataField<PredicateStatement, PredicateStatement, true, false, false> {
    /** A `PredicateStatement` is always required (not `undefined`) and never nullable */
    constructor(options: foundry.data.fields.DataFieldOptions<PredicateStatement, true, false, false> = {}) {
        super({
            ...options,
            required: true,
            nullable: false,
            validationError: "must be a recognized predication statement",
        });
    }

    protected override _validateType(value: unknown): boolean {
        return StatementValidator.isStatement(value);
    }

    /** No casting is available for a predicate statement */
    protected _cast(value: unknown): unknown {
        return value;
    }

    protected override _cleanType(value: PredicateStatement): PredicateStatement {
        return typeof value === "string" ? value.trim() : value;
    }
}

class PredicateField<
    TRequired extends boolean = true,
    TNullable extends boolean = false,
    THasInitial extends boolean = true,
> extends foundry.data.fields.ArrayField<PredicateStatementField, RawPredicate, Predicate, TRequired, TNullable, THasInitial> {
    constructor(options: foundry.data.fields.ArrayFieldOptions<RawPredicate, TRequired, TNullable, THasInitial> = {}) {
        super(new PredicateStatementField(), { label: "PTR2E.Effect.FIELDS.ChangePredicate.label", ...options });
    }

    override _toInput(config: NonNullable<Parameters<foundry.data.fields.DataField["toInput"]>[0]>): HTMLElement {
        const input = document.createElement("textarea");
        input.name = config.name;
        input.value = JSON.stringify(config.value ?? [], null, 2) ?? "[]";
        input.rows = 4;
        input.required = config.required ?? false;
        input.disabled = config.disabled ?? false;
        input.readOnly = config.readonly ?? false;
        if (config.placeholder) input.placeholder = config.placeholder;
        Object.assign(input.dataset, config.dataset);
        input.dataset.dtype = "JSON";
        return input;
    }

    protected override _cast(value: unknown): unknown {
        if (typeof value !== "string") return super._cast(value);
        if (!value.trim()) return [];
        const parsed: unknown = JSON.parse(value);
        if (!Array.isArray(parsed)) throw new Error("must be a JSON array of predicate statements");
        return parsed;
    }

    /** Construct a `Predicate` from the initialized `PredicateStatement[]` */
    override initialize(
        value: RawPredicate,
        model: ConstructorOf<foundry.abstract.DataModel>,
        options?: foundry.data.fields.ArrayFieldOptions<RawPredicate, TRequired, TNullable, THasInitial>,
    ): foundry.data.fields.MaybeSchemaProp<Predicate, TRequired, TNullable, THasInitial>;
    override initialize(
        value: RawPredicate,
        model: ConstructorOf<foundry.abstract.DataModel>,
        options: foundry.data.fields.ArrayFieldOptions<RawPredicate, TRequired, TNullable, THasInitial>,
    ): Predicate | null | undefined {
        const statements = super.initialize(value, model, options);
        return Array.isArray(statements) ? new Predicate(...fu.deepClone(statements)) : statements;
    }
}

export { PredicateField }