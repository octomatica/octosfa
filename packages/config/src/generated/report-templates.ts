// GENERATED CODE - DO NOT MODIFY BY HAND
// Source: contracts/report-templates/*.json. Regenerate: pnpm --filter @sfa/config generate

/** The standard report templates, verbatim, by file name. */
export const reportTemplatesJson: unknown[] = [
  {
    "key": "answers",
    "title": "Answers",
    "order": 8,
    "visible_to_client": true,
    "views": [
      {
        "schema_version": 1,
        "title": "Answers",
        "view": "answers",
        "filters": {
          "field": "sys.date",
          "op": "between",
          "value": {
            "relative": "last_7_days"
          }
        }
      }
    ]
  },
  {
    "key": "availability",
    "title": "Availability (OOS)",
    "order": 3,
    "visible_to_client": true,
    "required_params": [
      "availability"
    ],
    "views": [
      {
        "schema_version": 1,
        "title": "OOS by SKU, chain and region",
        "view": "pivot",
        "rows": [
          "sys.product",
          "attr.outlet.chain",
          "attr.outlet.region"
        ],
        "metrics": [
          {
            "field": "q.{{availability}}",
            "agg": "share_false",
            "label": "OOS, %"
          },
          {
            "field": "q.{{availability}}",
            "agg": "count",
            "label": "Checks"
          }
        ],
        "filters": {
          "field": "sys.date",
          "op": "between",
          "value": {
            "relative": "last_30_days"
          }
        },
        "sort": [
          {
            "metric": 0,
            "dir": "desc"
          }
        ],
        "limit": 1000
      },
      {
        "schema_version": 1,
        "title": "OOS by week",
        "view": "chart",
        "chart": "line",
        "rows": [
          {
            "field": "sys.date",
            "grain": "week"
          }
        ],
        "metrics": [
          {
            "field": "q.{{availability}}",
            "agg": "share_false",
            "label": "OOS, %"
          }
        ],
        "filters": {
          "field": "sys.date",
          "op": "between",
          "value": {
            "relative": "last_30_days"
          }
        }
      },
      {
        "schema_version": 1,
        "title": "OOS",
        "view": "kpi",
        "metrics": [
          {
            "field": "q.{{availability}}",
            "agg": "share_false",
            "label": "OOS, %"
          }
        ],
        "filters": {
          "field": "sys.date",
          "op": "between",
          "value": {
            "relative": "last_30_days"
          }
        }
      }
    ]
  },
  {
    "key": "orders",
    "title": "Orders",
    "order": 9,
    "visible_to_client": true,
    "views": [
      {
        "schema_version": 1,
        "title": "Orders by staff, outlet and day",
        "view": "pivot",
        "rows": [
          "sys.user",
          "sys.outlet"
        ],
        "columns": [
          {
            "field": "sys.date",
            "grain": "day"
          }
        ],
        "metrics": [
          {
            "field": "sys.orders"
          },
          {
            "field": "sys.order_sum"
          }
        ],
        "filters": {
          "field": "sys.date",
          "op": "between",
          "value": {
            "relative": "last_7_days"
          }
        },
        "sort": [
          {
            "field": "sys.user",
            "dir": "asc"
          }
        ]
      },
      {
        "schema_version": 1,
        "title": "Order sum",
        "view": "kpi",
        "metrics": [
          {
            "field": "sys.order_sum"
          }
        ],
        "filters": {
          "field": "sys.date",
          "op": "between",
          "value": {
            "relative": "last_7_days"
          }
        }
      },
      {
        "schema_version": 1,
        "title": "Order lines",
        "view": "table",
        "rows": [
          "sys.order",
          "sys.outlet",
          "sys.product"
        ],
        "metrics": [
          {
            "field": "sys.order_quantity"
          },
          {
            "field": "sys.order_line_sum"
          }
        ],
        "filters": {
          "field": "sys.date",
          "op": "between",
          "value": {
            "relative": "last_7_days"
          }
        },
        "sort": [
          {
            "field": "sys.order",
            "dir": "desc"
          }
        ],
        "limit": 10000
      }
    ]
  },
  {
    "key": "photos",
    "title": "Photo report",
    "order": 6,
    "visible_to_client": true,
    "views": [
      {
        "schema_version": 1,
        "title": "Photo report",
        "view": "photos",
        "filters": {
          "field": "sys.date",
          "op": "between",
          "value": {
            "relative": "last_7_days"
          }
        }
      }
    ]
  },
  {
    "key": "plan_completion",
    "title": "Plan completion",
    "order": 1,
    "visible_to_client": true,
    "views": [
      {
        "schema_version": 1,
        "title": "Plan and fact by staff and day",
        "view": "pivot",
        "rows": [
          "sys.user"
        ],
        "columns": [
          {
            "field": "sys.date",
            "grain": "day"
          }
        ],
        "metrics": [
          {
            "field": "sys.planned_visits"
          },
          {
            "field": "sys.plan_done_visits"
          },
          {
            "field": "sys.plan_missed_visits"
          },
          {
            "field": "sys.plan_completion"
          },
          {
            "field": "sys.cancelled_visits"
          }
        ],
        "filters": {
          "field": "sys.date",
          "op": "between",
          "value": {
            "relative": "last_7_days"
          }
        },
        "sort": [
          {
            "field": "sys.user",
            "dir": "asc"
          }
        ]
      },
      {
        "schema_version": 1,
        "title": "Plan completion",
        "view": "kpi",
        "metrics": [
          {
            "field": "sys.plan_completion"
          }
        ],
        "filters": {
          "field": "sys.date",
          "op": "between",
          "value": {
            "relative": "last_7_days"
          }
        }
      },
      {
        "schema_version": 1,
        "title": "Cancelled visits by reason",
        "view": "table",
        "rows": [
          "sys.cancel_reason"
        ],
        "metrics": [
          {
            "field": "sys.cancelled_visits"
          }
        ],
        "filters": {
          "all": [
            {
              "field": "sys.date",
              "op": "between",
              "value": {
                "relative": "last_7_days"
              }
            },
            {
              "field": "sys.visit_status",
              "op": "eq",
              "value": "cancelled"
            }
          ]
        },
        "sort": [
          {
            "metric": 0,
            "dir": "desc"
          }
        ]
      }
    ]
  },
  {
    "key": "prices",
    "title": "Prices",
    "order": 4,
    "visible_to_client": true,
    "required_params": [
      "price"
    ],
    "optional_params": [
      "rrp"
    ],
    "views": [
      {
        "schema_version": 1,
        "title": "Shelf prices by SKU and chain",
        "view": "pivot",
        "rows": [
          "sys.product",
          "attr.outlet.chain"
        ],
        "metrics": [
          {
            "field": "q.{{price}}",
            "agg": "min",
            "label": "Min"
          },
          {
            "field": "q.{{price}}",
            "agg": "avg",
            "label": "Average"
          },
          {
            "field": "q.{{price}}",
            "agg": "max",
            "label": "Max"
          },
          {
            "field": "q.{{price}}",
            "agg": "deviation_pct",
            "baseline": "attr.product.{{rrp}}",
            "label": "Deviation from RRP, %"
          }
        ],
        "filters": {
          "field": "sys.date",
          "op": "between",
          "value": {
            "relative": "last_30_days"
          }
        },
        "sort": [
          {
            "field": "sys.product",
            "dir": "asc"
          }
        ],
        "limit": 1000
      }
    ]
  },
  {
    "key": "promo",
    "title": "Promo",
    "order": 5,
    "visible_to_client": true,
    "required_params": [
      "promo"
    ],
    "views": [
      {
        "schema_version": 1,
        "title": "Outlets with an active promo",
        "view": "table",
        "rows": [
          "sys.outlet",
          "attr.outlet.chain",
          "q.{{promo}}"
        ],
        "metrics": [
          {
            "field": "sys.photos"
          }
        ],
        "filters": {
          "field": "q.{{promo}}",
          "op": "active_on",
          "value": {
            "relative": "today"
          }
        },
        "sort": [
          {
            "field": "sys.outlet",
            "dir": "asc"
          }
        ],
        "limit": 1000
      }
    ]
  },
  {
    "key": "tasks",
    "title": "Tasks",
    "order": 7,
    "visible_to_client": false,
    "views": [
      {
        "schema_version": 1,
        "title": "Tasks by assignee",
        "view": "table",
        "rows": [
          "sys.user"
        ],
        "metrics": [
          {
            "field": "sys.tasks"
          },
          {
            "field": "sys.tasks_done"
          },
          {
            "field": "sys.tasks_overdue"
          },
          {
            "field": "sys.tasks_cancelled"
          },
          {
            "field": "sys.task_completion"
          }
        ],
        "filters": {
          "field": "sys.date",
          "op": "between",
          "value": {
            "relative": "last_30_days"
          }
        },
        "sort": [
          {
            "metric": 2,
            "dir": "desc"
          }
        ]
      }
    ]
  },
  {
    "key": "team_activity",
    "title": "Team activity",
    "order": 2,
    "visible_to_client": false,
    "views": [
      {
        "schema_version": 1,
        "title": "Team activity",
        "view": "table",
        "rows": [
          "sys.user"
        ],
        "metrics": [
          {
            "field": "sys.visits"
          },
          {
            "field": "sys.first_visit_at"
          },
          {
            "field": "sys.last_visit_at"
          },
          {
            "field": "sys.avg_duration"
          },
          {
            "field": "sys.out_of_geofence_share"
          },
          {
            "field": "sys.last_sync_at"
          }
        ],
        "filters": {
          "field": "sys.date",
          "op": "between",
          "value": {
            "relative": "today"
          }
        },
        "sort": [
          {
            "field": "sys.user",
            "dir": "asc"
          }
        ]
      }
    ]
  }
];
