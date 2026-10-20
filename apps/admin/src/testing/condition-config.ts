import type { Template, VisitConfig } from "@sfa/config";

/**
 * A template with every question type for condition editor tests: a single block, a per_product
 * block and another single block after it (RFC-2 example, slice 2 S2-4).
 */
export const conditionTemplate = (): Template => ({
  key: "standard_visit",
  title: "Standard visit",
  blocks: [
    {
      key: "general",
      title: "General",
      required: true,
      repeat: { mode: "single" },
      questions: [
        { key: "promo_present", type: "boolean", label: "Promo present?", required: true },
        {
          key: "store_type",
          type: "select",
          label: "Store type",
          required: false,
          options: [
            { key: "super", label: "Super" },
            { key: "hyper", label: "Hyper" },
          ],
        },
        {
          key: "displays",
          type: "multiselect",
          label: "Displays",
          required: false,
          options: [
            { key: "gondola", label: "Gondola end" },
            { key: "pallet", label: "Pallet" },
          ],
        },
        {
          key: "shelf_photo",
          type: "photo",
          label: "Shelf photo",
          required: false,
          min_count: 1,
          max_count: 3,
        },
      ],
    },
    {
      key: "availability",
      title: "Availability",
      required: true,
      repeat: { mode: "per_product", product_list: "core" },
      questions: [
        { key: "on_shelf", type: "boolean", label: "On shelf?", required: true },
        { key: "shelf_price", type: "money", label: "Price", required: false },
      ],
    },
    {
      key: "promo",
      title: "Promo",
      required: false,
      repeat: { mode: "single" },
      questions: [
        { key: "promo_period", type: "daterange", label: "Promo period", required: false },
        { key: "promo_start", type: "date", label: "Promo start", required: false },
        { key: "facings", type: "number", label: "Facings", required: false },
        { key: "comment", type: "text", label: "Comment", required: false },
        { key: "anything_else", type: "boolean", label: "Anything else?", required: false },
      ],
    },
  ],
});

export const conditionConfig = (template: Template = conditionTemplate()): VisitConfig => ({
  schema_version: 1,
  config_version: 1,
  published_at: "2026-10-20T10:00:00Z",
  currency: "PLN",
  templates: [template],
});
