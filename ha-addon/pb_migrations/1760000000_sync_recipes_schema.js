/// <reference path="../pb_data/types.d.ts" />

migrate((app) => {
  let collection;
  try {
    collection = app.findCollectionByNameOrId("recipes");
  } catch {
    collection = new BaseCollection("recipes");
  }

  const ensureField = (field) => {
    const existing = collection.fields.getByName(field.name);
    if (!existing) {
      collection.fields.add(field);
      return field;
    }
    return existing;
  };

  ensureField(new TextField({ name: "title", required: true }));
  ensureField(new TextField({ name: "summary" }));
  ensureField(new TextField({ name: "category" }));
  ensureField(new NumberField({ name: "rating", min: 0, max: 5 }));
  ensureField(new BoolField({ name: "made" }));
  ensureField(new TextField({ name: "notes" }));
  ensureField(new NumberField({ name: "prep_time_minutes" }));
  ensureField(new NumberField({ name: "cook_time_minutes" }));
  ensureField(new NumberField({ name: "servings" }));
  ensureField(new JSONField({ name: "ingredients" }));
  ensureField(new JSONField({ name: "instructions" }));
  ensureField(new JSONField({ name: "tags" }));

  // Ensure image field exists and supports up to 10 photos per recipe
  const imageField = ensureField(
    new FileField({ name: "image", maxSelect: 10, maxSize: 10485760 })
  );
  imageField.maxSelect = 10;

  app.save(collection);
});