// GENERATED CODE - DO NOT MODIFY BY HAND
// Source: contracts/shelf-recognition.schema.json. Regenerate: pnpm --filter @sfa/config generate

/**
 * Shelf recognition (RFC-6, ADR-0113): what the worker sends a recognition provider, what the provider answers and what is stored as the result of a question in a visit; code checks each against its own $defs entry.
 */
export type ShelfRecognitionContract =
  RecognitionRequest | RecognitionResponse | ShelfRecognitionResult;
export type BrandName = string;
export type Facings = number;
/**
 * Why a photo is unusable or counted with doubt: shelf cut off, blurry, glare, products hidden, not a shelf, other.
 */
export type ProviderPhotoIssue =
  "cropped" | "blurry" | "glare" | "obstructed" | "not_shelf" | "other";
/**
 * Issues of the provider and of the worker: not uploaded in time, no file in storage, over the 10 photos of a request.
 */
export type PhotoIssue = ProviderPhotoIssue | ("not_uploaded" | "file_missing" | "not_sent");

/**
 * One question in a visit: all its photos in one request, with the brands to count (RFC-6 «Метрика», ADR-0113 п. 2). The image bytes go next to the request, in the form the provider takes them.
 */
export interface RecognitionRequest {
  /**
   * Id of the result row: the same request is never billed twice by a provider that takes an idempotency key.
   */
  request_id: string;
  /**
   * Category of the shelf from the rule; null — any category.
   */
  category: string | null;
  /**
   * Brands of the project's SKU catalogue in the category.
   *
   * @maxItems 200
   */
  own_brands: BrandName[];
  /**
   * Competitors the client wants to see separately; any other brand is «other».
   *
   * @maxItems 50
   */
  competitor_brands: BrandName[];
  /**
   * Sections of one shelf, in the order they were taken: 1 to 10 (`MAX_REQUEST_PHOTOS`; not as minItems/maxItems, which would type the array as tuples).
   */
  photos: RequestPhoto[];
}
export interface RequestPhoto {
  photo_id: string;
  content_type: "image/jpeg";
}
/**
 * What a provider answers for one request. The worker checks it against this schema, then matches the brands to the request itself (ADR-0113 п. 3).
 */
export interface RecognitionResponse {
  /**
   * ok — every photo counted; partial — some photos unusable, counted by the others; bad_photo — none usable.
   */
  status: "ok" | "partial" | "bad_photo";
  /**
   * Facings by brand, as the provider names them.
   *
   * @maxItems 300
   */
  brands: {
    brand: BrandName;
    facings: Facings;
  }[];
  /**
   * Facings of the category the provider could not name.
   */
  other_facings: number;
  /**
   * Usability of the photos of the request; a photo it leaves out counts as usable.
   */
  photos: {
    photo_id: string;
    usable: boolean;
    issues: ProviderPhotoIssue[];
  }[];
  /**
   * Model or engine version that counted, kept with every result.
   */
  model: string;
  /**
   * Version of the prompt or the provider's settings, when it has one.
   */
  prompt_version?: string;
}
/**
 * Stored result of a question in a visit (`shelf_recognition.result`): every own and competitor brand of the request, also with no facings, and «other».
 */
export interface ShelfRecognitionResult {
  brands: {
    /**
     * Spelling of the request (the SKU catalogue or the rule), not of the provider.
     */
    brand: string;
    kind: "own" | "competitor";
    facings: Facings;
  }[];
  /**
   * Facings of brands outside the request and of unnamed products.
   */
  other_facings: number;
  /**
   * All facings of the category on all photos: the brands and «other».
   */
  total_facings: number;
  /**
   * Every photo of the question in the visit, also those not sent.
   */
  photos: {
    photo_id: string;
    usable: boolean;
    issues: PhotoIssue[];
  }[];
}

