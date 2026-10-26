// Texts of the API a user of the admin reads, in English: the source catalog (ADR-0094 п. 6). A new
// text goes here first and into ru.ts in the same change; `tsc` fails on a missing or extra key.
// A refusal about a field keeps the path in front (`body/key …`): the path is not translated.

const list = (items: readonly string[]) => items.join(", ");

const QUESTION_TYPES: Record<string, string> = {
  boolean: "a yes/no question",
  money: "a money question",
  daterange: "a date range question",
};

export const en = {
  common: {
    notFound: "Not found",
    internal: "Internal server error",
    notIanaZone: "Not an IANA time zone, e.g. Europe/Warsaw",
    notFieldWorker: "Not a field worker of this project",
    invalidRequest: "Invalid request",
    invalidQuery: "Invalid query",
    notForRole: "Not available to this role",
    /** After `querystring/cursor `. */
    notCursor: "Not a cursor of this list",
    /** After `querystring/user_id: ` (ADR-0074 п. 4). */
    namesHidden: "Staff names are hidden from the client",
    /** A `to` filter before `from`, after its path. */
    beforeFrom: "before from",
    toBeforeFrom: "Must not be before from",
  },
  /** Import files of every module: CSV and XLSX, their header and the cells of a row. */
  file: {
    empty: "The file is empty: the first row must name the columns",
    tooManyRows: (max: number) => `Too many rows: at most ${max} rows per file`,
    notUtf8: "The CSV file is not in UTF-8: save it as «CSV UTF-8»",
    openQuote: (row: number) => `Row ${row}: a quote is opened and never closed`,
    notXlsx: "The file is not a valid XLSX workbook",
    noWorksheets: "The workbook has no worksheets",
    columnTwice: (name: string) => `Column «${name}» appears twice in the first row`,
    columnNameTooLong: "A column name is too long",
    missingColumns: (columns: readonly string[]) =>
      `Required columns are missing: ${list(columns)}`,
    notBase64: "Not base64",
    notAFile: "Not a file",
    tooLarge: (mb: number) => `The file is larger than ${mb} MB`,
    tooLong: (max: number) => `At most ${max} characters`,
    sameCodeInRow: (row: number) => `The same code is already in row ${row}`,
    notANumber: "Not a number",
    trueOrFalse: "Use true or false",
  },
  auth: {
    invalidCredentials: "Invalid email or password",
    rateLimited: "Too many sign-in attempts, try again later",
    invalidToken: "Invalid or expired refresh token",
    mobileNotAllowed: "This account cannot sign in to the mobile app",
    deactivated: "This account is deactivated",
    wipe: "Access revoked: delete local data and sign in again",
    adminNotAllowed: "This account cannot sign in to the admin app",
    keysUnavailable: "Database key copies are not available, try again later",
    keyNotFound: "No database key copy for this database",
    keyOfOtherUser: "This database holds data of another user: they must sign in on this phone",
    keyDeviceRevoked: "This device is revoked",
    pushSignedOut: "This device is revoked or signed out",
    invalidAccessToken: "Missing, invalid or expired access token",
    platformAdminOnly: "Platform admin only",
    uploadOnly: "Account deactivated: only the outbox upload is accepted",
  },
  catalog: {
    forbidden: "Only Platform admin and the Project admin manage outlets",
    unknownOutlets: "Not outlets of this project",
    inactiveOutlets: "Inactive outlets cannot be assigned",
    listKeyTaken: "The project already has a list with this key",
    outletCodeTaken: "The project already has an outlet with this code",
    formerFieldWorker: "Former field worker",
    outletCodeRequired: "The outlet code is required",
    outletNameRequired: "The outlet name is required",
    coordinatesTogether: "Latitude and longitude go together: fill both or neither",
    coordinatesRange: "Latitude is from -90 to 90, longitude from -180 to 180",
    radius: "A whole number of metres, from 1 to 100000",
    attributeNeedsName: "An attribute needs a name",
    attributeTwice: (key: string) => `Attribute «${key}» appears twice`,
    fieldNotAttribute: (key: string) => `«${key}» is a field of the outlet, not an attribute`,
    skuCodeRequired: "The SKU code is required",
    skuNameRequired: "The SKU name is required",
    noSkuWithCode: "No SKU with this code",
    noOutletWithCode: "No outlet with this code",
    notOutletAttribute: "Not an outlet attribute of this project",
    outletOrAttributes: "Fill either the outlet code or outlet attributes, not both",
  },
  plans: {
    forbidden: "Only Platform admin and the Project admin manage the visit plan",
    chooseDay: "Choose at least one day, or none for a one-off visit",
    notIsoDate: "Not a date, YYYY-MM-DD",
    oneOffNeedsDate: "A one-off visit needs its date",
    beforeValidFrom: "Before valid_from",
    notProjectOutlet: "Not an outlet of this project",
    outletDeactivated: "The outlet is deactivated",
    noTemplate: "No such template in the current visit config",
    noOutletWithCode: "No outlet with this code in the project",
    validToBeforeToday: "valid_to is before today, the start of the rule",
    weekdaysOrDateColumn: "Required columns are missing: weekdays or date",
    dateFormat: "A date as YYYY-MM-DD or DD.MM.YYYY",
    wholeNumber: (min: number, max: number) => `A whole number from ${min} to ${max}`,
    emailRequired: "The email of the field worker is required",
    weekdaysFormat: "Days as 1-7 or Mon-Sun, separated by commas",
    weekdaysAndDate: "Fill weekdays for a repeating visit or date for one visit, not both",
    weekdaysOrDate: "Fill weekdays or date",
    oneOffNoRange: "A one-off visit has a date, not valid_from or valid_to",
    validToBeforeFrom: "valid_to is before valid_from",
  },
  projects: {
    tenantNameTaken: "A client with this name already exists",
    projectNameTaken: "This client already has a project with this name",
    timezoneRequired: "Required: an IANA time zone, e.g. Europe/Warsaw",
    notTime: "Not a time HH:MM",
    reasonKey: "Lowercase Latin letters, digits and _, starting with a letter",
    settingsForbidden: "Only Platform admin and the Project admin manage project settings",
    reasonKeyTaken: "This key is already used in the project",
    lastActiveReason:
      "At least one reason must stay active, otherwise phones cannot cancel a visit",
  },
  users: {
    forbidden: "Only Platform admin and the Project admin manage project users",
    alreadyMember: "This user is already a member of the project",
    otherClient: "This email belongs to a user of another client: only Platform admin adds them",
    otherProject:
      "This user cannot get this role here: a field worker or supervisor is a member of exactly one project",
    supervisorUnknown: "Not a supervisor of this project",
    supervisorNotAllowed: "Only a field worker or supervisor reports to a supervisor",
    cycle: "Cycle in the org structure: this supervisor reports to the user",
    sharedAccount: "The account is also a member of other projects: only Platform admin changes it",
    self: "You cannot change your own role, deactivate or remove yourself",
    mobileMember: "A field worker or supervisor is deactivated, not removed",
    tooManyRows: (max: number) => `Too many rows: at most ${max} users per file`,
    emailRequired: "The email is required",
    notEmail: "Not an email",
    nameRequired: "The name is required",
    roleRequired: "The role is required",
    invalidRole:
      "One of project_admin, observer, supervisor, field_worker; Platform admin is not given by a file",
    selfSupervisor: "A user does not report to themselves",
    duplicateEmail: (rows: readonly number[]) =>
      `The email is in rows ${rows.join(", ")}: keep one row`,
    rowAlreadyMember: "Already a member of the project",
    rowOtherProject: "A field worker or supervisor is a member of exactly one project",
    rowSharedAccount:
      "The account is also a member of other projects: only Platform admin renames it",
    rowSelf: "You cannot change your own role",
    supervisorUnknownInFile: "Not a supervisor of this project or of this file",
    supervisorRowFailed: "The row of this supervisor has an error",
    changedDuringImport: "The user changed during the import: import the file again",
  },
  config: {
    forbidden: "Only Platform admin and Project admin edit and publish",
    cannotPublish: "The document cannot be published",
    draft_conflict: "The draft was saved by someone else: load the current draft",
    nothing_published: "Nothing is published yet: there is no version to revert to",
  },
  /** The messenger (ADR-0100, ADR-0102). */
  chat: {
    disabled: "The messenger is off in this project",
    notAllowed: "Not available to you in the messenger",
    readOnly: "You can read this chat but not write to it",
    notFound: "No such chat or message",
    idTaken: "The message id is taken by another message",
    invalidReply: "The quoted message is not in this chat",
    invalidEntity: "No such outlet, visit or task in the project",
    invalidMember: "You cannot add this person to a group",
    notBlank: "must not be blank without a card or an attachment",
    beforeAndAfter: "Use either before or after",
    attachmentTaken: "The attachment id is taken by another file",
    notUploaded: "The file is not in storage: upload it again",
    sizeMismatch: "The stored file has another size: upload it again",
    tooLarge: (mb: number) => `The file is larger than ${mb} MB`,
    invalidAttachment: "An attachment is not your uploaded file of this chat, or is already sent",
    attachmentsUnique: "Each attachment only once",
    storageUnavailable: "File storage is not configured",
    settingsForbidden: "Only Platform admin and the Project admin manage the messenger settings",
    mediaLonger: "Photos and files cannot be kept longer than messages",
  },
  tasks: {
    forbidden: "No access to this project or task",
    notFound: "No such task",
    idTaken: "The task id is taken by another task",
    closed: "The task is done or cancelled",
    invalidAssignee: "The assignee is not an active field worker or supervisor of the project",
    invalidOutlet: "The outlet is not an active outlet of the project",
    photoNotFound: "No such example photo of your task",
    notBlank: "must not be blank",
    editNeedsField: "at least one of description, due_date, status",
    dueToBeforeFrom: "Must not be before due_from",
    dueBeforeToday: "must not be before today in the project's time zone",
    /** After `body/items/N ` (the item as a whole). */
    itemRepeats: "repeats an outlet and assignee of the request",
    itemAssignee: "must be an active field worker or supervisor of the project",
    itemOutlet: "must be an active outlet of the project",
    photoAtMost: (mb: number) => `must be at most ${mb} MB`,
    /** The admin tells this refusal by «JPEG»: keep the word in every language. */
    photoJpeg: "must be a JPEG file",
  },
  /** Photo files of visits and tasks. */
  photos: {
    notUploaded: "The file is not in storage: upload it again",
    sizeMismatch: "The stored file has another size: upload it again",
    conflict: "The photo is already uploaded with another size or SHA-256",
    tooLarge: (mb: number) => `The photo file is larger than ${mb} MB`,
    storageUnavailable: "Photo storage is not configured",
  },
  visits: {
    formerMember: "Former member",
    unknownProduct: "Unknown SKU",
    retentionForbidden: "Only Platform admin and the Project admin manage the photo retention",
  },
  releases: {
    versionTaken: "A release with this version already exists",
    buildTaken: "A release with this build already exists",
    releasedAtRequired: "Required for a released version",
    minimumNotReleased: "Only a released version can be the minimum supported one",
    minimumConflict: "Another version was marked the minimum at the same time: reload and retry",
    minimumStaysReleased:
      "The minimum supported version stays released: mark another version as the minimum first",
    notVersion: "Not a version MAJOR.MINOR.PATCH",
    platformsRepeat: "Platforms repeat",
    forbidden: "Platform admin, Project admin or observer only",
  },
  reports: {
    forbidden: "Reports are not available to this role",
    notConfigured: "Choose the question of the report in the project settings",
    chooseQuestion: (params: readonly string[]) =>
      `Choose the question of the report in the project settings: ${list(params)}`,
    invalidReport: "Invalid report",
    tooHeavy: "The report is too heavy: narrow the period or remove a dimension",
    busy: "Too many heavy reports of the project at once: try again",
    invalidExport: "Invalid export",
    exportTooHeavy: "The report is too heavy",
    exportBusy: "Too many heavy reports at once",
    tooManyPhotos: "Too many photos: narrow the filters",
    morePhotosThan: (max: number) =>
      `More than ${max} photos match the filters: narrow the period or the filters`,
    noPhotos: "No photos match the filters",
    notReady: "The file is not ready",
    tooManyActive: (max: number) =>
      `${max} of your exports are still being prepared: wait for one of them`,
    noExcelView: "The report has no view to export to Excel",
    notForClient: "The report is not available to the client",
    /** The name of a person when the project hides staff names from the client (ADR-0074 п. 4). */
    staffMember: "Staff member",
    notSkuAttribute: (key: string) =>
      `${key} is not an active SKU attribute of the project (brand and category do not count)`,
    /** What a report parameter needs: a question of this type, in or outside per-SKU blocks. */
    questionNeeded: (type: string, perProduct: boolean) =>
      `${QUESTION_TYPES[type] ?? `a ${type} question`} ${perProduct ? "of a per-SKU block" : "outside per-SKU blocks"} of the current config version`,
    noQuestion: (key: string, need: string) => `There is no question ${key}; ${need} is needed`,
    questionDoesNotFit: (key: string, need: string) => `${key} does not fit: ${need} is needed`,
  },
  /** Texts of report results and exports (ADR-0094 п. 8); system fields — `reportFieldLabel`. */
  reportTexts: {
    /** The title of a report without one. */
    report: "Report",
    /** Standard attributes of outlets and SKU. */
    attributes: {
      city: "City",
      region: "Region",
      chain: "Chain",
      channel: "Channel",
      brand: "Brand",
      category: "Category",
    } as Record<string, string>,
    /** Columns of the photo feed and of «Answers» besides system fields and attributes. */
    columns: {
      photo: "Photo",
      visit: "Visit",
      question: "Question",
      task: "Task",
      source: "Source",
      takenAt: "Taken at",
      oldPhoto: "Old photo",
      value: "Value",
      type: "Type",
    },
    /** Lines of the sheet «Parameters» and names of an export. */
    export: {
      report: "Report",
      sheet: "Sheet",
      period: "Period",
      allDates: "all dates",
      filter: "Filter",
      timeZone: "Time zone",
      exportedBy: "Exported by",
      exportedAt: "Exported at",
      /** The fallback name of the sheet of view `n` (from 1): «Data», «Data 2»… */
      data: (n: number) => (n === 1 ? "Data" : `Data ${n}`),
      photos: (from: string, to: string) => `Photos ${from}–${to}`,
    },
    /** Conditions of a filter in words. */
    conditions: {
      yes: "yes",
      no: "no",
      and: "and",
      or: "or",
      not: "not",
      in: "in",
      notIn: "not in",
      between: "between",
      activeOn: "active on",
      today: "today",
      last7Days: "last 7 days",
      last30Days: "last 30 days",
      thisMonth: "this month",
      prevMonth: "previous month",
    },
  },
  assistant: {
    historyOrder: "Turns must alternate: a question, then its answer",
    historyLength: "The conversation is too long: start a new one",
    limitUser: "The limit of questions for today is used up. The answer may be in the Help",
    limitClient:
      "The limit of questions of your company for this month is used up. The answer may be in the Help",
  },
  location: {
    disabled: "The location log is off in this project",
    settingsForbidden: "Only Platform admin and the Project admin manage the location log",
  },
  accessLog: {
    tooManyRows: (max: number) => `More than ${max} rows: narrow the period or choose a client`,
  },
};

export type Messages = typeof en;
