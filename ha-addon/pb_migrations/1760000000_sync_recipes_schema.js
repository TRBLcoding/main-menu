/// <reference path="../pb_data/types.d.ts" />

migrate((app) => {
  const getOrCreateCollection = (name) => {
    try {
      return app.findCollectionByNameOrId(name);
    } catch {
      return new BaseCollection(name);
    }
  };

  const ensureField = (collection, field) => {
    const existing = collection.fields.getByName(field.name);
    if (!existing) {
      collection.fields.add(field);
      return field;
    }
    return existing;
  };

  const ensureTimestamps = (collection) => {
    ensureField(collection, new AutodateField({ name: "created", onCreate: true }));
    ensureField(
      collection,
      new AutodateField({ name: "updated", onCreate: true, onUpdate: true })
    );
  };

  // 1. RECIPES
  const recipes = getOrCreateCollection("recipes");
  ensureField(recipes, new TextField({ name: "title", required: true }));
  ensureField(recipes, new TextField({ name: "summary" }));
  ensureField(recipes, new TextField({ name: "category" }));
  ensureField(recipes, new NumberField({ name: "rating", min: 0, max: 5 }));
  ensureField(recipes, new BoolField({ name: "made" }));
  ensureField(recipes, new TextField({ name: "notes" }));
  ensureField(recipes, new NumberField({ name: "prep_time_minutes" }));
  ensureField(recipes, new NumberField({ name: "cook_time_minutes" }));
  ensureField(recipes, new NumberField({ name: "servings" }));
  ensureField(recipes, new JSONField({ name: "ingredients" }));
  ensureField(recipes, new JSONField({ name: "instructions" }));
  ensureField(recipes, new JSONField({ name: "tags" }));

  const recipeImageField = ensureField(
    recipes,
    new FileField({ name: "image", maxSelect: 10, maxSize: 10485760 })
  );
  recipeImageField.maxSelect = 10;
  ensureTimestamps(recipes);
  app.save(recipes);

  // 2. FREEZER ITEMS ("In diepvries")
  const freezerItems = getOrCreateCollection("freezer_items");
  ensureField(freezerItems, new TextField({ name: "recipe_id" }));
  ensureField(freezerItems, new TextField({ name: "title", required: true }));
  ensureField(freezerItems, new NumberField({ name: "servings", min: 1 }));
  ensureField(freezerItems, new TextField({ name: "frozen_date" }));
  ensureField(freezerItems, new TextField({ name: "notes" }));
  ensureField(
    freezerItems,
    new FileField({ name: "image", maxSelect: 1, maxSize: 10485760 })
  );
  ensureTimestamps(freezerItems);
  app.save(freezerItems);

  // 3. PANTRY ITEMS ("Keukenkast")
  const pantryItems = getOrCreateCollection("pantry_items");
  ensureField(pantryItems, new TextField({ name: "name", required: true }));
  ensureField(pantryItems, new TextField({ name: "category" }));
  ensureField(pantryItems, new TextField({ name: "status" }));
  ensureField(pantryItems, new TextField({ name: "quantity_note" }));
  ensureTimestamps(pantryItems);
  app.save(pantryItems);

  // 4. LOYALTY CARDS ("Klantenkaarten")
  const loyaltyCards = getOrCreateCollection("loyalty_cards");
  ensureField(loyaltyCards, new TextField({ name: "store_name", required: true }));
  ensureField(loyaltyCards, new TextField({ name: "card_code" }));
  ensureField(loyaltyCards, new TextField({ name: "code_type" })); // 'barcode' of 'qr'
  ensureField(loyaltyCards, new TextField({ name: "color" }));
  ensureField(loyaltyCards, new TextField({ name: "notes" }));
  ensureField(
    loyaltyCards,
    new FileField({ name: "image", maxSelect: 1, maxSize: 10485760 })
  );
  ensureTimestamps(loyaltyCards);
  app.save(loyaltyCards);
});