/** The shelf recognition JSON Schema, verbatim. */
export const shelfRecognitionJsonSchema = {
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://sfa.octomatica.io/contracts/shelf-recognition.schema.json",
  "title": "ShelfRecognitionContract",
  "description": "Shelf recognition (RFC-6, ADR-0113): what the worker sends a recognition provider, what the provider answers and what is stored as the result of a question in a visit; code checks each against its own $defs entry.",
  "anyOf": [
    {
      "$ref": "#/$defs/RecognitionRequest"
    },
    {
      "$ref": "#/$defs/RecognitionResponse"
    },
    {
      "$ref": "#/$defs/ShelfRecognitionResult"
    }
  ],
  "$defs": {
    "RecognitionRequest": {
      "description": "One question in a visit: all its photos in one request, with the brands to count (RFC-6 «Метрика», ADR-0113 п. 2). The image bytes go next to the request, in the form the provider takes them.",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "request_id",
        "category",
        "own_brands",
        "competitor_brands",
        "photos"
      ],
      "properties": {
        "request_id": {
          "description": "Id of the result row: the same request is never billed twice by a provider that takes an idempotency key.",
          "type": "string",
          "format": "uuid"
        },
        "category": {
          "description": "Category of the shelf from the rule; null — any category.",
          "type": [
            "string",
            "null"
          ],
          "minLength": 1,
          "maxLength": 200
        },
        "own_brands": {
          "description": "Brands of the project's SKU catalogue in the category.",
          "type": "array",
          "maxItems": 200,
          "items": {
            "$ref": "#/$defs/BrandName"
          }
        },
        "competitor_brands": {
          "description": "Competitors the client wants to see separately; any other brand is «other».",
          "type": "array",
          "maxItems": 50,
          "items": {
            "$ref": "#/$defs/BrandName"
          }
        },
        "photos": {
          "description": "Sections of one shelf, in the order they were taken: 1 to 10 (`MAX_REQUEST_PHOTOS`; not as minItems/maxItems, which would type the array as tuples).",
          "type": "array",
          "items": {
            "$ref": "#/$defs/RequestPhoto"
          }
        }
      }
    },
    "RecognitionResponse": {
      "description": "What a provider answers for one request. The worker checks it against this schema, then matches the brands to the request itself (ADR-0113 п. 3).",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "status",
        "brands",
        "other_facings",
        "photos",
        "model"
      ],
      "properties": {
        "status": {
          "description": "ok — every photo counted; partial — some photos unusable, counted by the others; bad_photo — none usable.",
          "enum": [
            "ok",
            "partial",
            "bad_photo"
          ]
        },
        "brands": {
          "description": "Facings by brand, as the provider names them.",
          "type": "array",
          "maxItems": 300,
          "items": {
            "type": "object",
            "additionalProperties": false,
            "required": [
              "brand",
              "facings"
            ],
            "properties": {
              "brand": {
                "$ref": "#/$defs/BrandName"
              },
              "facings": {
                "$ref": "#/$defs/Facings"
              }
            }
          }
        },
        "other_facings": {
          "description": "Facings of the category the provider could not name.",
          "$ref": "#/$defs/Facings"
        },
        "photos": {
          "description": "Usability of the photos of the request; a photo it leaves out counts as usable.",
          "type": "array",
          "items": {
            "type": "object",
            "additionalProperties": false,
            "required": [
              "photo_id",
              "usable",
              "issues"
            ],
            "properties": {
              "photo_id": {
                "type": "string",
                "format": "uuid"
              },
              "usable": {
                "type": "boolean"
              },
              "issues": {
                "type": "array",
                "uniqueItems": true,
                "items": {
                  "$ref": "#/$defs/ProviderPhotoIssue"
                }
              }
            }
          }
        },
        "model": {
          "description": "Model or engine version that counted, kept with every result.",
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "prompt_version": {
          "description": "Version of the prompt or the provider's settings, when it has one.",
          "type": "string",
          "minLength": 1,
          "maxLength": 100
        }
      }
    },
    "ShelfRecognitionResult": {
      "description": "Stored result of a question in a visit (`shelf_recognition.result`): every own and competitor brand of the request, also with no facings, and «other».",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "brands",
        "other_facings",
        "total_facings",
        "photos"
      ],
      "properties": {
        "brands": {
          "type": "array",
          "items": {
            "type": "object",
            "additionalProperties": false,
            "required": [
              "brand",
              "kind",
              "facings"
            ],
            "properties": {
              "brand": {
                "description": "Spelling of the request (the SKU catalogue or the rule), not of the provider.",
                "$ref": "#/$defs/BrandName"
              },
              "kind": {
                "enum": [
                  "own",
                  "competitor"
                ]
              },
              "facings": {
                "$ref": "#/$defs/Facings"
              }
            }
          }
        },
        "other_facings": {
          "description": "Facings of brands outside the request and of unnamed products.",
          "$ref": "#/$defs/Facings"
        },
        "total_facings": {
          "description": "All facings of the category on all photos: the brands and «other».",
          "type": "integer",
          "minimum": 0
        },
        "photos": {
          "description": "Every photo of the question in the visit, also those not sent.",
          "type": "array",
          "items": {
            "type": "object",
            "additionalProperties": false,
            "required": [
              "photo_id",
              "usable",
              "issues"
            ],
            "properties": {
              "photo_id": {
                "type": "string",
                "format": "uuid"
              },
              "usable": {
                "type": "boolean"
              },
              "issues": {
                "type": "array",
                "uniqueItems": true,
                "items": {
                  "$ref": "#/$defs/PhotoIssue"
                }
              }
            }
          }
        }
      }
    },
    "RequestPhoto": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "photo_id",
        "content_type"
      ],
      "properties": {
        "photo_id": {
          "type": "string",
          "format": "uuid"
        },
        "content_type": {
          "const": "image/jpeg"
        }
      }
    },
    "BrandName": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "Facings": {
      "type": "integer",
      "minimum": 0,
      "maximum": 100000
    },
    "ProviderPhotoIssue": {
      "description": "Why a photo is unusable or counted with doubt: shelf cut off, blurry, glare, products hidden, not a shelf, other.",
      "enum": [
        "cropped",
        "blurry",
        "glare",
        "obstructed",
        "not_shelf",
        "other"
      ]
    },
    "PhotoIssue": {
      "description": "Issues of the provider and of the worker: not uploaded in time, no file in storage, over the 10 photos of a request.",
      "anyOf": [
        {
          "$ref": "#/$defs/ProviderPhotoIssue"
        },
        {
          "enum": [
            "not_uploaded",
            "file_missing",
            "not_sent"
          ]
        }
      ]
    }
  }
};
