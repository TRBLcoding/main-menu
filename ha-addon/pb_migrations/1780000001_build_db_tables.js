/// <reference path="../pb_data/types.d.ts" />

migrate((app) => {
  const ensureField = (collection, field) => {
    const existing = collection.fields.getByName(field.name);
    if (!existing) {
      collection.fields.add(field);
      return field;
    }
    return existing;
  };

  // 1. FREEZER ITEMS
  let freezer;
  try {
    freezer = app.findCollectionByNameOrId("freezer_items");
  } catch {
    freezer = new Collection({ type: "base", name: "freezer_items" });
  }

  ensureField(freezer, new TextField({ name: "recipe_id" }));
  ensureField(freezer, new TextField({ name: "title", required: true }));
  ensureField(freezer, new NumberField({ name: "servings", min: 1 }));
  ensureField(freezer, new TextField({ name: "frozen_date" }));
  ensureField(freezer, new TextField({ name: "notes" }));
  ensureField(freezer, new FileField({ name: "image", maxSelect: 1, maxSize: 10485760 }));
  ensureField(freezer, new AutodateField({ name: "created", onCreate: true }));
  ensureField(freezer, new AutodateField({ name: "updated", onCreate: true, onUpdate: true }));

  app.save(freezer);

  // 2. PANTRY ITEMS
  let pantry;
  try {
    pantry = app.findCollectionByNameOrId("pantry_items");
  } catch {
    pantry = new Collection({ type: "base", name: "pantry_items" });
  }

  ensureField(pantry, new TextField({ name: "name", required: true }));
  ensureField(pantry, new TextField({ name: "category" }));
  ensureField(pantry, new TextField({ name: "status" }));
  ensureField(pantry, new TextField({ name: "quantity_note" }));
  ensureField(pantry, new AutodateField({ name: "created", onCreate: true }));
  ensureField(pantry, new AutodateField({ name: "updated", onCreate: true, onUpdate: true }));

  app.save(pantry);

  // 3. LOYALTY CARDS
  let loyalty;
  try {
    loyalty = app.findCollectionByNameOrId("loyalty_cards");
  } catch {
    loyalty = new Collection({ type: "base", name: "loyalty_cards" });
  }

  ensureField(loyalty, new TextField({ name: "store_name", required: true }));
  ensureField(loyalty, new TextField({ name: "card_code" }));
  ensureField(loyalty, new TextField({ name: "code_type" }));
  ensureField(loyalty, new TextField({ name: "color" }));
  ensureField(loyalty, new TextField({ name: "notes" }));
  ensureField(loyalty, new FileField({ name: "image", maxSelect: 1, maxSize: 10485760 }));
  ensureField(loyalty, new AutodateField({ name: "created", onCreate: true }));
  ensureField(loyalty, new AutodateField({ name: "updated", onCreate: true, onUpdate: true }));

  app.save(loyalty);
});