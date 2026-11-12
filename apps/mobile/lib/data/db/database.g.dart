// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'database.dart';

// ignore_for_file: type=lint
class $UsersTable extends Users with TableInfo<$UsersTable, UserRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $UsersTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _nameMeta = const VerificationMeta('name');
  @override
  late final GeneratedColumn<String> name = GeneratedColumn<String>(
    'name',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _emailMeta = const VerificationMeta('email');
  @override
  late final GeneratedColumn<String> email = GeneratedColumn<String>(
    'email',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [id, name, email];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'users';
  @override
  VerificationContext validateIntegrity(
    Insertable<UserRow> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('name')) {
      context.handle(
        _nameMeta,
        name.isAcceptableOrUnknown(data['name']!, _nameMeta),
      );
    } else if (isInserting) {
      context.missing(_nameMeta);
    }
    if (data.containsKey('email')) {
      context.handle(
        _emailMeta,
        email.isAcceptableOrUnknown(data['email']!, _emailMeta),
      );
    } else if (isInserting) {
      context.missing(_emailMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  UserRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return UserRow(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      name: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}name'],
      )!,
      email: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}email'],
      )!,
    );
  }

  @override
  $UsersTable createAlias(String alias) {
    return $UsersTable(attachedDatabase, alias);
  }
}

class UserRow extends DataClass implements Insertable<UserRow> {
  final String id;
  final String name;
  final String email;
  const UserRow({required this.id, required this.name, required this.email});
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['name'] = Variable<String>(name);
    map['email'] = Variable<String>(email);
    return map;
  }

  UsersCompanion toCompanion(bool nullToAbsent) {
    return UsersCompanion(
      id: Value(id),
      name: Value(name),
      email: Value(email),
    );
  }

  factory UserRow.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return UserRow(
      id: serializer.fromJson<String>(json['id']),
      name: serializer.fromJson<String>(json['name']),
      email: serializer.fromJson<String>(json['email']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'name': serializer.toJson<String>(name),
      'email': serializer.toJson<String>(email),
    };
  }

  UserRow copyWith({String? id, String? name, String? email}) => UserRow(
    id: id ?? this.id,
    name: name ?? this.name,
    email: email ?? this.email,
  );
  UserRow copyWithCompanion(UsersCompanion data) {
    return UserRow(
      id: data.id.present ? data.id.value : this.id,
      name: data.name.present ? data.name.value : this.name,
      email: data.email.present ? data.email.value : this.email,
    );
  }

  @override
  String toString() {
    return (StringBuffer('UserRow(')
          ..write('id: $id, ')
          ..write('name: $name, ')
          ..write('email: $email')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(id, name, email);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is UserRow &&
          other.id == this.id &&
          other.name == this.name &&
          other.email == this.email);
}

class UsersCompanion extends UpdateCompanion<UserRow> {
  final Value<String> id;
  final Value<String> name;
  final Value<String> email;
  final Value<int> rowid;
  const UsersCompanion({
    this.id = const Value.absent(),
    this.name = const Value.absent(),
    this.email = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  UsersCompanion.insert({
    required String id,
    required String name,
    required String email,
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       name = Value(name),
       email = Value(email);
  static Insertable<UserRow> custom({
    Expression<String>? id,
    Expression<String>? name,
    Expression<String>? email,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (name != null) 'name': name,
      if (email != null) 'email': email,
      if (rowid != null) 'rowid': rowid,
    });
  }

  UsersCompanion copyWith({
    Value<String>? id,
    Value<String>? name,
    Value<String>? email,
    Value<int>? rowid,
  }) {
    return UsersCompanion(
      id: id ?? this.id,
      name: name ?? this.name,
      email: email ?? this.email,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (name.present) {
      map['name'] = Variable<String>(name.value);
    }
    if (email.present) {
      map['email'] = Variable<String>(email.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('UsersCompanion(')
          ..write('id: $id, ')
          ..write('name: $name, ')
          ..write('email: $email, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $ProjectsTable extends Projects
    with TableInfo<$ProjectsTable, ProjectRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $ProjectsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _nameMeta = const VerificationMeta('name');
  @override
  late final GeneratedColumn<String> name = GeneratedColumn<String>(
    'name',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [id, name];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'projects';
  @override
  VerificationContext validateIntegrity(
    Insertable<ProjectRow> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('name')) {
      context.handle(
        _nameMeta,
        name.isAcceptableOrUnknown(data['name']!, _nameMeta),
      );
    } else if (isInserting) {
      context.missing(_nameMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  ProjectRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return ProjectRow(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      name: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}name'],
      )!,
    );
  }

  @override
  $ProjectsTable createAlias(String alias) {
    return $ProjectsTable(attachedDatabase, alias);
  }
}

class ProjectRow extends DataClass implements Insertable<ProjectRow> {
  final String id;
  final String name;
  const ProjectRow({required this.id, required this.name});
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['name'] = Variable<String>(name);
    return map;
  }

  ProjectsCompanion toCompanion(bool nullToAbsent) {
    return ProjectsCompanion(id: Value(id), name: Value(name));
  }

  factory ProjectRow.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return ProjectRow(
      id: serializer.fromJson<String>(json['id']),
      name: serializer.fromJson<String>(json['name']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'name': serializer.toJson<String>(name),
    };
  }

  ProjectRow copyWith({String? id, String? name}) =>
      ProjectRow(id: id ?? this.id, name: name ?? this.name);
  ProjectRow copyWithCompanion(ProjectsCompanion data) {
    return ProjectRow(
      id: data.id.present ? data.id.value : this.id,
      name: data.name.present ? data.name.value : this.name,
    );
  }

  @override
  String toString() {
    return (StringBuffer('ProjectRow(')
          ..write('id: $id, ')
          ..write('name: $name')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(id, name);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is ProjectRow && other.id == this.id && other.name == this.name);
}

class ProjectsCompanion extends UpdateCompanion<ProjectRow> {
  final Value<String> id;
  final Value<String> name;
  final Value<int> rowid;
  const ProjectsCompanion({
    this.id = const Value.absent(),
    this.name = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  ProjectsCompanion.insert({
    required String id,
    required String name,
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       name = Value(name);
  static Insertable<ProjectRow> custom({
    Expression<String>? id,
    Expression<String>? name,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (name != null) 'name': name,
      if (rowid != null) 'rowid': rowid,
    });
  }

  ProjectsCompanion copyWith({
    Value<String>? id,
    Value<String>? name,
    Value<int>? rowid,
  }) {
    return ProjectsCompanion(
      id: id ?? this.id,
      name: name ?? this.name,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (name.present) {
      map['name'] = Variable<String>(name.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('ProjectsCompanion(')
          ..write('id: $id, ')
          ..write('name: $name, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $ConfigVersionsTable extends ConfigVersions
    with TableInfo<$ConfigVersionsTable, ConfigVersionRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $ConfigVersionsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _projectIdMeta = const VerificationMeta(
    'projectId',
  );
  @override
  late final GeneratedColumn<String> projectId = GeneratedColumn<String>(
    'project_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _versionMeta = const VerificationMeta(
    'version',
  );
  @override
  late final GeneratedColumn<int> version = GeneratedColumn<int>(
    'version',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _documentMeta = const VerificationMeta(
    'document',
  );
  @override
  late final GeneratedColumn<String> document = GeneratedColumn<String>(
    'document',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _etagMeta = const VerificationMeta('etag');
  @override
  late final GeneratedColumn<String> etag = GeneratedColumn<String>(
    'etag',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  @override
  List<GeneratedColumn> get $columns => [projectId, version, document, etag];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'config_versions';
  @override
  VerificationContext validateIntegrity(
    Insertable<ConfigVersionRow> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('project_id')) {
      context.handle(
        _projectIdMeta,
        projectId.isAcceptableOrUnknown(data['project_id']!, _projectIdMeta),
      );
    } else if (isInserting) {
      context.missing(_projectIdMeta);
    }
    if (data.containsKey('version')) {
      context.handle(
        _versionMeta,
        version.isAcceptableOrUnknown(data['version']!, _versionMeta),
      );
    } else if (isInserting) {
      context.missing(_versionMeta);
    }
    if (data.containsKey('document')) {
      context.handle(
        _documentMeta,
        document.isAcceptableOrUnknown(data['document']!, _documentMeta),
      );
    } else if (isInserting) {
      context.missing(_documentMeta);
    }
    if (data.containsKey('etag')) {
      context.handle(
        _etagMeta,
        etag.isAcceptableOrUnknown(data['etag']!, _etagMeta),
      );
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {projectId, version};
  @override
  ConfigVersionRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return ConfigVersionRow(
      projectId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}project_id'],
      )!,
      version: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}version'],
      )!,
      document: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}document'],
      )!,
      etag: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}etag'],
      ),
    );
  }

  @override
  $ConfigVersionsTable createAlias(String alias) {
    return $ConfigVersionsTable(attachedDatabase, alias);
  }
}

class ConfigVersionRow extends DataClass
    implements Insertable<ConfigVersionRow> {
  final String projectId;
  final int version;

  /// The document as the server sent it (`GET /config/{version}`), parsed by `sfa_config`.
  final String document;

  /// Strong ETag of the response (ADR-0019 p. 10).
  final String? etag;
  const ConfigVersionRow({
    required this.projectId,
    required this.version,
    required this.document,
    this.etag,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['project_id'] = Variable<String>(projectId);
    map['version'] = Variable<int>(version);
    map['document'] = Variable<String>(document);
    if (!nullToAbsent || etag != null) {
      map['etag'] = Variable<String>(etag);
    }
    return map;
  }

  ConfigVersionsCompanion toCompanion(bool nullToAbsent) {
    return ConfigVersionsCompanion(
      projectId: Value(projectId),
      version: Value(version),
      document: Value(document),
      etag: etag == null && nullToAbsent ? const Value.absent() : Value(etag),
    );
  }

  factory ConfigVersionRow.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return ConfigVersionRow(
      projectId: serializer.fromJson<String>(json['projectId']),
      version: serializer.fromJson<int>(json['version']),
      document: serializer.fromJson<String>(json['document']),
      etag: serializer.fromJson<String?>(json['etag']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'projectId': serializer.toJson<String>(projectId),
      'version': serializer.toJson<int>(version),
      'document': serializer.toJson<String>(document),
      'etag': serializer.toJson<String?>(etag),
    };
  }

  ConfigVersionRow copyWith({
    String? projectId,
    int? version,
    String? document,
    Value<String?> etag = const Value.absent(),
  }) => ConfigVersionRow(
    projectId: projectId ?? this.projectId,
    version: version ?? this.version,
    document: document ?? this.document,
    etag: etag.present ? etag.value : this.etag,
  );
  ConfigVersionRow copyWithCompanion(ConfigVersionsCompanion data) {
    return ConfigVersionRow(
      projectId: data.projectId.present ? data.projectId.value : this.projectId,
      version: data.version.present ? data.version.value : this.version,
      document: data.document.present ? data.document.value : this.document,
      etag: data.etag.present ? data.etag.value : this.etag,
    );
  }

  @override
  String toString() {
    return (StringBuffer('ConfigVersionRow(')
          ..write('projectId: $projectId, ')
          ..write('version: $version, ')
          ..write('document: $document, ')
          ..write('etag: $etag')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(projectId, version, document, etag);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is ConfigVersionRow &&
          other.projectId == this.projectId &&
          other.version == this.version &&
          other.document == this.document &&
          other.etag == this.etag);
}

class ConfigVersionsCompanion extends UpdateCompanion<ConfigVersionRow> {
  final Value<String> projectId;
  final Value<int> version;
  final Value<String> document;
  final Value<String?> etag;
  final Value<int> rowid;
  const ConfigVersionsCompanion({
    this.projectId = const Value.absent(),
    this.version = const Value.absent(),
    this.document = const Value.absent(),
    this.etag = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  ConfigVersionsCompanion.insert({
    required String projectId,
    required int version,
    required String document,
    this.etag = const Value.absent(),
    this.rowid = const Value.absent(),
  }) : projectId = Value(projectId),
       version = Value(version),
       document = Value(document);
  static Insertable<ConfigVersionRow> custom({
    Expression<String>? projectId,
    Expression<int>? version,
    Expression<String>? document,
    Expression<String>? etag,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (projectId != null) 'project_id': projectId,
      if (version != null) 'version': version,
      if (document != null) 'document': document,
      if (etag != null) 'etag': etag,
      if (rowid != null) 'rowid': rowid,
    });
  }

  ConfigVersionsCompanion copyWith({
    Value<String>? projectId,
    Value<int>? version,
    Value<String>? document,
    Value<String?>? etag,
    Value<int>? rowid,
  }) {
    return ConfigVersionsCompanion(
      projectId: projectId ?? this.projectId,
      version: version ?? this.version,
      document: document ?? this.document,
      etag: etag ?? this.etag,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (projectId.present) {
      map['project_id'] = Variable<String>(projectId.value);
    }
    if (version.present) {
      map['version'] = Variable<int>(version.value);
    }
    if (document.present) {
      map['document'] = Variable<String>(document.value);
    }
    if (etag.present) {
      map['etag'] = Variable<String>(etag.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('ConfigVersionsCompanion(')
          ..write('projectId: $projectId, ')
          ..write('version: $version, ')
          ..write('document: $document, ')
          ..write('etag: $etag, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $OutletsTable extends Outlets with TableInfo<$OutletsTable, OutletRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $OutletsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _externalCodeMeta = const VerificationMeta(
    'externalCode',
  );
  @override
  late final GeneratedColumn<String> externalCode = GeneratedColumn<String>(
    'external_code',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _nameMeta = const VerificationMeta('name');
  @override
  late final GeneratedColumn<String> name = GeneratedColumn<String>(
    'name',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _publicNameMeta = const VerificationMeta(
    'publicName',
  );
  @override
  late final GeneratedColumn<String> publicName = GeneratedColumn<String>(
    'public_name',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _addressMeta = const VerificationMeta(
    'address',
  );
  @override
  late final GeneratedColumn<String> address = GeneratedColumn<String>(
    'address',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _cityMeta = const VerificationMeta('city');
  @override
  late final GeneratedColumn<String> city = GeneratedColumn<String>(
    'city',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _regionMeta = const VerificationMeta('region');
  @override
  late final GeneratedColumn<String> region = GeneratedColumn<String>(
    'region',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _chainMeta = const VerificationMeta('chain');
  @override
  late final GeneratedColumn<String> chain = GeneratedColumn<String>(
    'chain',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _channelMeta = const VerificationMeta(
    'channel',
  );
  @override
  late final GeneratedColumn<String> channel = GeneratedColumn<String>(
    'channel',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _latitudeMeta = const VerificationMeta(
    'latitude',
  );
  @override
  late final GeneratedColumn<double> latitude = GeneratedColumn<double>(
    'latitude',
    aliasedName,
    true,
    type: DriftSqlType.double,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _longitudeMeta = const VerificationMeta(
    'longitude',
  );
  @override
  late final GeneratedColumn<double> longitude = GeneratedColumn<double>(
    'longitude',
    aliasedName,
    true,
    type: DriftSqlType.double,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _geofenceRadiusMMeta = const VerificationMeta(
    'geofenceRadiusM',
  );
  @override
  late final GeneratedColumn<int> geofenceRadiusM = GeneratedColumn<int>(
    'geofence_radius_m',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _timezoneMeta = const VerificationMeta(
    'timezone',
  );
  @override
  late final GeneratedColumn<String> timezone = GeneratedColumn<String>(
    'timezone',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _attributesMeta = const VerificationMeta(
    'attributes',
  );
  @override
  late final GeneratedColumn<String> attributes = GeneratedColumn<String>(
    'attributes',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _activeMeta = const VerificationMeta('active');
  @override
  late final GeneratedColumn<bool> active = GeneratedColumn<bool>(
    'active',
    aliasedName,
    false,
    type: DriftSqlType.bool,
    requiredDuringInsert: true,
    defaultConstraints: GeneratedColumn.constraintIsAlways(
      'CHECK ("active" IN (0, 1))',
    ),
  );
  static const VerificationMeta _ownMeta = const VerificationMeta('own');
  @override
  late final GeneratedColumn<bool> own = GeneratedColumn<bool>(
    'own',
    aliasedName,
    false,
    type: DriftSqlType.bool,
    requiredDuringInsert: false,
    defaultConstraints: GeneratedColumn.constraintIsAlways(
      'CHECK ("own" IN (0, 1))',
    ),
    defaultValue: const Constant(true),
  );
  static const VerificationMeta _fetchGenerationMeta = const VerificationMeta(
    'fetchGeneration',
  );
  @override
  late final GeneratedColumn<int> fetchGeneration = GeneratedColumn<int>(
    'fetch_generation',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    externalCode,
    name,
    publicName,
    address,
    city,
    region,
    chain,
    channel,
    latitude,
    longitude,
    geofenceRadiusM,
    timezone,
    attributes,
    active,
    own,
    fetchGeneration,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'outlets';
  @override
  VerificationContext validateIntegrity(
    Insertable<OutletRow> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('external_code')) {
      context.handle(
        _externalCodeMeta,
        externalCode.isAcceptableOrUnknown(
          data['external_code']!,
          _externalCodeMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_externalCodeMeta);
    }
    if (data.containsKey('name')) {
      context.handle(
        _nameMeta,
        name.isAcceptableOrUnknown(data['name']!, _nameMeta),
      );
    } else if (isInserting) {
      context.missing(_nameMeta);
    }
    if (data.containsKey('public_name')) {
      context.handle(
        _publicNameMeta,
        publicName.isAcceptableOrUnknown(data['public_name']!, _publicNameMeta),
      );
    }
    if (data.containsKey('address')) {
      context.handle(
        _addressMeta,
        address.isAcceptableOrUnknown(data['address']!, _addressMeta),
      );
    }
    if (data.containsKey('city')) {
      context.handle(
        _cityMeta,
        city.isAcceptableOrUnknown(data['city']!, _cityMeta),
      );
    }
    if (data.containsKey('region')) {
      context.handle(
        _regionMeta,
        region.isAcceptableOrUnknown(data['region']!, _regionMeta),
      );
    }
    if (data.containsKey('chain')) {
      context.handle(
        _chainMeta,
        chain.isAcceptableOrUnknown(data['chain']!, _chainMeta),
      );
    }
    if (data.containsKey('channel')) {
      context.handle(
        _channelMeta,
        channel.isAcceptableOrUnknown(data['channel']!, _channelMeta),
      );
    }
    if (data.containsKey('latitude')) {
      context.handle(
        _latitudeMeta,
        latitude.isAcceptableOrUnknown(data['latitude']!, _latitudeMeta),
      );
    }
    if (data.containsKey('longitude')) {
      context.handle(
        _longitudeMeta,
        longitude.isAcceptableOrUnknown(data['longitude']!, _longitudeMeta),
      );
    }
    if (data.containsKey('geofence_radius_m')) {
      context.handle(
        _geofenceRadiusMMeta,
        geofenceRadiusM.isAcceptableOrUnknown(
          data['geofence_radius_m']!,
          _geofenceRadiusMMeta,
        ),
      );
    }
    if (data.containsKey('timezone')) {
      context.handle(
        _timezoneMeta,
        timezone.isAcceptableOrUnknown(data['timezone']!, _timezoneMeta),
      );
    } else if (isInserting) {
      context.missing(_timezoneMeta);
    }
    if (data.containsKey('attributes')) {
      context.handle(
        _attributesMeta,
        attributes.isAcceptableOrUnknown(data['attributes']!, _attributesMeta),
      );
    } else if (isInserting) {
      context.missing(_attributesMeta);
    }
    if (data.containsKey('active')) {
      context.handle(
        _activeMeta,
        active.isAcceptableOrUnknown(data['active']!, _activeMeta),
      );
    } else if (isInserting) {
      context.missing(_activeMeta);
    }
    if (data.containsKey('own')) {
      context.handle(
        _ownMeta,
        own.isAcceptableOrUnknown(data['own']!, _ownMeta),
      );
    }
    if (data.containsKey('fetch_generation')) {
      context.handle(
        _fetchGenerationMeta,
        fetchGeneration.isAcceptableOrUnknown(
          data['fetch_generation']!,
          _fetchGenerationMeta,
        ),
      );
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  OutletRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return OutletRow(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      externalCode: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}external_code'],
      )!,
      name: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}name'],
      )!,
      publicName: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}public_name'],
      ),
      address: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}address'],
      ),
      city: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}city'],
      ),
      region: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}region'],
      ),
      chain: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}chain'],
      ),
      channel: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}channel'],
      ),
      latitude: attachedDatabase.typeMapping.read(
        DriftSqlType.double,
        data['${effectivePrefix}latitude'],
      ),
      longitude: attachedDatabase.typeMapping.read(
        DriftSqlType.double,
        data['${effectivePrefix}longitude'],
      ),
      geofenceRadiusM: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}geofence_radius_m'],
      ),
      timezone: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}timezone'],
      )!,
      attributes: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}attributes'],
      )!,
      active: attachedDatabase.typeMapping.read(
        DriftSqlType.bool,
        data['${effectivePrefix}active'],
      )!,
      own: attachedDatabase.typeMapping.read(
        DriftSqlType.bool,
        data['${effectivePrefix}own'],
      )!,
      fetchGeneration: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}fetch_generation'],
      ),
    );
  }

  @override
  $OutletsTable createAlias(String alias) {
    return $OutletsTable(attachedDatabase, alias);
  }
}

class OutletRow extends DataClass implements Insertable<OutletRow> {
  final String id;
  final String externalCode;
  final String name;

  /// The name the outlet goes by for its customers (spec §2), for orders (schema 11, ADR-0131).
  final String? publicName;
  final String? address;
  final String? city;
  final String? region;
  final String? chain;
  final String? channel;
  final double? latitude;
  final double? longitude;
  final int? geofenceRadiusM;
  final String timezone;

  /// JSON object «key → string».
  final String attributes;
  final bool active;

  /// The outlet is in the user's own scope (their assignment or plan): only here a visit starts.
  /// A supervisor also has the outlets of the team, not own (ADR-0056 p. 3). Rows of a build before
  /// schema 8 are own: it pulled without the team (ADR-0059 p. 2).
  final bool own;

  /// The full fetch of the stream that last delivered this outlet (see [SyncState.fullFetch]).
  final int? fetchGeneration;
  const OutletRow({
    required this.id,
    required this.externalCode,
    required this.name,
    this.publicName,
    this.address,
    this.city,
    this.region,
    this.chain,
    this.channel,
    this.latitude,
    this.longitude,
    this.geofenceRadiusM,
    required this.timezone,
    required this.attributes,
    required this.active,
    required this.own,
    this.fetchGeneration,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['external_code'] = Variable<String>(externalCode);
    map['name'] = Variable<String>(name);
    if (!nullToAbsent || publicName != null) {
      map['public_name'] = Variable<String>(publicName);
    }
    if (!nullToAbsent || address != null) {
      map['address'] = Variable<String>(address);
    }
    if (!nullToAbsent || city != null) {
      map['city'] = Variable<String>(city);
    }
    if (!nullToAbsent || region != null) {
      map['region'] = Variable<String>(region);
    }
    if (!nullToAbsent || chain != null) {
      map['chain'] = Variable<String>(chain);
    }
    if (!nullToAbsent || channel != null) {
      map['channel'] = Variable<String>(channel);
    }
    if (!nullToAbsent || latitude != null) {
      map['latitude'] = Variable<double>(latitude);
    }
    if (!nullToAbsent || longitude != null) {
      map['longitude'] = Variable<double>(longitude);
    }
    if (!nullToAbsent || geofenceRadiusM != null) {
      map['geofence_radius_m'] = Variable<int>(geofenceRadiusM);
    }
    map['timezone'] = Variable<String>(timezone);
    map['attributes'] = Variable<String>(attributes);
    map['active'] = Variable<bool>(active);
    map['own'] = Variable<bool>(own);
    if (!nullToAbsent || fetchGeneration != null) {
      map['fetch_generation'] = Variable<int>(fetchGeneration);
    }
    return map;
  }

  OutletsCompanion toCompanion(bool nullToAbsent) {
    return OutletsCompanion(
      id: Value(id),
      externalCode: Value(externalCode),
      name: Value(name),
      publicName: publicName == null && nullToAbsent
          ? const Value.absent()
          : Value(publicName),
      address: address == null && nullToAbsent
          ? const Value.absent()
          : Value(address),
      city: city == null && nullToAbsent ? const Value.absent() : Value(city),
      region: region == null && nullToAbsent
          ? const Value.absent()
          : Value(region),
      chain: chain == null && nullToAbsent
          ? const Value.absent()
          : Value(chain),
      channel: channel == null && nullToAbsent
          ? const Value.absent()
          : Value(channel),
      latitude: latitude == null && nullToAbsent
          ? const Value.absent()
          : Value(latitude),
      longitude: longitude == null && nullToAbsent
          ? const Value.absent()
          : Value(longitude),
      geofenceRadiusM: geofenceRadiusM == null && nullToAbsent
          ? const Value.absent()
          : Value(geofenceRadiusM),
      timezone: Value(timezone),
      attributes: Value(attributes),
      active: Value(active),
      own: Value(own),
      fetchGeneration: fetchGeneration == null && nullToAbsent
          ? const Value.absent()
          : Value(fetchGeneration),
    );
  }

  factory OutletRow.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return OutletRow(
      id: serializer.fromJson<String>(json['id']),
      externalCode: serializer.fromJson<String>(json['externalCode']),
      name: serializer.fromJson<String>(json['name']),
      publicName: serializer.fromJson<String?>(json['publicName']),
      address: serializer.fromJson<String?>(json['address']),
      city: serializer.fromJson<String?>(json['city']),
      region: serializer.fromJson<String?>(json['region']),
      chain: serializer.fromJson<String?>(json['chain']),
      channel: serializer.fromJson<String?>(json['channel']),
      latitude: serializer.fromJson<double?>(json['latitude']),
      longitude: serializer.fromJson<double?>(json['longitude']),
      geofenceRadiusM: serializer.fromJson<int?>(json['geofenceRadiusM']),
      timezone: serializer.fromJson<String>(json['timezone']),
      attributes: serializer.fromJson<String>(json['attributes']),
      active: serializer.fromJson<bool>(json['active']),
      own: serializer.fromJson<bool>(json['own']),
      fetchGeneration: serializer.fromJson<int?>(json['fetchGeneration']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'externalCode': serializer.toJson<String>(externalCode),
      'name': serializer.toJson<String>(name),
      'publicName': serializer.toJson<String?>(publicName),
      'address': serializer.toJson<String?>(address),
      'city': serializer.toJson<String?>(city),
      'region': serializer.toJson<String?>(region),
      'chain': serializer.toJson<String?>(chain),
      'channel': serializer.toJson<String?>(channel),
      'latitude': serializer.toJson<double?>(latitude),
      'longitude': serializer.toJson<double?>(longitude),
      'geofenceRadiusM': serializer.toJson<int?>(geofenceRadiusM),
      'timezone': serializer.toJson<String>(timezone),
      'attributes': serializer.toJson<String>(attributes),
      'active': serializer.toJson<bool>(active),
      'own': serializer.toJson<bool>(own),
      'fetchGeneration': serializer.toJson<int?>(fetchGeneration),
    };
  }

  OutletRow copyWith({
    String? id,
    String? externalCode,
    String? name,
    Value<String?> publicName = const Value.absent(),
    Value<String?> address = const Value.absent(),
    Value<String?> city = const Value.absent(),
    Value<String?> region = const Value.absent(),
    Value<String?> chain = const Value.absent(),
    Value<String?> channel = const Value.absent(),
    Value<double?> latitude = const Value.absent(),
    Value<double?> longitude = const Value.absent(),
    Value<int?> geofenceRadiusM = const Value.absent(),
    String? timezone,
    String? attributes,
    bool? active,
    bool? own,
    Value<int?> fetchGeneration = const Value.absent(),
  }) => OutletRow(
    id: id ?? this.id,
    externalCode: externalCode ?? this.externalCode,
    name: name ?? this.name,
    publicName: publicName.present ? publicName.value : this.publicName,
    address: address.present ? address.value : this.address,
    city: city.present ? city.value : this.city,
    region: region.present ? region.value : this.region,
    chain: chain.present ? chain.value : this.chain,
    channel: channel.present ? channel.value : this.channel,
    latitude: latitude.present ? latitude.value : this.latitude,
    longitude: longitude.present ? longitude.value : this.longitude,
    geofenceRadiusM: geofenceRadiusM.present
        ? geofenceRadiusM.value
        : this.geofenceRadiusM,
    timezone: timezone ?? this.timezone,
    attributes: attributes ?? this.attributes,
    active: active ?? this.active,
    own: own ?? this.own,
    fetchGeneration: fetchGeneration.present
        ? fetchGeneration.value
        : this.fetchGeneration,
  );
  OutletRow copyWithCompanion(OutletsCompanion data) {
    return OutletRow(
      id: data.id.present ? data.id.value : this.id,
      externalCode: data.externalCode.present
          ? data.externalCode.value
          : this.externalCode,
      name: data.name.present ? data.name.value : this.name,
      publicName: data.publicName.present
          ? data.publicName.value
          : this.publicName,
      address: data.address.present ? data.address.value : this.address,
      city: data.city.present ? data.city.value : this.city,
      region: data.region.present ? data.region.value : this.region,
      chain: data.chain.present ? data.chain.value : this.chain,
      channel: data.channel.present ? data.channel.value : this.channel,
      latitude: data.latitude.present ? data.latitude.value : this.latitude,
      longitude: data.longitude.present ? data.longitude.value : this.longitude,
      geofenceRadiusM: data.geofenceRadiusM.present
          ? data.geofenceRadiusM.value
          : this.geofenceRadiusM,
      timezone: data.timezone.present ? data.timezone.value : this.timezone,
      attributes: data.attributes.present
          ? data.attributes.value
          : this.attributes,
      active: data.active.present ? data.active.value : this.active,
      own: data.own.present ? data.own.value : this.own,
      fetchGeneration: data.fetchGeneration.present
          ? data.fetchGeneration.value
          : this.fetchGeneration,
    );
  }

  @override
  String toString() {
    return (StringBuffer('OutletRow(')
          ..write('id: $id, ')
          ..write('externalCode: $externalCode, ')
          ..write('name: $name, ')
          ..write('publicName: $publicName, ')
          ..write('address: $address, ')
          ..write('city: $city, ')
          ..write('region: $region, ')
          ..write('chain: $chain, ')
          ..write('channel: $channel, ')
          ..write('latitude: $latitude, ')
          ..write('longitude: $longitude, ')
          ..write('geofenceRadiusM: $geofenceRadiusM, ')
          ..write('timezone: $timezone, ')
          ..write('attributes: $attributes, ')
          ..write('active: $active, ')
          ..write('own: $own, ')
          ..write('fetchGeneration: $fetchGeneration')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    id,
    externalCode,
    name,
    publicName,
    address,
    city,
    region,
    chain,
    channel,
    latitude,
    longitude,
    geofenceRadiusM,
    timezone,
    attributes,
    active,
    own,
    fetchGeneration,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is OutletRow &&
          other.id == this.id &&
          other.externalCode == this.externalCode &&
          other.name == this.name &&
          other.publicName == this.publicName &&
          other.address == this.address &&
          other.city == this.city &&
          other.region == this.region &&
          other.chain == this.chain &&
          other.channel == this.channel &&
          other.latitude == this.latitude &&
          other.longitude == this.longitude &&
          other.geofenceRadiusM == this.geofenceRadiusM &&
          other.timezone == this.timezone &&
          other.attributes == this.attributes &&
          other.active == this.active &&
          other.own == this.own &&
          other.fetchGeneration == this.fetchGeneration);
}

class OutletsCompanion extends UpdateCompanion<OutletRow> {
  final Value<String> id;
  final Value<String> externalCode;
  final Value<String> name;
  final Value<String?> publicName;
  final Value<String?> address;
  final Value<String?> city;
  final Value<String?> region;
  final Value<String?> chain;
  final Value<String?> channel;
  final Value<double?> latitude;
  final Value<double?> longitude;
  final Value<int?> geofenceRadiusM;
  final Value<String> timezone;
  final Value<String> attributes;
  final Value<bool> active;
  final Value<bool> own;
  final Value<int?> fetchGeneration;
  final Value<int> rowid;
  const OutletsCompanion({
    this.id = const Value.absent(),
    this.externalCode = const Value.absent(),
    this.name = const Value.absent(),
    this.publicName = const Value.absent(),
    this.address = const Value.absent(),
    this.city = const Value.absent(),
    this.region = const Value.absent(),
    this.chain = const Value.absent(),
    this.channel = const Value.absent(),
    this.latitude = const Value.absent(),
    this.longitude = const Value.absent(),
    this.geofenceRadiusM = const Value.absent(),
    this.timezone = const Value.absent(),
    this.attributes = const Value.absent(),
    this.active = const Value.absent(),
    this.own = const Value.absent(),
    this.fetchGeneration = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  OutletsCompanion.insert({
    required String id,
    required String externalCode,
    required String name,
    this.publicName = const Value.absent(),
    this.address = const Value.absent(),
    this.city = const Value.absent(),
    this.region = const Value.absent(),
    this.chain = const Value.absent(),
    this.channel = const Value.absent(),
    this.latitude = const Value.absent(),
    this.longitude = const Value.absent(),
    this.geofenceRadiusM = const Value.absent(),
    required String timezone,
    required String attributes,
    required bool active,
    this.own = const Value.absent(),
    this.fetchGeneration = const Value.absent(),
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       externalCode = Value(externalCode),
       name = Value(name),
       timezone = Value(timezone),
       attributes = Value(attributes),
       active = Value(active);
  static Insertable<OutletRow> custom({
    Expression<String>? id,
    Expression<String>? externalCode,
    Expression<String>? name,
    Expression<String>? publicName,
    Expression<String>? address,
    Expression<String>? city,
    Expression<String>? region,
    Expression<String>? chain,
    Expression<String>? channel,
    Expression<double>? latitude,
    Expression<double>? longitude,
    Expression<int>? geofenceRadiusM,
    Expression<String>? timezone,
    Expression<String>? attributes,
    Expression<bool>? active,
    Expression<bool>? own,
    Expression<int>? fetchGeneration,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (externalCode != null) 'external_code': externalCode,
      if (name != null) 'name': name,
      if (publicName != null) 'public_name': publicName,
      if (address != null) 'address': address,
      if (city != null) 'city': city,
      if (region != null) 'region': region,
      if (chain != null) 'chain': chain,
      if (channel != null) 'channel': channel,
      if (latitude != null) 'latitude': latitude,
      if (longitude != null) 'longitude': longitude,
      if (geofenceRadiusM != null) 'geofence_radius_m': geofenceRadiusM,
      if (timezone != null) 'timezone': timezone,
      if (attributes != null) 'attributes': attributes,
      if (active != null) 'active': active,
      if (own != null) 'own': own,
      if (fetchGeneration != null) 'fetch_generation': fetchGeneration,
      if (rowid != null) 'rowid': rowid,
    });
  }

  OutletsCompanion copyWith({
    Value<String>? id,
    Value<String>? externalCode,
    Value<String>? name,
    Value<String?>? publicName,
    Value<String?>? address,
    Value<String?>? city,
    Value<String?>? region,
    Value<String?>? chain,
    Value<String?>? channel,
    Value<double?>? latitude,
    Value<double?>? longitude,
    Value<int?>? geofenceRadiusM,
    Value<String>? timezone,
    Value<String>? attributes,
    Value<bool>? active,
    Value<bool>? own,
    Value<int?>? fetchGeneration,
    Value<int>? rowid,
  }) {
    return OutletsCompanion(
      id: id ?? this.id,
      externalCode: externalCode ?? this.externalCode,
      name: name ?? this.name,
      publicName: publicName ?? this.publicName,
      address: address ?? this.address,
      city: city ?? this.city,
      region: region ?? this.region,
      chain: chain ?? this.chain,
      channel: channel ?? this.channel,
      latitude: latitude ?? this.latitude,
      longitude: longitude ?? this.longitude,
      geofenceRadiusM: geofenceRadiusM ?? this.geofenceRadiusM,
      timezone: timezone ?? this.timezone,
      attributes: attributes ?? this.attributes,
      active: active ?? this.active,
      own: own ?? this.own,
      fetchGeneration: fetchGeneration ?? this.fetchGeneration,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (externalCode.present) {
      map['external_code'] = Variable<String>(externalCode.value);
    }
    if (name.present) {
      map['name'] = Variable<String>(name.value);
    }
    if (publicName.present) {
      map['public_name'] = Variable<String>(publicName.value);
    }
    if (address.present) {
      map['address'] = Variable<String>(address.value);
    }
    if (city.present) {
      map['city'] = Variable<String>(city.value);
    }
    if (region.present) {
      map['region'] = Variable<String>(region.value);
    }
    if (chain.present) {
      map['chain'] = Variable<String>(chain.value);
    }
    if (channel.present) {
      map['channel'] = Variable<String>(channel.value);
    }
    if (latitude.present) {
      map['latitude'] = Variable<double>(latitude.value);
    }
    if (longitude.present) {
      map['longitude'] = Variable<double>(longitude.value);
    }
    if (geofenceRadiusM.present) {
      map['geofence_radius_m'] = Variable<int>(geofenceRadiusM.value);
    }
    if (timezone.present) {
      map['timezone'] = Variable<String>(timezone.value);
    }
    if (attributes.present) {
      map['attributes'] = Variable<String>(attributes.value);
    }
    if (active.present) {
      map['active'] = Variable<bool>(active.value);
    }
    if (own.present) {
      map['own'] = Variable<bool>(own.value);
    }
    if (fetchGeneration.present) {
      map['fetch_generation'] = Variable<int>(fetchGeneration.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('OutletsCompanion(')
          ..write('id: $id, ')
          ..write('externalCode: $externalCode, ')
          ..write('name: $name, ')
          ..write('publicName: $publicName, ')
          ..write('address: $address, ')
          ..write('city: $city, ')
          ..write('region: $region, ')
          ..write('chain: $chain, ')
          ..write('channel: $channel, ')
          ..write('latitude: $latitude, ')
          ..write('longitude: $longitude, ')
          ..write('geofenceRadiusM: $geofenceRadiusM, ')
          ..write('timezone: $timezone, ')
          ..write('attributes: $attributes, ')
          ..write('active: $active, ')
          ..write('own: $own, ')
          ..write('fetchGeneration: $fetchGeneration, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $ProductsTable extends Products
    with TableInfo<$ProductsTable, ProductRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $ProductsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _externalCodeMeta = const VerificationMeta(
    'externalCode',
  );
  @override
  late final GeneratedColumn<String> externalCode = GeneratedColumn<String>(
    'external_code',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _nameMeta = const VerificationMeta('name');
  @override
  late final GeneratedColumn<String> name = GeneratedColumn<String>(
    'name',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _brandMeta = const VerificationMeta('brand');
  @override
  late final GeneratedColumn<String> brand = GeneratedColumn<String>(
    'brand',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _categoryMeta = const VerificationMeta(
    'category',
  );
  @override
  late final GeneratedColumn<String> category = GeneratedColumn<String>(
    'category',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _attributesMeta = const VerificationMeta(
    'attributes',
  );
  @override
  late final GeneratedColumn<String> attributes = GeneratedColumn<String>(
    'attributes',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _weightKgMeta = const VerificationMeta(
    'weightKg',
  );
  @override
  late final GeneratedColumn<String> weightKg = GeneratedColumn<String>(
    'weight_kg',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
    defaultValue: const Constant('0'),
  );
  static const VerificationMeta _vatRateMeta = const VerificationMeta(
    'vatRate',
  );
  @override
  late final GeneratedColumn<String> vatRate = GeneratedColumn<String>(
    'vat_rate',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _activeMeta = const VerificationMeta('active');
  @override
  late final GeneratedColumn<bool> active = GeneratedColumn<bool>(
    'active',
    aliasedName,
    false,
    type: DriftSqlType.bool,
    requiredDuringInsert: true,
    defaultConstraints: GeneratedColumn.constraintIsAlways(
      'CHECK ("active" IN (0, 1))',
    ),
  );
  static const VerificationMeta _fetchGenerationMeta = const VerificationMeta(
    'fetchGeneration',
  );
  @override
  late final GeneratedColumn<int> fetchGeneration = GeneratedColumn<int>(
    'fetch_generation',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    externalCode,
    name,
    brand,
    category,
    attributes,
    weightKg,
    vatRate,
    active,
    fetchGeneration,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'products';
  @override
  VerificationContext validateIntegrity(
    Insertable<ProductRow> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('external_code')) {
      context.handle(
        _externalCodeMeta,
        externalCode.isAcceptableOrUnknown(
          data['external_code']!,
          _externalCodeMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_externalCodeMeta);
    }
    if (data.containsKey('name')) {
      context.handle(
        _nameMeta,
        name.isAcceptableOrUnknown(data['name']!, _nameMeta),
      );
    } else if (isInserting) {
      context.missing(_nameMeta);
    }
    if (data.containsKey('brand')) {
      context.handle(
        _brandMeta,
        brand.isAcceptableOrUnknown(data['brand']!, _brandMeta),
      );
    }
    if (data.containsKey('category')) {
      context.handle(
        _categoryMeta,
        category.isAcceptableOrUnknown(data['category']!, _categoryMeta),
      );
    }
    if (data.containsKey('attributes')) {
      context.handle(
        _attributesMeta,
        attributes.isAcceptableOrUnknown(data['attributes']!, _attributesMeta),
      );
    } else if (isInserting) {
      context.missing(_attributesMeta);
    }
    if (data.containsKey('weight_kg')) {
      context.handle(
        _weightKgMeta,
        weightKg.isAcceptableOrUnknown(data['weight_kg']!, _weightKgMeta),
      );
    }
    if (data.containsKey('vat_rate')) {
      context.handle(
        _vatRateMeta,
        vatRate.isAcceptableOrUnknown(data['vat_rate']!, _vatRateMeta),
      );
    }
    if (data.containsKey('active')) {
      context.handle(
        _activeMeta,
        active.isAcceptableOrUnknown(data['active']!, _activeMeta),
      );
    } else if (isInserting) {
      context.missing(_activeMeta);
    }
    if (data.containsKey('fetch_generation')) {
      context.handle(
        _fetchGenerationMeta,
        fetchGeneration.isAcceptableOrUnknown(
          data['fetch_generation']!,
          _fetchGenerationMeta,
        ),
      );
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  ProductRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return ProductRow(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      externalCode: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}external_code'],
      )!,
      name: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}name'],
      )!,
      brand: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}brand'],
      ),
      category: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}category'],
      ),
      attributes: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}attributes'],
      )!,
      weightKg: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}weight_kg'],
      )!,
      vatRate: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}vat_rate'],
      ),
      active: attachedDatabase.typeMapping.read(
        DriftSqlType.bool,
        data['${effectivePrefix}active'],
      )!,
      fetchGeneration: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}fetch_generation'],
      ),
    );
  }

  @override
  $ProductsTable createAlias(String alias) {
    return $ProductsTable(attachedDatabase, alias);
  }
}

class ProductRow extends DataClass implements Insertable<ProductRow> {
  final String id;
  final String externalCode;
  final String name;
  final String? brand;
  final String? category;

  /// JSON object «key → string».
  final String attributes;

  /// Weight of one unit, kg, decimal string; `0` — unknown (schema 11, ADR-0131 p. 1).
  final String weightKg;

  /// VAT rate of the SKU, %; null — the rate of the project (ADR-0127 p. 5).
  final String? vatRate;
  final bool active;

  /// The full fetch of the stream that last delivered this row (see [SyncState.fullFetch]).
  final int? fetchGeneration;
  const ProductRow({
    required this.id,
    required this.externalCode,
    required this.name,
    this.brand,
    this.category,
    required this.attributes,
    required this.weightKg,
    this.vatRate,
    required this.active,
    this.fetchGeneration,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['external_code'] = Variable<String>(externalCode);
    map['name'] = Variable<String>(name);
    if (!nullToAbsent || brand != null) {
      map['brand'] = Variable<String>(brand);
    }
    if (!nullToAbsent || category != null) {
      map['category'] = Variable<String>(category);
    }
    map['attributes'] = Variable<String>(attributes);
    map['weight_kg'] = Variable<String>(weightKg);
    if (!nullToAbsent || vatRate != null) {
      map['vat_rate'] = Variable<String>(vatRate);
    }
    map['active'] = Variable<bool>(active);
    if (!nullToAbsent || fetchGeneration != null) {
      map['fetch_generation'] = Variable<int>(fetchGeneration);
    }
    return map;
  }

  ProductsCompanion toCompanion(bool nullToAbsent) {
    return ProductsCompanion(
      id: Value(id),
      externalCode: Value(externalCode),
      name: Value(name),
      brand: brand == null && nullToAbsent
          ? const Value.absent()
          : Value(brand),
      category: category == null && nullToAbsent
          ? const Value.absent()
          : Value(category),
      attributes: Value(attributes),
      weightKg: Value(weightKg),
      vatRate: vatRate == null && nullToAbsent
          ? const Value.absent()
          : Value(vatRate),
      active: Value(active),
      fetchGeneration: fetchGeneration == null && nullToAbsent
          ? const Value.absent()
          : Value(fetchGeneration),
    );
  }

  factory ProductRow.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return ProductRow(
      id: serializer.fromJson<String>(json['id']),
      externalCode: serializer.fromJson<String>(json['externalCode']),
      name: serializer.fromJson<String>(json['name']),
      brand: serializer.fromJson<String?>(json['brand']),
      category: serializer.fromJson<String?>(json['category']),
      attributes: serializer.fromJson<String>(json['attributes']),
      weightKg: serializer.fromJson<String>(json['weightKg']),
      vatRate: serializer.fromJson<String?>(json['vatRate']),
      active: serializer.fromJson<bool>(json['active']),
      fetchGeneration: serializer.fromJson<int?>(json['fetchGeneration']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'externalCode': serializer.toJson<String>(externalCode),
      'name': serializer.toJson<String>(name),
      'brand': serializer.toJson<String?>(brand),
      'category': serializer.toJson<String?>(category),
      'attributes': serializer.toJson<String>(attributes),
      'weightKg': serializer.toJson<String>(weightKg),
      'vatRate': serializer.toJson<String?>(vatRate),
      'active': serializer.toJson<bool>(active),
      'fetchGeneration': serializer.toJson<int?>(fetchGeneration),
    };
  }

  ProductRow copyWith({
    String? id,
    String? externalCode,
    String? name,
    Value<String?> brand = const Value.absent(),
    Value<String?> category = const Value.absent(),
    String? attributes,
    String? weightKg,
    Value<String?> vatRate = const Value.absent(),
    bool? active,
    Value<int?> fetchGeneration = const Value.absent(),
  }) => ProductRow(
    id: id ?? this.id,
    externalCode: externalCode ?? this.externalCode,
    name: name ?? this.name,
    brand: brand.present ? brand.value : this.brand,
    category: category.present ? category.value : this.category,
    attributes: attributes ?? this.attributes,
    weightKg: weightKg ?? this.weightKg,
    vatRate: vatRate.present ? vatRate.value : this.vatRate,
    active: active ?? this.active,
    fetchGeneration: fetchGeneration.present
        ? fetchGeneration.value
        : this.fetchGeneration,
  );
  ProductRow copyWithCompanion(ProductsCompanion data) {
    return ProductRow(
      id: data.id.present ? data.id.value : this.id,
      externalCode: data.externalCode.present
          ? data.externalCode.value
          : this.externalCode,
      name: data.name.present ? data.name.value : this.name,
      brand: data.brand.present ? data.brand.value : this.brand,
      category: data.category.present ? data.category.value : this.category,
      attributes: data.attributes.present
          ? data.attributes.value
          : this.attributes,
      weightKg: data.weightKg.present ? data.weightKg.value : this.weightKg,
      vatRate: data.vatRate.present ? data.vatRate.value : this.vatRate,
      active: data.active.present ? data.active.value : this.active,
      fetchGeneration: data.fetchGeneration.present
          ? data.fetchGeneration.value
          : this.fetchGeneration,
    );
  }

  @override
  String toString() {
    return (StringBuffer('ProductRow(')
          ..write('id: $id, ')
          ..write('externalCode: $externalCode, ')
          ..write('name: $name, ')
          ..write('brand: $brand, ')
          ..write('category: $category, ')
          ..write('attributes: $attributes, ')
          ..write('weightKg: $weightKg, ')
          ..write('vatRate: $vatRate, ')
          ..write('active: $active, ')
          ..write('fetchGeneration: $fetchGeneration')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    id,
    externalCode,
    name,
    brand,
    category,
    attributes,
    weightKg,
    vatRate,
    active,
    fetchGeneration,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is ProductRow &&
          other.id == this.id &&
          other.externalCode == this.externalCode &&
          other.name == this.name &&
          other.brand == this.brand &&
          other.category == this.category &&
          other.attributes == this.attributes &&
          other.weightKg == this.weightKg &&
          other.vatRate == this.vatRate &&
          other.active == this.active &&
          other.fetchGeneration == this.fetchGeneration);
}

class ProductsCompanion extends UpdateCompanion<ProductRow> {
  final Value<String> id;
  final Value<String> externalCode;
  final Value<String> name;
  final Value<String?> brand;
  final Value<String?> category;
  final Value<String> attributes;
  final Value<String> weightKg;
  final Value<String?> vatRate;
  final Value<bool> active;
  final Value<int?> fetchGeneration;
  final Value<int> rowid;
  const ProductsCompanion({
    this.id = const Value.absent(),
    this.externalCode = const Value.absent(),
    this.name = const Value.absent(),
    this.brand = const Value.absent(),
    this.category = const Value.absent(),
    this.attributes = const Value.absent(),
    this.weightKg = const Value.absent(),
    this.vatRate = const Value.absent(),
    this.active = const Value.absent(),
    this.fetchGeneration = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  ProductsCompanion.insert({
    required String id,
    required String externalCode,
    required String name,
    this.brand = const Value.absent(),
    this.category = const Value.absent(),
    required String attributes,
    this.weightKg = const Value.absent(),
    this.vatRate = const Value.absent(),
    required bool active,
    this.fetchGeneration = const Value.absent(),
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       externalCode = Value(externalCode),
       name = Value(name),
       attributes = Value(attributes),
       active = Value(active);
  static Insertable<ProductRow> custom({
    Expression<String>? id,
    Expression<String>? externalCode,
    Expression<String>? name,
    Expression<String>? brand,
    Expression<String>? category,
    Expression<String>? attributes,
    Expression<String>? weightKg,
    Expression<String>? vatRate,
    Expression<bool>? active,
    Expression<int>? fetchGeneration,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (externalCode != null) 'external_code': externalCode,
      if (name != null) 'name': name,
      if (brand != null) 'brand': brand,
      if (category != null) 'category': category,
      if (attributes != null) 'attributes': attributes,
      if (weightKg != null) 'weight_kg': weightKg,
      if (vatRate != null) 'vat_rate': vatRate,
      if (active != null) 'active': active,
      if (fetchGeneration != null) 'fetch_generation': fetchGeneration,
      if (rowid != null) 'rowid': rowid,
    });
  }

  ProductsCompanion copyWith({
    Value<String>? id,
    Value<String>? externalCode,
    Value<String>? name,
    Value<String?>? brand,
    Value<String?>? category,
    Value<String>? attributes,
    Value<String>? weightKg,
    Value<String?>? vatRate,
    Value<bool>? active,
    Value<int?>? fetchGeneration,
    Value<int>? rowid,
  }) {
    return ProductsCompanion(
      id: id ?? this.id,
      externalCode: externalCode ?? this.externalCode,
      name: name ?? this.name,
      brand: brand ?? this.brand,
      category: category ?? this.category,
      attributes: attributes ?? this.attributes,
      weightKg: weightKg ?? this.weightKg,
      vatRate: vatRate ?? this.vatRate,
      active: active ?? this.active,
      fetchGeneration: fetchGeneration ?? this.fetchGeneration,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (externalCode.present) {
      map['external_code'] = Variable<String>(externalCode.value);
    }
    if (name.present) {
      map['name'] = Variable<String>(name.value);
    }
    if (brand.present) {
      map['brand'] = Variable<String>(brand.value);
    }
    if (category.present) {
      map['category'] = Variable<String>(category.value);
    }
    if (attributes.present) {
      map['attributes'] = Variable<String>(attributes.value);
    }
    if (weightKg.present) {
      map['weight_kg'] = Variable<String>(weightKg.value);
    }
    if (vatRate.present) {
      map['vat_rate'] = Variable<String>(vatRate.value);
    }
    if (active.present) {
      map['active'] = Variable<bool>(active.value);
    }
    if (fetchGeneration.present) {
      map['fetch_generation'] = Variable<int>(fetchGeneration.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('ProductsCompanion(')
          ..write('id: $id, ')
          ..write('externalCode: $externalCode, ')
          ..write('name: $name, ')
          ..write('brand: $brand, ')
          ..write('category: $category, ')
          ..write('attributes: $attributes, ')
          ..write('weightKg: $weightKg, ')
          ..write('vatRate: $vatRate, ')
          ..write('active: $active, ')
          ..write('fetchGeneration: $fetchGeneration, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $ProductListsTable extends ProductLists
    with TableInfo<$ProductListsTable, ProductListRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $ProductListsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _keyMeta = const VerificationMeta('key');
  @override
  late final GeneratedColumn<String> key = GeneratedColumn<String>(
    'key',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _nameMeta = const VerificationMeta('name');
  @override
  late final GeneratedColumn<String> name = GeneratedColumn<String>(
    'name',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _kindMeta = const VerificationMeta('kind');
  @override
  late final GeneratedColumn<String> kind = GeneratedColumn<String>(
    'kind',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _activeMeta = const VerificationMeta('active');
  @override
  late final GeneratedColumn<bool> active = GeneratedColumn<bool>(
    'active',
    aliasedName,
    false,
    type: DriftSqlType.bool,
    requiredDuringInsert: true,
    defaultConstraints: GeneratedColumn.constraintIsAlways(
      'CHECK ("active" IN (0, 1))',
    ),
  );
  static const VerificationMeta _productIdsMeta = const VerificationMeta(
    'productIds',
  );
  @override
  late final GeneratedColumn<String> productIds = GeneratedColumn<String>(
    'product_ids',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _fetchGenerationMeta = const VerificationMeta(
    'fetchGeneration',
  );
  @override
  late final GeneratedColumn<int> fetchGeneration = GeneratedColumn<int>(
    'fetch_generation',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    key,
    name,
    kind,
    active,
    productIds,
    fetchGeneration,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'product_lists';
  @override
  VerificationContext validateIntegrity(
    Insertable<ProductListRow> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('key')) {
      context.handle(
        _keyMeta,
        key.isAcceptableOrUnknown(data['key']!, _keyMeta),
      );
    } else if (isInserting) {
      context.missing(_keyMeta);
    }
    if (data.containsKey('name')) {
      context.handle(
        _nameMeta,
        name.isAcceptableOrUnknown(data['name']!, _nameMeta),
      );
    } else if (isInserting) {
      context.missing(_nameMeta);
    }
    if (data.containsKey('kind')) {
      context.handle(
        _kindMeta,
        kind.isAcceptableOrUnknown(data['kind']!, _kindMeta),
      );
    } else if (isInserting) {
      context.missing(_kindMeta);
    }
    if (data.containsKey('active')) {
      context.handle(
        _activeMeta,
        active.isAcceptableOrUnknown(data['active']!, _activeMeta),
      );
    } else if (isInserting) {
      context.missing(_activeMeta);
    }
    if (data.containsKey('product_ids')) {
      context.handle(
        _productIdsMeta,
        productIds.isAcceptableOrUnknown(data['product_ids']!, _productIdsMeta),
      );
    } else if (isInserting) {
      context.missing(_productIdsMeta);
    }
    if (data.containsKey('fetch_generation')) {
      context.handle(
        _fetchGenerationMeta,
        fetchGeneration.isAcceptableOrUnknown(
          data['fetch_generation']!,
          _fetchGenerationMeta,
        ),
      );
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  ProductListRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return ProductListRow(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      key: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}key'],
      )!,
      name: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}name'],
      )!,
      kind: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}kind'],
      )!,
      active: attachedDatabase.typeMapping.read(
        DriftSqlType.bool,
        data['${effectivePrefix}active'],
      )!,
      productIds: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}product_ids'],
      )!,
      fetchGeneration: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}fetch_generation'],
      ),
    );
  }

  @override
  $ProductListsTable createAlias(String alias) {
    return $ProductListsTable(attachedDatabase, alias);
  }
}

class ProductListRow extends DataClass implements Insertable<ProductListRow> {
  final String id;

  /// The key `repeat.product_list` refers to.
  final String key;
  final String name;

  /// `static` or `matrix`.
  final String kind;
  final bool active;

  /// SKU of a static list, JSON array of ids; empty for a matrix (its rows are [OutletAssortment]).
  final String productIds;

  /// The full fetch of the stream that last delivered this row (see [SyncState.fullFetch]).
  final int? fetchGeneration;
  const ProductListRow({
    required this.id,
    required this.key,
    required this.name,
    required this.kind,
    required this.active,
    required this.productIds,
    this.fetchGeneration,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['key'] = Variable<String>(key);
    map['name'] = Variable<String>(name);
    map['kind'] = Variable<String>(kind);
    map['active'] = Variable<bool>(active);
    map['product_ids'] = Variable<String>(productIds);
    if (!nullToAbsent || fetchGeneration != null) {
      map['fetch_generation'] = Variable<int>(fetchGeneration);
    }
    return map;
  }

  ProductListsCompanion toCompanion(bool nullToAbsent) {
    return ProductListsCompanion(
      id: Value(id),
      key: Value(key),
      name: Value(name),
      kind: Value(kind),
      active: Value(active),
      productIds: Value(productIds),
      fetchGeneration: fetchGeneration == null && nullToAbsent
          ? const Value.absent()
          : Value(fetchGeneration),
    );
  }

  factory ProductListRow.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return ProductListRow(
      id: serializer.fromJson<String>(json['id']),
      key: serializer.fromJson<String>(json['key']),
      name: serializer.fromJson<String>(json['name']),
      kind: serializer.fromJson<String>(json['kind']),
      active: serializer.fromJson<bool>(json['active']),
      productIds: serializer.fromJson<String>(json['productIds']),
      fetchGeneration: serializer.fromJson<int?>(json['fetchGeneration']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'key': serializer.toJson<String>(key),
      'name': serializer.toJson<String>(name),
      'kind': serializer.toJson<String>(kind),
      'active': serializer.toJson<bool>(active),
      'productIds': serializer.toJson<String>(productIds),
      'fetchGeneration': serializer.toJson<int?>(fetchGeneration),
    };
  }

  ProductListRow copyWith({
    String? id,
    String? key,
    String? name,
    String? kind,
    bool? active,
    String? productIds,
    Value<int?> fetchGeneration = const Value.absent(),
  }) => ProductListRow(
    id: id ?? this.id,
    key: key ?? this.key,
    name: name ?? this.name,
    kind: kind ?? this.kind,
    active: active ?? this.active,
    productIds: productIds ?? this.productIds,
    fetchGeneration: fetchGeneration.present
        ? fetchGeneration.value
        : this.fetchGeneration,
  );
  ProductListRow copyWithCompanion(ProductListsCompanion data) {
    return ProductListRow(
      id: data.id.present ? data.id.value : this.id,
      key: data.key.present ? data.key.value : this.key,
      name: data.name.present ? data.name.value : this.name,
      kind: data.kind.present ? data.kind.value : this.kind,
      active: data.active.present ? data.active.value : this.active,
      productIds: data.productIds.present
          ? data.productIds.value
          : this.productIds,
      fetchGeneration: data.fetchGeneration.present
          ? data.fetchGeneration.value
          : this.fetchGeneration,
    );
  }

  @override
  String toString() {
    return (StringBuffer('ProductListRow(')
          ..write('id: $id, ')
          ..write('key: $key, ')
          ..write('name: $name, ')
          ..write('kind: $kind, ')
          ..write('active: $active, ')
          ..write('productIds: $productIds, ')
          ..write('fetchGeneration: $fetchGeneration')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode =>
      Object.hash(id, key, name, kind, active, productIds, fetchGeneration);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is ProductListRow &&
          other.id == this.id &&
          other.key == this.key &&
          other.name == this.name &&
          other.kind == this.kind &&
          other.active == this.active &&
          other.productIds == this.productIds &&
          other.fetchGeneration == this.fetchGeneration);
}

class ProductListsCompanion extends UpdateCompanion<ProductListRow> {
  final Value<String> id;
  final Value<String> key;
  final Value<String> name;
  final Value<String> kind;
  final Value<bool> active;
  final Value<String> productIds;
  final Value<int?> fetchGeneration;
  final Value<int> rowid;
  const ProductListsCompanion({
    this.id = const Value.absent(),
    this.key = const Value.absent(),
    this.name = const Value.absent(),
    this.kind = const Value.absent(),
    this.active = const Value.absent(),
    this.productIds = const Value.absent(),
    this.fetchGeneration = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  ProductListsCompanion.insert({
    required String id,
    required String key,
    required String name,
    required String kind,
    required bool active,
    required String productIds,
    this.fetchGeneration = const Value.absent(),
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       key = Value(key),
       name = Value(name),
       kind = Value(kind),
       active = Value(active),
       productIds = Value(productIds);
  static Insertable<ProductListRow> custom({
    Expression<String>? id,
    Expression<String>? key,
    Expression<String>? name,
    Expression<String>? kind,
    Expression<bool>? active,
    Expression<String>? productIds,
    Expression<int>? fetchGeneration,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (key != null) 'key': key,
      if (name != null) 'name': name,
      if (kind != null) 'kind': kind,
      if (active != null) 'active': active,
      if (productIds != null) 'product_ids': productIds,
      if (fetchGeneration != null) 'fetch_generation': fetchGeneration,
      if (rowid != null) 'rowid': rowid,
    });
  }

  ProductListsCompanion copyWith({
    Value<String>? id,
    Value<String>? key,
    Value<String>? name,
    Value<String>? kind,
    Value<bool>? active,
    Value<String>? productIds,
    Value<int?>? fetchGeneration,
    Value<int>? rowid,
  }) {
    return ProductListsCompanion(
      id: id ?? this.id,
      key: key ?? this.key,
      name: name ?? this.name,
      kind: kind ?? this.kind,
      active: active ?? this.active,
      productIds: productIds ?? this.productIds,
      fetchGeneration: fetchGeneration ?? this.fetchGeneration,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (key.present) {
      map['key'] = Variable<String>(key.value);
    }
    if (name.present) {
      map['name'] = Variable<String>(name.value);
    }
    if (kind.present) {
      map['kind'] = Variable<String>(kind.value);
    }
    if (active.present) {
      map['active'] = Variable<bool>(active.value);
    }
    if (productIds.present) {
      map['product_ids'] = Variable<String>(productIds.value);
    }
    if (fetchGeneration.present) {
      map['fetch_generation'] = Variable<int>(fetchGeneration.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('ProductListsCompanion(')
          ..write('id: $id, ')
          ..write('key: $key, ')
          ..write('name: $name, ')
          ..write('kind: $kind, ')
          ..write('active: $active, ')
          ..write('productIds: $productIds, ')
          ..write('fetchGeneration: $fetchGeneration, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $OutletAssortmentTable extends OutletAssortment
    with TableInfo<$OutletAssortmentTable, AssortmentRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $OutletAssortmentTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _listIdMeta = const VerificationMeta('listId');
  @override
  late final GeneratedColumn<String> listId = GeneratedColumn<String>(
    'list_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _outletIdMeta = const VerificationMeta(
    'outletId',
  );
  @override
  late final GeneratedColumn<String> outletId = GeneratedColumn<String>(
    'outlet_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _productIdMeta = const VerificationMeta(
    'productId',
  );
  @override
  late final GeneratedColumn<String> productId = GeneratedColumn<String>(
    'product_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _fetchGenerationMeta = const VerificationMeta(
    'fetchGeneration',
  );
  @override
  late final GeneratedColumn<int> fetchGeneration = GeneratedColumn<int>(
    'fetch_generation',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    listId,
    outletId,
    productId,
    fetchGeneration,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'outlet_assortment';
  @override
  VerificationContext validateIntegrity(
    Insertable<AssortmentRow> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('list_id')) {
      context.handle(
        _listIdMeta,
        listId.isAcceptableOrUnknown(data['list_id']!, _listIdMeta),
      );
    } else if (isInserting) {
      context.missing(_listIdMeta);
    }
    if (data.containsKey('outlet_id')) {
      context.handle(
        _outletIdMeta,
        outletId.isAcceptableOrUnknown(data['outlet_id']!, _outletIdMeta),
      );
    } else if (isInserting) {
      context.missing(_outletIdMeta);
    }
    if (data.containsKey('product_id')) {
      context.handle(
        _productIdMeta,
        productId.isAcceptableOrUnknown(data['product_id']!, _productIdMeta),
      );
    } else if (isInserting) {
      context.missing(_productIdMeta);
    }
    if (data.containsKey('fetch_generation')) {
      context.handle(
        _fetchGenerationMeta,
        fetchGeneration.isAcceptableOrUnknown(
          data['fetch_generation']!,
          _fetchGenerationMeta,
        ),
      );
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  AssortmentRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return AssortmentRow(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      listId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}list_id'],
      )!,
      outletId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}outlet_id'],
      )!,
      productId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}product_id'],
      )!,
      fetchGeneration: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}fetch_generation'],
      ),
    );
  }

  @override
  $OutletAssortmentTable createAlias(String alias) {
    return $OutletAssortmentTable(attachedDatabase, alias);
  }
}

class AssortmentRow extends DataClass implements Insertable<AssortmentRow> {
  final String id;
  final String listId;
  final String outletId;
  final String productId;

  /// The full fetch of the stream that last delivered this row (see [SyncState.fullFetch]).
  final int? fetchGeneration;
  const AssortmentRow({
    required this.id,
    required this.listId,
    required this.outletId,
    required this.productId,
    this.fetchGeneration,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['list_id'] = Variable<String>(listId);
    map['outlet_id'] = Variable<String>(outletId);
    map['product_id'] = Variable<String>(productId);
    if (!nullToAbsent || fetchGeneration != null) {
      map['fetch_generation'] = Variable<int>(fetchGeneration);
    }
    return map;
  }

  OutletAssortmentCompanion toCompanion(bool nullToAbsent) {
    return OutletAssortmentCompanion(
      id: Value(id),
      listId: Value(listId),
      outletId: Value(outletId),
      productId: Value(productId),
      fetchGeneration: fetchGeneration == null && nullToAbsent
          ? const Value.absent()
          : Value(fetchGeneration),
    );
  }

  factory AssortmentRow.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return AssortmentRow(
      id: serializer.fromJson<String>(json['id']),
      listId: serializer.fromJson<String>(json['listId']),
      outletId: serializer.fromJson<String>(json['outletId']),
      productId: serializer.fromJson<String>(json['productId']),
      fetchGeneration: serializer.fromJson<int?>(json['fetchGeneration']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'listId': serializer.toJson<String>(listId),
      'outletId': serializer.toJson<String>(outletId),
      'productId': serializer.toJson<String>(productId),
      'fetchGeneration': serializer.toJson<int?>(fetchGeneration),
    };
  }

  AssortmentRow copyWith({
    String? id,
    String? listId,
    String? outletId,
    String? productId,
    Value<int?> fetchGeneration = const Value.absent(),
  }) => AssortmentRow(
    id: id ?? this.id,
    listId: listId ?? this.listId,
    outletId: outletId ?? this.outletId,
    productId: productId ?? this.productId,
    fetchGeneration: fetchGeneration.present
        ? fetchGeneration.value
        : this.fetchGeneration,
  );
  AssortmentRow copyWithCompanion(OutletAssortmentCompanion data) {
    return AssortmentRow(
      id: data.id.present ? data.id.value : this.id,
      listId: data.listId.present ? data.listId.value : this.listId,
      outletId: data.outletId.present ? data.outletId.value : this.outletId,
      productId: data.productId.present ? data.productId.value : this.productId,
      fetchGeneration: data.fetchGeneration.present
          ? data.fetchGeneration.value
          : this.fetchGeneration,
    );
  }

  @override
  String toString() {
    return (StringBuffer('AssortmentRow(')
          ..write('id: $id, ')
          ..write('listId: $listId, ')
          ..write('outletId: $outletId, ')
          ..write('productId: $productId, ')
          ..write('fetchGeneration: $fetchGeneration')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode =>
      Object.hash(id, listId, outletId, productId, fetchGeneration);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is AssortmentRow &&
          other.id == this.id &&
          other.listId == this.listId &&
          other.outletId == this.outletId &&
          other.productId == this.productId &&
          other.fetchGeneration == this.fetchGeneration);
}

class OutletAssortmentCompanion extends UpdateCompanion<AssortmentRow> {
  final Value<String> id;
  final Value<String> listId;
  final Value<String> outletId;
  final Value<String> productId;
  final Value<int?> fetchGeneration;
  final Value<int> rowid;
  const OutletAssortmentCompanion({
    this.id = const Value.absent(),
    this.listId = const Value.absent(),
    this.outletId = const Value.absent(),
    this.productId = const Value.absent(),
    this.fetchGeneration = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  OutletAssortmentCompanion.insert({
    required String id,
    required String listId,
    required String outletId,
    required String productId,
    this.fetchGeneration = const Value.absent(),
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       listId = Value(listId),
       outletId = Value(outletId),
       productId = Value(productId);
  static Insertable<AssortmentRow> custom({
    Expression<String>? id,
    Expression<String>? listId,
    Expression<String>? outletId,
    Expression<String>? productId,
    Expression<int>? fetchGeneration,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (listId != null) 'list_id': listId,
      if (outletId != null) 'outlet_id': outletId,
      if (productId != null) 'product_id': productId,
      if (fetchGeneration != null) 'fetch_generation': fetchGeneration,
      if (rowid != null) 'rowid': rowid,
    });
  }

  OutletAssortmentCompanion copyWith({
    Value<String>? id,
    Value<String>? listId,
    Value<String>? outletId,
    Value<String>? productId,
    Value<int?>? fetchGeneration,
    Value<int>? rowid,
  }) {
    return OutletAssortmentCompanion(
      id: id ?? this.id,
      listId: listId ?? this.listId,
      outletId: outletId ?? this.outletId,
      productId: productId ?? this.productId,
      fetchGeneration: fetchGeneration ?? this.fetchGeneration,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (listId.present) {
      map['list_id'] = Variable<String>(listId.value);
    }
    if (outletId.present) {
      map['outlet_id'] = Variable<String>(outletId.value);
    }
    if (productId.present) {
      map['product_id'] = Variable<String>(productId.value);
    }
    if (fetchGeneration.present) {
      map['fetch_generation'] = Variable<int>(fetchGeneration.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('OutletAssortmentCompanion(')
          ..write('id: $id, ')
          ..write('listId: $listId, ')
          ..write('outletId: $outletId, ')
          ..write('productId: $productId, ')
          ..write('fetchGeneration: $fetchGeneration, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $VisitPlansTable extends VisitPlans
    with TableInfo<$VisitPlansTable, PlannedVisitRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $VisitPlansTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _userIdMeta = const VerificationMeta('userId');
  @override
  late final GeneratedColumn<String> userId = GeneratedColumn<String>(
    'user_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _outletIdMeta = const VerificationMeta(
    'outletId',
  );
  @override
  late final GeneratedColumn<String> outletId = GeneratedColumn<String>(
    'outlet_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _dateMeta = const VerificationMeta('date');
  @override
  late final GeneratedColumn<String> date = GeneratedColumn<String>(
    'date',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _templateKeyMeta = const VerificationMeta(
    'templateKey',
  );
  @override
  late final GeneratedColumn<String> templateKey = GeneratedColumn<String>(
    'template_key',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _positionMeta = const VerificationMeta(
    'position',
  );
  @override
  late final GeneratedColumn<int> position = GeneratedColumn<int>(
    'position',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _fetchGenerationMeta = const VerificationMeta(
    'fetchGeneration',
  );
  @override
  late final GeneratedColumn<int> fetchGeneration = GeneratedColumn<int>(
    'fetch_generation',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    userId,
    outletId,
    date,
    templateKey,
    position,
    fetchGeneration,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'visit_plans';
  @override
  VerificationContext validateIntegrity(
    Insertable<PlannedVisitRow> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('user_id')) {
      context.handle(
        _userIdMeta,
        userId.isAcceptableOrUnknown(data['user_id']!, _userIdMeta),
      );
    }
    if (data.containsKey('outlet_id')) {
      context.handle(
        _outletIdMeta,
        outletId.isAcceptableOrUnknown(data['outlet_id']!, _outletIdMeta),
      );
    } else if (isInserting) {
      context.missing(_outletIdMeta);
    }
    if (data.containsKey('date')) {
      context.handle(
        _dateMeta,
        date.isAcceptableOrUnknown(data['date']!, _dateMeta),
      );
    } else if (isInserting) {
      context.missing(_dateMeta);
    }
    if (data.containsKey('template_key')) {
      context.handle(
        _templateKeyMeta,
        templateKey.isAcceptableOrUnknown(
          data['template_key']!,
          _templateKeyMeta,
        ),
      );
    }
    if (data.containsKey('position')) {
      context.handle(
        _positionMeta,
        position.isAcceptableOrUnknown(data['position']!, _positionMeta),
      );
    }
    if (data.containsKey('fetch_generation')) {
      context.handle(
        _fetchGenerationMeta,
        fetchGeneration.isAcceptableOrUnknown(
          data['fetch_generation']!,
          _fetchGenerationMeta,
        ),
      );
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  PlannedVisitRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return PlannedVisitRow(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      userId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}user_id'],
      ),
      outletId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}outlet_id'],
      )!,
      date: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}date'],
      )!,
      templateKey: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}template_key'],
      ),
      position: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}position'],
      ),
      fetchGeneration: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}fetch_generation'],
      ),
    );
  }

  @override
  $VisitPlansTable createAlias(String alias) {
    return $VisitPlansTable(attachedDatabase, alias);
  }
}

class PlannedVisitRow extends DataClass implements Insertable<PlannedVisitRow> {
  final String id;

  /// Whose plan it is: the user's own or, for a supervisor, a team member's (ADR-0056 p. 4). Schema
  /// 8 fills rows of an older build with the signed-in user (ADR-0059 p. 2).
  final String? userId;
  final String outletId;

  /// `YYYY-MM-DD` in the outlet's time zone.
  final String date;

  /// The template the plan names, if any (ADR-0039 p. 3).
  final String? templateKey;

  /// Order in the day; null after the ordered ones.
  final int? position;

  /// The full fetch of the stream that last delivered this row (see [SyncState.fullFetch]).
  final int? fetchGeneration;
  const PlannedVisitRow({
    required this.id,
    this.userId,
    required this.outletId,
    required this.date,
    this.templateKey,
    this.position,
    this.fetchGeneration,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    if (!nullToAbsent || userId != null) {
      map['user_id'] = Variable<String>(userId);
    }
    map['outlet_id'] = Variable<String>(outletId);
    map['date'] = Variable<String>(date);
    if (!nullToAbsent || templateKey != null) {
      map['template_key'] = Variable<String>(templateKey);
    }
    if (!nullToAbsent || position != null) {
      map['position'] = Variable<int>(position);
    }
    if (!nullToAbsent || fetchGeneration != null) {
      map['fetch_generation'] = Variable<int>(fetchGeneration);
    }
    return map;
  }

  VisitPlansCompanion toCompanion(bool nullToAbsent) {
    return VisitPlansCompanion(
      id: Value(id),
      userId: userId == null && nullToAbsent
          ? const Value.absent()
          : Value(userId),
      outletId: Value(outletId),
      date: Value(date),
      templateKey: templateKey == null && nullToAbsent
          ? const Value.absent()
          : Value(templateKey),
      position: position == null && nullToAbsent
          ? const Value.absent()
          : Value(position),
      fetchGeneration: fetchGeneration == null && nullToAbsent
          ? const Value.absent()
          : Value(fetchGeneration),
    );
  }

  factory PlannedVisitRow.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return PlannedVisitRow(
      id: serializer.fromJson<String>(json['id']),
      userId: serializer.fromJson<String?>(json['userId']),
      outletId: serializer.fromJson<String>(json['outletId']),
      date: serializer.fromJson<String>(json['date']),
      templateKey: serializer.fromJson<String?>(json['templateKey']),
      position: serializer.fromJson<int?>(json['position']),
      fetchGeneration: serializer.fromJson<int?>(json['fetchGeneration']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'userId': serializer.toJson<String?>(userId),
      'outletId': serializer.toJson<String>(outletId),
      'date': serializer.toJson<String>(date),
      'templateKey': serializer.toJson<String?>(templateKey),
      'position': serializer.toJson<int?>(position),
      'fetchGeneration': serializer.toJson<int?>(fetchGeneration),
    };
  }

  PlannedVisitRow copyWith({
    String? id,
    Value<String?> userId = const Value.absent(),
    String? outletId,
    String? date,
    Value<String?> templateKey = const Value.absent(),
    Value<int?> position = const Value.absent(),
    Value<int?> fetchGeneration = const Value.absent(),
  }) => PlannedVisitRow(
    id: id ?? this.id,
    userId: userId.present ? userId.value : this.userId,
    outletId: outletId ?? this.outletId,
    date: date ?? this.date,
    templateKey: templateKey.present ? templateKey.value : this.templateKey,
    position: position.present ? position.value : this.position,
    fetchGeneration: fetchGeneration.present
        ? fetchGeneration.value
        : this.fetchGeneration,
  );
  PlannedVisitRow copyWithCompanion(VisitPlansCompanion data) {
    return PlannedVisitRow(
      id: data.id.present ? data.id.value : this.id,
      userId: data.userId.present ? data.userId.value : this.userId,
      outletId: data.outletId.present ? data.outletId.value : this.outletId,
      date: data.date.present ? data.date.value : this.date,
      templateKey: data.templateKey.present
          ? data.templateKey.value
          : this.templateKey,
      position: data.position.present ? data.position.value : this.position,
      fetchGeneration: data.fetchGeneration.present
          ? data.fetchGeneration.value
          : this.fetchGeneration,
    );
  }

  @override
  String toString() {
    return (StringBuffer('PlannedVisitRow(')
          ..write('id: $id, ')
          ..write('userId: $userId, ')
          ..write('outletId: $outletId, ')
          ..write('date: $date, ')
          ..write('templateKey: $templateKey, ')
          ..write('position: $position, ')
          ..write('fetchGeneration: $fetchGeneration')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    id,
    userId,
    outletId,
    date,
    templateKey,
    position,
    fetchGeneration,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is PlannedVisitRow &&
          other.id == this.id &&
          other.userId == this.userId &&
          other.outletId == this.outletId &&
          other.date == this.date &&
          other.templateKey == this.templateKey &&
          other.position == this.position &&
          other.fetchGeneration == this.fetchGeneration);
}

class VisitPlansCompanion extends UpdateCompanion<PlannedVisitRow> {
  final Value<String> id;
  final Value<String?> userId;
  final Value<String> outletId;
  final Value<String> date;
  final Value<String?> templateKey;
  final Value<int?> position;
  final Value<int?> fetchGeneration;
  final Value<int> rowid;
  const VisitPlansCompanion({
    this.id = const Value.absent(),
    this.userId = const Value.absent(),
    this.outletId = const Value.absent(),
    this.date = const Value.absent(),
    this.templateKey = const Value.absent(),
    this.position = const Value.absent(),
    this.fetchGeneration = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  VisitPlansCompanion.insert({
    required String id,
    this.userId = const Value.absent(),
    required String outletId,
    required String date,
    this.templateKey = const Value.absent(),
    this.position = const Value.absent(),
    this.fetchGeneration = const Value.absent(),
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       outletId = Value(outletId),
       date = Value(date);
  static Insertable<PlannedVisitRow> custom({
    Expression<String>? id,
    Expression<String>? userId,
    Expression<String>? outletId,
    Expression<String>? date,
    Expression<String>? templateKey,
    Expression<int>? position,
    Expression<int>? fetchGeneration,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (userId != null) 'user_id': userId,
      if (outletId != null) 'outlet_id': outletId,
      if (date != null) 'date': date,
      if (templateKey != null) 'template_key': templateKey,
      if (position != null) 'position': position,
      if (fetchGeneration != null) 'fetch_generation': fetchGeneration,
      if (rowid != null) 'rowid': rowid,
    });
  }

  VisitPlansCompanion copyWith({
    Value<String>? id,
    Value<String?>? userId,
    Value<String>? outletId,
    Value<String>? date,
    Value<String?>? templateKey,
    Value<int?>? position,
    Value<int?>? fetchGeneration,
    Value<int>? rowid,
  }) {
    return VisitPlansCompanion(
      id: id ?? this.id,
      userId: userId ?? this.userId,
      outletId: outletId ?? this.outletId,
      date: date ?? this.date,
      templateKey: templateKey ?? this.templateKey,
      position: position ?? this.position,
      fetchGeneration: fetchGeneration ?? this.fetchGeneration,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (userId.present) {
      map['user_id'] = Variable<String>(userId.value);
    }
    if (outletId.present) {
      map['outlet_id'] = Variable<String>(outletId.value);
    }
    if (date.present) {
      map['date'] = Variable<String>(date.value);
    }
    if (templateKey.present) {
      map['template_key'] = Variable<String>(templateKey.value);
    }
    if (position.present) {
      map['position'] = Variable<int>(position.value);
    }
    if (fetchGeneration.present) {
      map['fetch_generation'] = Variable<int>(fetchGeneration.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('VisitPlansCompanion(')
          ..write('id: $id, ')
          ..write('userId: $userId, ')
          ..write('outletId: $outletId, ')
          ..write('date: $date, ')
          ..write('templateKey: $templateKey, ')
          ..write('position: $position, ')
          ..write('fetchGeneration: $fetchGeneration, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $LastPricesTable extends LastPrices
    with TableInfo<$LastPricesTable, LastPriceRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $LastPricesTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _outletIdMeta = const VerificationMeta(
    'outletId',
  );
  @override
  late final GeneratedColumn<String> outletId = GeneratedColumn<String>(
    'outlet_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _productIdMeta = const VerificationMeta(
    'productId',
  );
  @override
  late final GeneratedColumn<String> productId = GeneratedColumn<String>(
    'product_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _questionKeyMeta = const VerificationMeta(
    'questionKey',
  );
  @override
  late final GeneratedColumn<String> questionKey = GeneratedColumn<String>(
    'question_key',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _valueMeta = const VerificationMeta('value');
  @override
  late final GeneratedColumn<String> value = GeneratedColumn<String>(
    'value',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _dateMeta = const VerificationMeta('date');
  @override
  late final GeneratedColumn<String> date = GeneratedColumn<String>(
    'date',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _fetchGenerationMeta = const VerificationMeta(
    'fetchGeneration',
  );
  @override
  late final GeneratedColumn<int> fetchGeneration = GeneratedColumn<int>(
    'fetch_generation',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  @override
  List<GeneratedColumn> get $columns => [
    outletId,
    productId,
    questionKey,
    value,
    date,
    fetchGeneration,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'last_prices';
  @override
  VerificationContext validateIntegrity(
    Insertable<LastPriceRow> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('outlet_id')) {
      context.handle(
        _outletIdMeta,
        outletId.isAcceptableOrUnknown(data['outlet_id']!, _outletIdMeta),
      );
    } else if (isInserting) {
      context.missing(_outletIdMeta);
    }
    if (data.containsKey('product_id')) {
      context.handle(
        _productIdMeta,
        productId.isAcceptableOrUnknown(data['product_id']!, _productIdMeta),
      );
    } else if (isInserting) {
      context.missing(_productIdMeta);
    }
    if (data.containsKey('question_key')) {
      context.handle(
        _questionKeyMeta,
        questionKey.isAcceptableOrUnknown(
          data['question_key']!,
          _questionKeyMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_questionKeyMeta);
    }
    if (data.containsKey('value')) {
      context.handle(
        _valueMeta,
        value.isAcceptableOrUnknown(data['value']!, _valueMeta),
      );
    } else if (isInserting) {
      context.missing(_valueMeta);
    }
    if (data.containsKey('date')) {
      context.handle(
        _dateMeta,
        date.isAcceptableOrUnknown(data['date']!, _dateMeta),
      );
    } else if (isInserting) {
      context.missing(_dateMeta);
    }
    if (data.containsKey('fetch_generation')) {
      context.handle(
        _fetchGenerationMeta,
        fetchGeneration.isAcceptableOrUnknown(
          data['fetch_generation']!,
          _fetchGenerationMeta,
        ),
      );
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {outletId, productId, questionKey};
  @override
  LastPriceRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return LastPriceRow(
      outletId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}outlet_id'],
      )!,
      productId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}product_id'],
      )!,
      questionKey: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}question_key'],
      )!,
      value: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}value'],
      )!,
      date: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}date'],
      )!,
      fetchGeneration: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}fetch_generation'],
      ),
    );
  }

  @override
  $LastPricesTable createAlias(String alias) {
    return $LastPricesTable(attachedDatabase, alias);
  }
}

class LastPriceRow extends DataClass implements Insertable<LastPriceRow> {
  final String outletId;
  final String productId;
  final String questionKey;

  /// Decimal string as in an answer (`"4.99"`).
  final String value;

  /// `YYYY-MM-DD`: the day of the visit in the outlet's time zone.
  final String date;

  /// The full fetch of the stream that last delivered this row (see [SyncState.fullFetch]).
  final int? fetchGeneration;
  const LastPriceRow({
    required this.outletId,
    required this.productId,
    required this.questionKey,
    required this.value,
    required this.date,
    this.fetchGeneration,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['outlet_id'] = Variable<String>(outletId);
    map['product_id'] = Variable<String>(productId);
    map['question_key'] = Variable<String>(questionKey);
    map['value'] = Variable<String>(value);
    map['date'] = Variable<String>(date);
    if (!nullToAbsent || fetchGeneration != null) {
      map['fetch_generation'] = Variable<int>(fetchGeneration);
    }
    return map;
  }

  LastPricesCompanion toCompanion(bool nullToAbsent) {
    return LastPricesCompanion(
      outletId: Value(outletId),
      productId: Value(productId),
      questionKey: Value(questionKey),
      value: Value(value),
      date: Value(date),
      fetchGeneration: fetchGeneration == null && nullToAbsent
          ? const Value.absent()
          : Value(fetchGeneration),
    );
  }

  factory LastPriceRow.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return LastPriceRow(
      outletId: serializer.fromJson<String>(json['outletId']),
      productId: serializer.fromJson<String>(json['productId']),
      questionKey: serializer.fromJson<String>(json['questionKey']),
      value: serializer.fromJson<String>(json['value']),
      date: serializer.fromJson<String>(json['date']),
      fetchGeneration: serializer.fromJson<int?>(json['fetchGeneration']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'outletId': serializer.toJson<String>(outletId),
      'productId': serializer.toJson<String>(productId),
      'questionKey': serializer.toJson<String>(questionKey),
      'value': serializer.toJson<String>(value),
      'date': serializer.toJson<String>(date),
      'fetchGeneration': serializer.toJson<int?>(fetchGeneration),
    };
  }

  LastPriceRow copyWith({
    String? outletId,
    String? productId,
    String? questionKey,
    String? value,
    String? date,
    Value<int?> fetchGeneration = const Value.absent(),
  }) => LastPriceRow(
    outletId: outletId ?? this.outletId,
    productId: productId ?? this.productId,
    questionKey: questionKey ?? this.questionKey,
    value: value ?? this.value,
    date: date ?? this.date,
    fetchGeneration: fetchGeneration.present
        ? fetchGeneration.value
        : this.fetchGeneration,
  );
  LastPriceRow copyWithCompanion(LastPricesCompanion data) {
    return LastPriceRow(
      outletId: data.outletId.present ? data.outletId.value : this.outletId,
      productId: data.productId.present ? data.productId.value : this.productId,
      questionKey: data.questionKey.present
          ? data.questionKey.value
          : this.questionKey,
      value: data.value.present ? data.value.value : this.value,
      date: data.date.present ? data.date.value : this.date,
      fetchGeneration: data.fetchGeneration.present
          ? data.fetchGeneration.value
          : this.fetchGeneration,
    );
  }

  @override
  String toString() {
    return (StringBuffer('LastPriceRow(')
          ..write('outletId: $outletId, ')
          ..write('productId: $productId, ')
          ..write('questionKey: $questionKey, ')
          ..write('value: $value, ')
          ..write('date: $date, ')
          ..write('fetchGeneration: $fetchGeneration')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    outletId,
    productId,
    questionKey,
    value,
    date,
    fetchGeneration,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is LastPriceRow &&
          other.outletId == this.outletId &&
          other.productId == this.productId &&
          other.questionKey == this.questionKey &&
          other.value == this.value &&
          other.date == this.date &&
          other.fetchGeneration == this.fetchGeneration);
}

class LastPricesCompanion extends UpdateCompanion<LastPriceRow> {
  final Value<String> outletId;
  final Value<String> productId;
  final Value<String> questionKey;
  final Value<String> value;
  final Value<String> date;
  final Value<int?> fetchGeneration;
  final Value<int> rowid;
  const LastPricesCompanion({
    this.outletId = const Value.absent(),
    this.productId = const Value.absent(),
    this.questionKey = const Value.absent(),
    this.value = const Value.absent(),
    this.date = const Value.absent(),
    this.fetchGeneration = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  LastPricesCompanion.insert({
    required String outletId,
    required String productId,
    required String questionKey,
    required String value,
    required String date,
    this.fetchGeneration = const Value.absent(),
    this.rowid = const Value.absent(),
  }) : outletId = Value(outletId),
       productId = Value(productId),
       questionKey = Value(questionKey),
       value = Value(value),
       date = Value(date);
  static Insertable<LastPriceRow> custom({
    Expression<String>? outletId,
    Expression<String>? productId,
    Expression<String>? questionKey,
    Expression<String>? value,
    Expression<String>? date,
    Expression<int>? fetchGeneration,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (outletId != null) 'outlet_id': outletId,
      if (productId != null) 'product_id': productId,
      if (questionKey != null) 'question_key': questionKey,
      if (value != null) 'value': value,
      if (date != null) 'date': date,
      if (fetchGeneration != null) 'fetch_generation': fetchGeneration,
      if (rowid != null) 'rowid': rowid,
    });
  }

  LastPricesCompanion copyWith({
    Value<String>? outletId,
    Value<String>? productId,
    Value<String>? questionKey,
    Value<String>? value,
    Value<String>? date,
    Value<int?>? fetchGeneration,
    Value<int>? rowid,
  }) {
    return LastPricesCompanion(
      outletId: outletId ?? this.outletId,
      productId: productId ?? this.productId,
      questionKey: questionKey ?? this.questionKey,
      value: value ?? this.value,
      date: date ?? this.date,
      fetchGeneration: fetchGeneration ?? this.fetchGeneration,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (outletId.present) {
      map['outlet_id'] = Variable<String>(outletId.value);
    }
    if (productId.present) {
      map['product_id'] = Variable<String>(productId.value);
    }
    if (questionKey.present) {
      map['question_key'] = Variable<String>(questionKey.value);
    }
    if (value.present) {
      map['value'] = Variable<String>(value.value);
    }
    if (date.present) {
      map['date'] = Variable<String>(date.value);
    }
    if (fetchGeneration.present) {
      map['fetch_generation'] = Variable<int>(fetchGeneration.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('LastPricesCompanion(')
          ..write('outletId: $outletId, ')
          ..write('productId: $productId, ')
          ..write('questionKey: $questionKey, ')
          ..write('value: $value, ')
          ..write('date: $date, ')
          ..write('fetchGeneration: $fetchGeneration, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $VisitTasksTable extends VisitTasks
    with TableInfo<$VisitTasksTable, TaskRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $VisitTasksTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _assigneeIdMeta = const VerificationMeta(
    'assigneeId',
  );
  @override
  late final GeneratedColumn<String> assigneeId = GeneratedColumn<String>(
    'assignee_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _authorIdMeta = const VerificationMeta(
    'authorId',
  );
  @override
  late final GeneratedColumn<String> authorId = GeneratedColumn<String>(
    'author_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _outletIdMeta = const VerificationMeta(
    'outletId',
  );
  @override
  late final GeneratedColumn<String> outletId = GeneratedColumn<String>(
    'outlet_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _dueDateMeta = const VerificationMeta(
    'dueDate',
  );
  @override
  late final GeneratedColumn<String> dueDate = GeneratedColumn<String>(
    'due_date',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _expiresAtMeta = const VerificationMeta(
    'expiresAt',
  );
  @override
  late final GeneratedColumn<DateTime> expiresAt = GeneratedColumn<DateTime>(
    'expires_at',
    aliasedName,
    false,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _descriptionMeta = const VerificationMeta(
    'description',
  );
  @override
  late final GeneratedColumn<String> description = GeneratedColumn<String>(
    'description',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _photoRequiredMeta = const VerificationMeta(
    'photoRequired',
  );
  @override
  late final GeneratedColumn<bool> photoRequired = GeneratedColumn<bool>(
    'photo_required',
    aliasedName,
    false,
    type: DriftSqlType.bool,
    requiredDuringInsert: true,
    defaultConstraints: GeneratedColumn.constraintIsAlways(
      'CHECK ("photo_required" IN (0, 1))',
    ),
  );
  @override
  late final GeneratedColumnWithTypeConverter<TaskStatus, String> status =
      GeneratedColumn<String>(
        'status',
        aliasedName,
        false,
        type: DriftSqlType.string,
        requiredDuringInsert: true,
      ).withConverter<TaskStatus>($VisitTasksTable.$converterstatus);
  static const VerificationMeta _doneAtMeta = const VerificationMeta('doneAt');
  @override
  late final GeneratedColumn<DateTime> doneAt = GeneratedColumn<DateTime>(
    'done_at',
    aliasedName,
    true,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _examplePhotoIdMeta = const VerificationMeta(
    'examplePhotoId',
  );
  @override
  late final GeneratedColumn<String> examplePhotoId = GeneratedColumn<String>(
    'example_photo_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _examplePhotoUploadedMeta =
      const VerificationMeta('examplePhotoUploaded');
  @override
  late final GeneratedColumn<bool> examplePhotoUploaded = GeneratedColumn<bool>(
    'example_photo_uploaded',
    aliasedName,
    false,
    type: DriftSqlType.bool,
    requiredDuringInsert: true,
    defaultConstraints: GeneratedColumn.constraintIsAlways(
      'CHECK ("example_photo_uploaded" IN (0, 1))',
    ),
  );
  static const VerificationMeta _examplePathMeta = const VerificationMeta(
    'examplePath',
  );
  @override
  late final GeneratedColumn<String> examplePath = GeneratedColumn<String>(
    'example_path',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _fetchGenerationMeta = const VerificationMeta(
    'fetchGeneration',
  );
  @override
  late final GeneratedColumn<int> fetchGeneration = GeneratedColumn<int>(
    'fetch_generation',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    assigneeId,
    authorId,
    outletId,
    dueDate,
    expiresAt,
    description,
    photoRequired,
    status,
    doneAt,
    examplePhotoId,
    examplePhotoUploaded,
    examplePath,
    fetchGeneration,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'visit_tasks';
  @override
  VerificationContext validateIntegrity(
    Insertable<TaskRow> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('assignee_id')) {
      context.handle(
        _assigneeIdMeta,
        assigneeId.isAcceptableOrUnknown(data['assignee_id']!, _assigneeIdMeta),
      );
    } else if (isInserting) {
      context.missing(_assigneeIdMeta);
    }
    if (data.containsKey('author_id')) {
      context.handle(
        _authorIdMeta,
        authorId.isAcceptableOrUnknown(data['author_id']!, _authorIdMeta),
      );
    } else if (isInserting) {
      context.missing(_authorIdMeta);
    }
    if (data.containsKey('outlet_id')) {
      context.handle(
        _outletIdMeta,
        outletId.isAcceptableOrUnknown(data['outlet_id']!, _outletIdMeta),
      );
    } else if (isInserting) {
      context.missing(_outletIdMeta);
    }
    if (data.containsKey('due_date')) {
      context.handle(
        _dueDateMeta,
        dueDate.isAcceptableOrUnknown(data['due_date']!, _dueDateMeta),
      );
    } else if (isInserting) {
      context.missing(_dueDateMeta);
    }
    if (data.containsKey('expires_at')) {
      context.handle(
        _expiresAtMeta,
        expiresAt.isAcceptableOrUnknown(data['expires_at']!, _expiresAtMeta),
      );
    } else if (isInserting) {
      context.missing(_expiresAtMeta);
    }
    if (data.containsKey('description')) {
      context.handle(
        _descriptionMeta,
        description.isAcceptableOrUnknown(
          data['description']!,
          _descriptionMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_descriptionMeta);
    }
    if (data.containsKey('photo_required')) {
      context.handle(
        _photoRequiredMeta,
        photoRequired.isAcceptableOrUnknown(
          data['photo_required']!,
          _photoRequiredMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_photoRequiredMeta);
    }
    if (data.containsKey('done_at')) {
      context.handle(
        _doneAtMeta,
        doneAt.isAcceptableOrUnknown(data['done_at']!, _doneAtMeta),
      );
    }
    if (data.containsKey('example_photo_id')) {
      context.handle(
        _examplePhotoIdMeta,
        examplePhotoId.isAcceptableOrUnknown(
          data['example_photo_id']!,
          _examplePhotoIdMeta,
        ),
      );
    }
    if (data.containsKey('example_photo_uploaded')) {
      context.handle(
        _examplePhotoUploadedMeta,
        examplePhotoUploaded.isAcceptableOrUnknown(
          data['example_photo_uploaded']!,
          _examplePhotoUploadedMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_examplePhotoUploadedMeta);
    }
    if (data.containsKey('example_path')) {
      context.handle(
        _examplePathMeta,
        examplePath.isAcceptableOrUnknown(
          data['example_path']!,
          _examplePathMeta,
        ),
      );
    }
    if (data.containsKey('fetch_generation')) {
      context.handle(
        _fetchGenerationMeta,
        fetchGeneration.isAcceptableOrUnknown(
          data['fetch_generation']!,
          _fetchGenerationMeta,
        ),
      );
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  TaskRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return TaskRow(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      assigneeId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}assignee_id'],
      )!,
      authorId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}author_id'],
      )!,
      outletId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}outlet_id'],
      )!,
      dueDate: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}due_date'],
      )!,
      expiresAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}expires_at'],
      )!,
      description: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}description'],
      )!,
      photoRequired: attachedDatabase.typeMapping.read(
        DriftSqlType.bool,
        data['${effectivePrefix}photo_required'],
      )!,
      status: $VisitTasksTable.$converterstatus.fromSql(
        attachedDatabase.typeMapping.read(
          DriftSqlType.string,
          data['${effectivePrefix}status'],
        )!,
      ),
      doneAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}done_at'],
      ),
      examplePhotoId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}example_photo_id'],
      ),
      examplePhotoUploaded: attachedDatabase.typeMapping.read(
        DriftSqlType.bool,
        data['${effectivePrefix}example_photo_uploaded'],
      )!,
      examplePath: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}example_path'],
      ),
      fetchGeneration: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}fetch_generation'],
      ),
    );
  }

  @override
  $VisitTasksTable createAlias(String alias) {
    return $VisitTasksTable(attachedDatabase, alias);
  }

  static JsonTypeConverter2<TaskStatus, String, String> $converterstatus =
      const EnumNameConverter<TaskStatus>(TaskStatus.values);
}

class TaskRow extends DataClass implements Insertable<TaskRow> {
  final String id;
  final String assigneeId;
  final String authorId;
  final String outletId;

  /// `YYYY-MM-DD` in the project's time zone.
  final String dueDate;

  /// End of the due day in the project's zone: from then on an open task is expired (ADR-0054
  /// p. 4).
  final DateTime expiresAt;
  final String description;
  final bool photoRequired;
  final TaskStatus status;
  final DateTime? doneAt;
  final String? examplePhotoId;
  final bool examplePhotoUploaded;

  /// The downloaded example photo; null until it is on the phone (ADR-0058 p. 5). Not in the
  /// stream: a pull keeps it.
  final String? examplePath;

  /// The full fetch of the stream that last delivered this row (see [SyncState.fullFetch]).
  final int? fetchGeneration;
  const TaskRow({
    required this.id,
    required this.assigneeId,
    required this.authorId,
    required this.outletId,
    required this.dueDate,
    required this.expiresAt,
    required this.description,
    required this.photoRequired,
    required this.status,
    this.doneAt,
    this.examplePhotoId,
    required this.examplePhotoUploaded,
    this.examplePath,
    this.fetchGeneration,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['assignee_id'] = Variable<String>(assigneeId);
    map['author_id'] = Variable<String>(authorId);
    map['outlet_id'] = Variable<String>(outletId);
    map['due_date'] = Variable<String>(dueDate);
    map['expires_at'] = Variable<DateTime>(expiresAt);
    map['description'] = Variable<String>(description);
    map['photo_required'] = Variable<bool>(photoRequired);
    {
      map['status'] = Variable<String>(
        $VisitTasksTable.$converterstatus.toSql(status),
      );
    }
    if (!nullToAbsent || doneAt != null) {
      map['done_at'] = Variable<DateTime>(doneAt);
    }
    if (!nullToAbsent || examplePhotoId != null) {
      map['example_photo_id'] = Variable<String>(examplePhotoId);
    }
    map['example_photo_uploaded'] = Variable<bool>(examplePhotoUploaded);
    if (!nullToAbsent || examplePath != null) {
      map['example_path'] = Variable<String>(examplePath);
    }
    if (!nullToAbsent || fetchGeneration != null) {
      map['fetch_generation'] = Variable<int>(fetchGeneration);
    }
    return map;
  }

  VisitTasksCompanion toCompanion(bool nullToAbsent) {
    return VisitTasksCompanion(
      id: Value(id),
      assigneeId: Value(assigneeId),
      authorId: Value(authorId),
      outletId: Value(outletId),
      dueDate: Value(dueDate),
      expiresAt: Value(expiresAt),
      description: Value(description),
      photoRequired: Value(photoRequired),
      status: Value(status),
      doneAt: doneAt == null && nullToAbsent
          ? const Value.absent()
          : Value(doneAt),
      examplePhotoId: examplePhotoId == null && nullToAbsent
          ? const Value.absent()
          : Value(examplePhotoId),
      examplePhotoUploaded: Value(examplePhotoUploaded),
      examplePath: examplePath == null && nullToAbsent
          ? const Value.absent()
          : Value(examplePath),
      fetchGeneration: fetchGeneration == null && nullToAbsent
          ? const Value.absent()
          : Value(fetchGeneration),
    );
  }

  factory TaskRow.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return TaskRow(
      id: serializer.fromJson<String>(json['id']),
      assigneeId: serializer.fromJson<String>(json['assigneeId']),
      authorId: serializer.fromJson<String>(json['authorId']),
      outletId: serializer.fromJson<String>(json['outletId']),
      dueDate: serializer.fromJson<String>(json['dueDate']),
      expiresAt: serializer.fromJson<DateTime>(json['expiresAt']),
      description: serializer.fromJson<String>(json['description']),
      photoRequired: serializer.fromJson<bool>(json['photoRequired']),
      status: $VisitTasksTable.$converterstatus.fromJson(
        serializer.fromJson<String>(json['status']),
      ),
      doneAt: serializer.fromJson<DateTime?>(json['doneAt']),
      examplePhotoId: serializer.fromJson<String?>(json['examplePhotoId']),
      examplePhotoUploaded: serializer.fromJson<bool>(
        json['examplePhotoUploaded'],
      ),
      examplePath: serializer.fromJson<String?>(json['examplePath']),
      fetchGeneration: serializer.fromJson<int?>(json['fetchGeneration']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'assigneeId': serializer.toJson<String>(assigneeId),
      'authorId': serializer.toJson<String>(authorId),
      'outletId': serializer.toJson<String>(outletId),
      'dueDate': serializer.toJson<String>(dueDate),
      'expiresAt': serializer.toJson<DateTime>(expiresAt),
      'description': serializer.toJson<String>(description),
      'photoRequired': serializer.toJson<bool>(photoRequired),
      'status': serializer.toJson<String>(
        $VisitTasksTable.$converterstatus.toJson(status),
      ),
      'doneAt': serializer.toJson<DateTime?>(doneAt),
      'examplePhotoId': serializer.toJson<String?>(examplePhotoId),
      'examplePhotoUploaded': serializer.toJson<bool>(examplePhotoUploaded),
      'examplePath': serializer.toJson<String?>(examplePath),
      'fetchGeneration': serializer.toJson<int?>(fetchGeneration),
    };
  }

  TaskRow copyWith({
    String? id,
    String? assigneeId,
    String? authorId,
    String? outletId,
    String? dueDate,
    DateTime? expiresAt,
    String? description,
    bool? photoRequired,
    TaskStatus? status,
    Value<DateTime?> doneAt = const Value.absent(),
    Value<String?> examplePhotoId = const Value.absent(),
    bool? examplePhotoUploaded,
    Value<String?> examplePath = const Value.absent(),
    Value<int?> fetchGeneration = const Value.absent(),
  }) => TaskRow(
    id: id ?? this.id,
    assigneeId: assigneeId ?? this.assigneeId,
    authorId: authorId ?? this.authorId,
    outletId: outletId ?? this.outletId,
    dueDate: dueDate ?? this.dueDate,
    expiresAt: expiresAt ?? this.expiresAt,
    description: description ?? this.description,
    photoRequired: photoRequired ?? this.photoRequired,
    status: status ?? this.status,
    doneAt: doneAt.present ? doneAt.value : this.doneAt,
    examplePhotoId: examplePhotoId.present
        ? examplePhotoId.value
        : this.examplePhotoId,
    examplePhotoUploaded: examplePhotoUploaded ?? this.examplePhotoUploaded,
    examplePath: examplePath.present ? examplePath.value : this.examplePath,
    fetchGeneration: fetchGeneration.present
        ? fetchGeneration.value
        : this.fetchGeneration,
  );
  TaskRow copyWithCompanion(VisitTasksCompanion data) {
    return TaskRow(
      id: data.id.present ? data.id.value : this.id,
      assigneeId: data.assigneeId.present
          ? data.assigneeId.value
          : this.assigneeId,
      authorId: data.authorId.present ? data.authorId.value : this.authorId,
      outletId: data.outletId.present ? data.outletId.value : this.outletId,
      dueDate: data.dueDate.present ? data.dueDate.value : this.dueDate,
      expiresAt: data.expiresAt.present ? data.expiresAt.value : this.expiresAt,
      description: data.description.present
          ? data.description.value
          : this.description,
      photoRequired: data.photoRequired.present
          ? data.photoRequired.value
          : this.photoRequired,
      status: data.status.present ? data.status.value : this.status,
      doneAt: data.doneAt.present ? data.doneAt.value : this.doneAt,
      examplePhotoId: data.examplePhotoId.present
          ? data.examplePhotoId.value
          : this.examplePhotoId,
      examplePhotoUploaded: data.examplePhotoUploaded.present
          ? data.examplePhotoUploaded.value
          : this.examplePhotoUploaded,
      examplePath: data.examplePath.present
          ? data.examplePath.value
          : this.examplePath,
      fetchGeneration: data.fetchGeneration.present
          ? data.fetchGeneration.value
          : this.fetchGeneration,
    );
  }

  @override
  String toString() {
    return (StringBuffer('TaskRow(')
          ..write('id: $id, ')
          ..write('assigneeId: $assigneeId, ')
          ..write('authorId: $authorId, ')
          ..write('outletId: $outletId, ')
          ..write('dueDate: $dueDate, ')
          ..write('expiresAt: $expiresAt, ')
          ..write('description: $description, ')
          ..write('photoRequired: $photoRequired, ')
          ..write('status: $status, ')
          ..write('doneAt: $doneAt, ')
          ..write('examplePhotoId: $examplePhotoId, ')
          ..write('examplePhotoUploaded: $examplePhotoUploaded, ')
          ..write('examplePath: $examplePath, ')
          ..write('fetchGeneration: $fetchGeneration')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    id,
    assigneeId,
    authorId,
    outletId,
    dueDate,
    expiresAt,
    description,
    photoRequired,
    status,
    doneAt,
    examplePhotoId,
    examplePhotoUploaded,
    examplePath,
    fetchGeneration,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is TaskRow &&
          other.id == this.id &&
          other.assigneeId == this.assigneeId &&
          other.authorId == this.authorId &&
          other.outletId == this.outletId &&
          other.dueDate == this.dueDate &&
          other.expiresAt == this.expiresAt &&
          other.description == this.description &&
          other.photoRequired == this.photoRequired &&
          other.status == this.status &&
          other.doneAt == this.doneAt &&
          other.examplePhotoId == this.examplePhotoId &&
          other.examplePhotoUploaded == this.examplePhotoUploaded &&
          other.examplePath == this.examplePath &&
          other.fetchGeneration == this.fetchGeneration);
}

class VisitTasksCompanion extends UpdateCompanion<TaskRow> {
  final Value<String> id;
  final Value<String> assigneeId;
  final Value<String> authorId;
  final Value<String> outletId;
  final Value<String> dueDate;
  final Value<DateTime> expiresAt;
  final Value<String> description;
  final Value<bool> photoRequired;
  final Value<TaskStatus> status;
  final Value<DateTime?> doneAt;
  final Value<String?> examplePhotoId;
  final Value<bool> examplePhotoUploaded;
  final Value<String?> examplePath;
  final Value<int?> fetchGeneration;
  final Value<int> rowid;
  const VisitTasksCompanion({
    this.id = const Value.absent(),
    this.assigneeId = const Value.absent(),
    this.authorId = const Value.absent(),
    this.outletId = const Value.absent(),
    this.dueDate = const Value.absent(),
    this.expiresAt = const Value.absent(),
    this.description = const Value.absent(),
    this.photoRequired = const Value.absent(),
    this.status = const Value.absent(),
    this.doneAt = const Value.absent(),
    this.examplePhotoId = const Value.absent(),
    this.examplePhotoUploaded = const Value.absent(),
    this.examplePath = const Value.absent(),
    this.fetchGeneration = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  VisitTasksCompanion.insert({
    required String id,
    required String assigneeId,
    required String authorId,
    required String outletId,
    required String dueDate,
    required DateTime expiresAt,
    required String description,
    required bool photoRequired,
    required TaskStatus status,
    this.doneAt = const Value.absent(),
    this.examplePhotoId = const Value.absent(),
    required bool examplePhotoUploaded,
    this.examplePath = const Value.absent(),
    this.fetchGeneration = const Value.absent(),
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       assigneeId = Value(assigneeId),
       authorId = Value(authorId),
       outletId = Value(outletId),
       dueDate = Value(dueDate),
       expiresAt = Value(expiresAt),
       description = Value(description),
       photoRequired = Value(photoRequired),
       status = Value(status),
       examplePhotoUploaded = Value(examplePhotoUploaded);
  static Insertable<TaskRow> custom({
    Expression<String>? id,
    Expression<String>? assigneeId,
    Expression<String>? authorId,
    Expression<String>? outletId,
    Expression<String>? dueDate,
    Expression<DateTime>? expiresAt,
    Expression<String>? description,
    Expression<bool>? photoRequired,
    Expression<String>? status,
    Expression<DateTime>? doneAt,
    Expression<String>? examplePhotoId,
    Expression<bool>? examplePhotoUploaded,
    Expression<String>? examplePath,
    Expression<int>? fetchGeneration,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (assigneeId != null) 'assignee_id': assigneeId,
      if (authorId != null) 'author_id': authorId,
      if (outletId != null) 'outlet_id': outletId,
      if (dueDate != null) 'due_date': dueDate,
      if (expiresAt != null) 'expires_at': expiresAt,
      if (description != null) 'description': description,
      if (photoRequired != null) 'photo_required': photoRequired,
      if (status != null) 'status': status,
      if (doneAt != null) 'done_at': doneAt,
      if (examplePhotoId != null) 'example_photo_id': examplePhotoId,
      if (examplePhotoUploaded != null)
        'example_photo_uploaded': examplePhotoUploaded,
      if (examplePath != null) 'example_path': examplePath,
      if (fetchGeneration != null) 'fetch_generation': fetchGeneration,
      if (rowid != null) 'rowid': rowid,
    });
  }

  VisitTasksCompanion copyWith({
    Value<String>? id,
    Value<String>? assigneeId,
    Value<String>? authorId,
    Value<String>? outletId,
    Value<String>? dueDate,
    Value<DateTime>? expiresAt,
    Value<String>? description,
    Value<bool>? photoRequired,
    Value<TaskStatus>? status,
    Value<DateTime?>? doneAt,
    Value<String?>? examplePhotoId,
    Value<bool>? examplePhotoUploaded,
    Value<String?>? examplePath,
    Value<int?>? fetchGeneration,
    Value<int>? rowid,
  }) {
    return VisitTasksCompanion(
      id: id ?? this.id,
      assigneeId: assigneeId ?? this.assigneeId,
      authorId: authorId ?? this.authorId,
      outletId: outletId ?? this.outletId,
      dueDate: dueDate ?? this.dueDate,
      expiresAt: expiresAt ?? this.expiresAt,
      description: description ?? this.description,
      photoRequired: photoRequired ?? this.photoRequired,
      status: status ?? this.status,
      doneAt: doneAt ?? this.doneAt,
      examplePhotoId: examplePhotoId ?? this.examplePhotoId,
      examplePhotoUploaded: examplePhotoUploaded ?? this.examplePhotoUploaded,
      examplePath: examplePath ?? this.examplePath,
      fetchGeneration: fetchGeneration ?? this.fetchGeneration,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (assigneeId.present) {
      map['assignee_id'] = Variable<String>(assigneeId.value);
    }
    if (authorId.present) {
      map['author_id'] = Variable<String>(authorId.value);
    }
    if (outletId.present) {
      map['outlet_id'] = Variable<String>(outletId.value);
    }
    if (dueDate.present) {
      map['due_date'] = Variable<String>(dueDate.value);
    }
    if (expiresAt.present) {
      map['expires_at'] = Variable<DateTime>(expiresAt.value);
    }
    if (description.present) {
      map['description'] = Variable<String>(description.value);
    }
    if (photoRequired.present) {
      map['photo_required'] = Variable<bool>(photoRequired.value);
    }
    if (status.present) {
      map['status'] = Variable<String>(
        $VisitTasksTable.$converterstatus.toSql(status.value),
      );
    }
    if (doneAt.present) {
      map['done_at'] = Variable<DateTime>(doneAt.value);
    }
    if (examplePhotoId.present) {
      map['example_photo_id'] = Variable<String>(examplePhotoId.value);
    }
    if (examplePhotoUploaded.present) {
      map['example_photo_uploaded'] = Variable<bool>(
        examplePhotoUploaded.value,
      );
    }
    if (examplePath.present) {
      map['example_path'] = Variable<String>(examplePath.value);
    }
    if (fetchGeneration.present) {
      map['fetch_generation'] = Variable<int>(fetchGeneration.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('VisitTasksCompanion(')
          ..write('id: $id, ')
          ..write('assigneeId: $assigneeId, ')
          ..write('authorId: $authorId, ')
          ..write('outletId: $outletId, ')
          ..write('dueDate: $dueDate, ')
          ..write('expiresAt: $expiresAt, ')
          ..write('description: $description, ')
          ..write('photoRequired: $photoRequired, ')
          ..write('status: $status, ')
          ..write('doneAt: $doneAt, ')
          ..write('examplePhotoId: $examplePhotoId, ')
          ..write('examplePhotoUploaded: $examplePhotoUploaded, ')
          ..write('examplePath: $examplePath, ')
          ..write('fetchGeneration: $fetchGeneration, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $TeamMembersTable extends TeamMembers
    with TableInfo<$TeamMembersTable, TeamMemberRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $TeamMembersTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _nameMeta = const VerificationMeta('name');
  @override
  late final GeneratedColumn<String> name = GeneratedColumn<String>(
    'name',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  @override
  late final GeneratedColumnWithTypeConverter<TeamRole, String> role =
      GeneratedColumn<String>(
        'role',
        aliasedName,
        false,
        type: DriftSqlType.string,
        requiredDuringInsert: true,
      ).withConverter<TeamRole>($TeamMembersTable.$converterrole);
  static const VerificationMeta _supervisorIdMeta = const VerificationMeta(
    'supervisorId',
  );
  @override
  late final GeneratedColumn<String> supervisorId = GeneratedColumn<String>(
    'supervisor_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _fetchGenerationMeta = const VerificationMeta(
    'fetchGeneration',
  );
  @override
  late final GeneratedColumn<int> fetchGeneration = GeneratedColumn<int>(
    'fetch_generation',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    name,
    role,
    supervisorId,
    fetchGeneration,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'team_members';
  @override
  VerificationContext validateIntegrity(
    Insertable<TeamMemberRow> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('name')) {
      context.handle(
        _nameMeta,
        name.isAcceptableOrUnknown(data['name']!, _nameMeta),
      );
    } else if (isInserting) {
      context.missing(_nameMeta);
    }
    if (data.containsKey('supervisor_id')) {
      context.handle(
        _supervisorIdMeta,
        supervisorId.isAcceptableOrUnknown(
          data['supervisor_id']!,
          _supervisorIdMeta,
        ),
      );
    }
    if (data.containsKey('fetch_generation')) {
      context.handle(
        _fetchGenerationMeta,
        fetchGeneration.isAcceptableOrUnknown(
          data['fetch_generation']!,
          _fetchGenerationMeta,
        ),
      );
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  TeamMemberRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return TeamMemberRow(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      name: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}name'],
      )!,
      role: $TeamMembersTable.$converterrole.fromSql(
        attachedDatabase.typeMapping.read(
          DriftSqlType.string,
          data['${effectivePrefix}role'],
        )!,
      ),
      supervisorId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}supervisor_id'],
      ),
      fetchGeneration: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}fetch_generation'],
      ),
    );
  }

  @override
  $TeamMembersTable createAlias(String alias) {
    return $TeamMembersTable(attachedDatabase, alias);
  }

  static JsonTypeConverter2<TeamRole, String, String> $converterrole =
      const EnumNameConverter<TeamRole>(TeamRole.values);
}

class TeamMemberRow extends DataClass implements Insertable<TeamMemberRow> {
  final String id;
  final String name;
  final TeamRole role;
  final String? supervisorId;

  /// The full fetch of the stream that last delivered this row (see [SyncState.fullFetch]).
  final int? fetchGeneration;
  const TeamMemberRow({
    required this.id,
    required this.name,
    required this.role,
    this.supervisorId,
    this.fetchGeneration,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['name'] = Variable<String>(name);
    {
      map['role'] = Variable<String>(
        $TeamMembersTable.$converterrole.toSql(role),
      );
    }
    if (!nullToAbsent || supervisorId != null) {
      map['supervisor_id'] = Variable<String>(supervisorId);
    }
    if (!nullToAbsent || fetchGeneration != null) {
      map['fetch_generation'] = Variable<int>(fetchGeneration);
    }
    return map;
  }

  TeamMembersCompanion toCompanion(bool nullToAbsent) {
    return TeamMembersCompanion(
      id: Value(id),
      name: Value(name),
      role: Value(role),
      supervisorId: supervisorId == null && nullToAbsent
          ? const Value.absent()
          : Value(supervisorId),
      fetchGeneration: fetchGeneration == null && nullToAbsent
          ? const Value.absent()
          : Value(fetchGeneration),
    );
  }

  factory TeamMemberRow.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return TeamMemberRow(
      id: serializer.fromJson<String>(json['id']),
      name: serializer.fromJson<String>(json['name']),
      role: $TeamMembersTable.$converterrole.fromJson(
        serializer.fromJson<String>(json['role']),
      ),
      supervisorId: serializer.fromJson<String?>(json['supervisorId']),
      fetchGeneration: serializer.fromJson<int?>(json['fetchGeneration']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'name': serializer.toJson<String>(name),
      'role': serializer.toJson<String>(
        $TeamMembersTable.$converterrole.toJson(role),
      ),
      'supervisorId': serializer.toJson<String?>(supervisorId),
      'fetchGeneration': serializer.toJson<int?>(fetchGeneration),
    };
  }

  TeamMemberRow copyWith({
    String? id,
    String? name,
    TeamRole? role,
    Value<String?> supervisorId = const Value.absent(),
    Value<int?> fetchGeneration = const Value.absent(),
  }) => TeamMemberRow(
    id: id ?? this.id,
    name: name ?? this.name,
    role: role ?? this.role,
    supervisorId: supervisorId.present ? supervisorId.value : this.supervisorId,
    fetchGeneration: fetchGeneration.present
        ? fetchGeneration.value
        : this.fetchGeneration,
  );
  TeamMemberRow copyWithCompanion(TeamMembersCompanion data) {
    return TeamMemberRow(
      id: data.id.present ? data.id.value : this.id,
      name: data.name.present ? data.name.value : this.name,
      role: data.role.present ? data.role.value : this.role,
      supervisorId: data.supervisorId.present
          ? data.supervisorId.value
          : this.supervisorId,
      fetchGeneration: data.fetchGeneration.present
          ? data.fetchGeneration.value
          : this.fetchGeneration,
    );
  }

  @override
  String toString() {
    return (StringBuffer('TeamMemberRow(')
          ..write('id: $id, ')
          ..write('name: $name, ')
          ..write('role: $role, ')
          ..write('supervisorId: $supervisorId, ')
          ..write('fetchGeneration: $fetchGeneration')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode =>
      Object.hash(id, name, role, supervisorId, fetchGeneration);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is TeamMemberRow &&
          other.id == this.id &&
          other.name == this.name &&
          other.role == this.role &&
          other.supervisorId == this.supervisorId &&
          other.fetchGeneration == this.fetchGeneration);
}

class TeamMembersCompanion extends UpdateCompanion<TeamMemberRow> {
  final Value<String> id;
  final Value<String> name;
  final Value<TeamRole> role;
  final Value<String?> supervisorId;
  final Value<int?> fetchGeneration;
  final Value<int> rowid;
  const TeamMembersCompanion({
    this.id = const Value.absent(),
    this.name = const Value.absent(),
    this.role = const Value.absent(),
    this.supervisorId = const Value.absent(),
    this.fetchGeneration = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  TeamMembersCompanion.insert({
    required String id,
    required String name,
    required TeamRole role,
    this.supervisorId = const Value.absent(),
    this.fetchGeneration = const Value.absent(),
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       name = Value(name),
       role = Value(role);
  static Insertable<TeamMemberRow> custom({
    Expression<String>? id,
    Expression<String>? name,
    Expression<String>? role,
    Expression<String>? supervisorId,
    Expression<int>? fetchGeneration,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (name != null) 'name': name,
      if (role != null) 'role': role,
      if (supervisorId != null) 'supervisor_id': supervisorId,
      if (fetchGeneration != null) 'fetch_generation': fetchGeneration,
      if (rowid != null) 'rowid': rowid,
    });
  }

  TeamMembersCompanion copyWith({
    Value<String>? id,
    Value<String>? name,
    Value<TeamRole>? role,
    Value<String?>? supervisorId,
    Value<int?>? fetchGeneration,
    Value<int>? rowid,
  }) {
    return TeamMembersCompanion(
      id: id ?? this.id,
      name: name ?? this.name,
      role: role ?? this.role,
      supervisorId: supervisorId ?? this.supervisorId,
      fetchGeneration: fetchGeneration ?? this.fetchGeneration,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (name.present) {
      map['name'] = Variable<String>(name.value);
    }
    if (role.present) {
      map['role'] = Variable<String>(
        $TeamMembersTable.$converterrole.toSql(role.value),
      );
    }
    if (supervisorId.present) {
      map['supervisor_id'] = Variable<String>(supervisorId.value);
    }
    if (fetchGeneration.present) {
      map['fetch_generation'] = Variable<int>(fetchGeneration.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('TeamMembersCompanion(')
          ..write('id: $id, ')
          ..write('name: $name, ')
          ..write('role: $role, ')
          ..write('supervisorId: $supervisorId, ')
          ..write('fetchGeneration: $fetchGeneration, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $TaskUploadsTable extends TaskUploads
    with TableInfo<$TaskUploadsTable, TaskUploadRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $TaskUploadsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _userIdMeta = const VerificationMeta('userId');
  @override
  late final GeneratedColumn<String> userId = GeneratedColumn<String>(
    'user_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _projectIdMeta = const VerificationMeta(
    'projectId',
  );
  @override
  late final GeneratedColumn<String> projectId = GeneratedColumn<String>(
    'project_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _assigneeIdMeta = const VerificationMeta(
    'assigneeId',
  );
  @override
  late final GeneratedColumn<String> assigneeId = GeneratedColumn<String>(
    'assignee_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _outletIdMeta = const VerificationMeta(
    'outletId',
  );
  @override
  late final GeneratedColumn<String> outletId = GeneratedColumn<String>(
    'outlet_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _dueDateMeta = const VerificationMeta(
    'dueDate',
  );
  @override
  late final GeneratedColumn<String> dueDate = GeneratedColumn<String>(
    'due_date',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _descriptionMeta = const VerificationMeta(
    'description',
  );
  @override
  late final GeneratedColumn<String> description = GeneratedColumn<String>(
    'description',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _photoRequiredMeta = const VerificationMeta(
    'photoRequired',
  );
  @override
  late final GeneratedColumn<bool> photoRequired = GeneratedColumn<bool>(
    'photo_required',
    aliasedName,
    false,
    type: DriftSqlType.bool,
    requiredDuringInsert: true,
    defaultConstraints: GeneratedColumn.constraintIsAlways(
      'CHECK ("photo_required" IN (0, 1))',
    ),
  );
  static const VerificationMeta _examplePhotoIdMeta = const VerificationMeta(
    'examplePhotoId',
  );
  @override
  late final GeneratedColumn<String> examplePhotoId = GeneratedColumn<String>(
    'example_photo_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _examplePathMeta = const VerificationMeta(
    'examplePath',
  );
  @override
  late final GeneratedColumn<String> examplePath = GeneratedColumn<String>(
    'example_path',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _exampleSizeBytesMeta = const VerificationMeta(
    'exampleSizeBytes',
  );
  @override
  late final GeneratedColumn<int> exampleSizeBytes = GeneratedColumn<int>(
    'example_size_bytes',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _exampleSha256Meta = const VerificationMeta(
    'exampleSha256',
  );
  @override
  late final GeneratedColumn<String> exampleSha256 = GeneratedColumn<String>(
    'example_sha256',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  @override
  late final GeneratedColumnWithTypeConverter<TaskUploadStatus, String> status =
      GeneratedColumn<String>(
        'status',
        aliasedName,
        false,
        type: DriftSqlType.string,
        requiredDuringInsert: true,
      ).withConverter<TaskUploadStatus>($TaskUploadsTable.$converterstatus);
  static const VerificationMeta _rejectionMeta = const VerificationMeta(
    'rejection',
  );
  @override
  late final GeneratedColumn<String> rejection = GeneratedColumn<String>(
    'rejection',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _rejectedAtMeta = const VerificationMeta(
    'rejectedAt',
  );
  @override
  late final GeneratedColumn<DateTime> rejectedAt = GeneratedColumn<DateTime>(
    'rejected_at',
    aliasedName,
    true,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _createdAtMeta = const VerificationMeta(
    'createdAt',
  );
  @override
  late final GeneratedColumn<DateTime> createdAt = GeneratedColumn<DateTime>(
    'created_at',
    aliasedName,
    false,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    userId,
    projectId,
    assigneeId,
    outletId,
    dueDate,
    description,
    photoRequired,
    examplePhotoId,
    examplePath,
    exampleSizeBytes,
    exampleSha256,
    status,
    rejection,
    rejectedAt,
    createdAt,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'task_uploads';
  @override
  VerificationContext validateIntegrity(
    Insertable<TaskUploadRow> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('user_id')) {
      context.handle(
        _userIdMeta,
        userId.isAcceptableOrUnknown(data['user_id']!, _userIdMeta),
      );
    } else if (isInserting) {
      context.missing(_userIdMeta);
    }
    if (data.containsKey('project_id')) {
      context.handle(
        _projectIdMeta,
        projectId.isAcceptableOrUnknown(data['project_id']!, _projectIdMeta),
      );
    } else if (isInserting) {
      context.missing(_projectIdMeta);
    }
    if (data.containsKey('assignee_id')) {
      context.handle(
        _assigneeIdMeta,
        assigneeId.isAcceptableOrUnknown(data['assignee_id']!, _assigneeIdMeta),
      );
    } else if (isInserting) {
      context.missing(_assigneeIdMeta);
    }
    if (data.containsKey('outlet_id')) {
      context.handle(
        _outletIdMeta,
        outletId.isAcceptableOrUnknown(data['outlet_id']!, _outletIdMeta),
      );
    } else if (isInserting) {
      context.missing(_outletIdMeta);
    }
    if (data.containsKey('due_date')) {
      context.handle(
        _dueDateMeta,
        dueDate.isAcceptableOrUnknown(data['due_date']!, _dueDateMeta),
      );
    } else if (isInserting) {
      context.missing(_dueDateMeta);
    }
    if (data.containsKey('description')) {
      context.handle(
        _descriptionMeta,
        description.isAcceptableOrUnknown(
          data['description']!,
          _descriptionMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_descriptionMeta);
    }
    if (data.containsKey('photo_required')) {
      context.handle(
        _photoRequiredMeta,
        photoRequired.isAcceptableOrUnknown(
          data['photo_required']!,
          _photoRequiredMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_photoRequiredMeta);
    }
    if (data.containsKey('example_photo_id')) {
      context.handle(
        _examplePhotoIdMeta,
        examplePhotoId.isAcceptableOrUnknown(
          data['example_photo_id']!,
          _examplePhotoIdMeta,
        ),
      );
    }
    if (data.containsKey('example_path')) {
      context.handle(
        _examplePathMeta,
        examplePath.isAcceptableOrUnknown(
          data['example_path']!,
          _examplePathMeta,
        ),
      );
    }
    if (data.containsKey('example_size_bytes')) {
      context.handle(
        _exampleSizeBytesMeta,
        exampleSizeBytes.isAcceptableOrUnknown(
          data['example_size_bytes']!,
          _exampleSizeBytesMeta,
        ),
      );
    }
    if (data.containsKey('example_sha256')) {
      context.handle(
        _exampleSha256Meta,
        exampleSha256.isAcceptableOrUnknown(
          data['example_sha256']!,
          _exampleSha256Meta,
        ),
      );
    }
    if (data.containsKey('rejection')) {
      context.handle(
        _rejectionMeta,
        rejection.isAcceptableOrUnknown(data['rejection']!, _rejectionMeta),
      );
    }
    if (data.containsKey('rejected_at')) {
      context.handle(
        _rejectedAtMeta,
        rejectedAt.isAcceptableOrUnknown(data['rejected_at']!, _rejectedAtMeta),
      );
    }
    if (data.containsKey('created_at')) {
      context.handle(
        _createdAtMeta,
        createdAt.isAcceptableOrUnknown(data['created_at']!, _createdAtMeta),
      );
    } else if (isInserting) {
      context.missing(_createdAtMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  TaskUploadRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return TaskUploadRow(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      userId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}user_id'],
      )!,
      projectId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}project_id'],
      )!,
      assigneeId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}assignee_id'],
      )!,
      outletId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}outlet_id'],
      )!,
      dueDate: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}due_date'],
      )!,
      description: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}description'],
      )!,
      photoRequired: attachedDatabase.typeMapping.read(
        DriftSqlType.bool,
        data['${effectivePrefix}photo_required'],
      )!,
      examplePhotoId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}example_photo_id'],
      ),
      examplePath: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}example_path'],
      ),
      exampleSizeBytes: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}example_size_bytes'],
      ),
      exampleSha256: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}example_sha256'],
      ),
      status: $TaskUploadsTable.$converterstatus.fromSql(
        attachedDatabase.typeMapping.read(
          DriftSqlType.string,
          data['${effectivePrefix}status'],
        )!,
      ),
      rejection: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}rejection'],
      ),
      rejectedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}rejected_at'],
      ),
      createdAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}created_at'],
      )!,
    );
  }

  @override
  $TaskUploadsTable createAlias(String alias) {
    return $TaskUploadsTable(attachedDatabase, alias);
  }

  static JsonTypeConverter2<TaskUploadStatus, String, String> $converterstatus =
      const EnumNameConverter<TaskUploadStatus>(TaskUploadStatus.values);
}

class TaskUploadRow extends DataClass implements Insertable<TaskUploadRow> {
  final String id;

  /// The author: only they send it (as visits, ADR-0021 p. 8).
  final String userId;
  final String projectId;
  final String assigneeId;
  final String outletId;

  /// `YYYY-MM-DD`.
  final String dueDate;
  final String description;
  final bool photoRequired;
  final String? examplePhotoId;

  /// The example photo taken on this phone, until it is uploaded.
  final String? examplePath;

  /// Size and SHA-256 (hex) of the example, computed before the first `upload-url` (ADR-0020).
  final int? exampleSizeBytes;
  final String? exampleSha256;
  final TaskUploadStatus status;

  /// `code` of the refusal (`TaskRejected`) or the HTTP status.
  final String? rejection;
  final DateTime? rejectedAt;
  final DateTime createdAt;
  const TaskUploadRow({
    required this.id,
    required this.userId,
    required this.projectId,
    required this.assigneeId,
    required this.outletId,
    required this.dueDate,
    required this.description,
    required this.photoRequired,
    this.examplePhotoId,
    this.examplePath,
    this.exampleSizeBytes,
    this.exampleSha256,
    required this.status,
    this.rejection,
    this.rejectedAt,
    required this.createdAt,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['user_id'] = Variable<String>(userId);
    map['project_id'] = Variable<String>(projectId);
    map['assignee_id'] = Variable<String>(assigneeId);
    map['outlet_id'] = Variable<String>(outletId);
    map['due_date'] = Variable<String>(dueDate);
    map['description'] = Variable<String>(description);
    map['photo_required'] = Variable<bool>(photoRequired);
    if (!nullToAbsent || examplePhotoId != null) {
      map['example_photo_id'] = Variable<String>(examplePhotoId);
    }
    if (!nullToAbsent || examplePath != null) {
      map['example_path'] = Variable<String>(examplePath);
    }
    if (!nullToAbsent || exampleSizeBytes != null) {
      map['example_size_bytes'] = Variable<int>(exampleSizeBytes);
    }
    if (!nullToAbsent || exampleSha256 != null) {
      map['example_sha256'] = Variable<String>(exampleSha256);
    }
    {
      map['status'] = Variable<String>(
        $TaskUploadsTable.$converterstatus.toSql(status),
      );
    }
    if (!nullToAbsent || rejection != null) {
      map['rejection'] = Variable<String>(rejection);
    }
    if (!nullToAbsent || rejectedAt != null) {
      map['rejected_at'] = Variable<DateTime>(rejectedAt);
    }
    map['created_at'] = Variable<DateTime>(createdAt);
    return map;
  }

  TaskUploadsCompanion toCompanion(bool nullToAbsent) {
    return TaskUploadsCompanion(
      id: Value(id),
      userId: Value(userId),
      projectId: Value(projectId),
      assigneeId: Value(assigneeId),
      outletId: Value(outletId),
      dueDate: Value(dueDate),
      description: Value(description),
      photoRequired: Value(photoRequired),
      examplePhotoId: examplePhotoId == null && nullToAbsent
          ? const Value.absent()
          : Value(examplePhotoId),
      examplePath: examplePath == null && nullToAbsent
          ? const Value.absent()
          : Value(examplePath),
      exampleSizeBytes: exampleSizeBytes == null && nullToAbsent
          ? const Value.absent()
          : Value(exampleSizeBytes),
      exampleSha256: exampleSha256 == null && nullToAbsent
          ? const Value.absent()
          : Value(exampleSha256),
      status: Value(status),
      rejection: rejection == null && nullToAbsent
          ? const Value.absent()
          : Value(rejection),
      rejectedAt: rejectedAt == null && nullToAbsent
          ? const Value.absent()
          : Value(rejectedAt),
      createdAt: Value(createdAt),
    );
  }

  factory TaskUploadRow.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return TaskUploadRow(
      id: serializer.fromJson<String>(json['id']),
      userId: serializer.fromJson<String>(json['userId']),
      projectId: serializer.fromJson<String>(json['projectId']),
      assigneeId: serializer.fromJson<String>(json['assigneeId']),
      outletId: serializer.fromJson<String>(json['outletId']),
      dueDate: serializer.fromJson<String>(json['dueDate']),
      description: serializer.fromJson<String>(json['description']),
      photoRequired: serializer.fromJson<bool>(json['photoRequired']),
      examplePhotoId: serializer.fromJson<String?>(json['examplePhotoId']),
      examplePath: serializer.fromJson<String?>(json['examplePath']),
      exampleSizeBytes: serializer.fromJson<int?>(json['exampleSizeBytes']),
      exampleSha256: serializer.fromJson<String?>(json['exampleSha256']),
      status: $TaskUploadsTable.$converterstatus.fromJson(
        serializer.fromJson<String>(json['status']),
      ),
      rejection: serializer.fromJson<String?>(json['rejection']),
      rejectedAt: serializer.fromJson<DateTime?>(json['rejectedAt']),
      createdAt: serializer.fromJson<DateTime>(json['createdAt']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'userId': serializer.toJson<String>(userId),
      'projectId': serializer.toJson<String>(projectId),
      'assigneeId': serializer.toJson<String>(assigneeId),
      'outletId': serializer.toJson<String>(outletId),
      'dueDate': serializer.toJson<String>(dueDate),
      'description': serializer.toJson<String>(description),
      'photoRequired': serializer.toJson<bool>(photoRequired),
      'examplePhotoId': serializer.toJson<String?>(examplePhotoId),
      'examplePath': serializer.toJson<String?>(examplePath),
      'exampleSizeBytes': serializer.toJson<int?>(exampleSizeBytes),
      'exampleSha256': serializer.toJson<String?>(exampleSha256),
      'status': serializer.toJson<String>(
        $TaskUploadsTable.$converterstatus.toJson(status),
      ),
      'rejection': serializer.toJson<String?>(rejection),
      'rejectedAt': serializer.toJson<DateTime?>(rejectedAt),
      'createdAt': serializer.toJson<DateTime>(createdAt),
    };
  }

  TaskUploadRow copyWith({
    String? id,
    String? userId,
    String? projectId,
    String? assigneeId,
    String? outletId,
    String? dueDate,
    String? description,
    bool? photoRequired,
    Value<String?> examplePhotoId = const Value.absent(),
    Value<String?> examplePath = const Value.absent(),
    Value<int?> exampleSizeBytes = const Value.absent(),
    Value<String?> exampleSha256 = const Value.absent(),
    TaskUploadStatus? status,
    Value<String?> rejection = const Value.absent(),
    Value<DateTime?> rejectedAt = const Value.absent(),
    DateTime? createdAt,
  }) => TaskUploadRow(
    id: id ?? this.id,
    userId: userId ?? this.userId,
    projectId: projectId ?? this.projectId,
    assigneeId: assigneeId ?? this.assigneeId,
    outletId: outletId ?? this.outletId,
    dueDate: dueDate ?? this.dueDate,
    description: description ?? this.description,
    photoRequired: photoRequired ?? this.photoRequired,
    examplePhotoId: examplePhotoId.present
        ? examplePhotoId.value
        : this.examplePhotoId,
    examplePath: examplePath.present ? examplePath.value : this.examplePath,
    exampleSizeBytes: exampleSizeBytes.present
        ? exampleSizeBytes.value
        : this.exampleSizeBytes,
    exampleSha256: exampleSha256.present
        ? exampleSha256.value
        : this.exampleSha256,
    status: status ?? this.status,
    rejection: rejection.present ? rejection.value : this.rejection,
    rejectedAt: rejectedAt.present ? rejectedAt.value : this.rejectedAt,
    createdAt: createdAt ?? this.createdAt,
  );
  TaskUploadRow copyWithCompanion(TaskUploadsCompanion data) {
    return TaskUploadRow(
      id: data.id.present ? data.id.value : this.id,
      userId: data.userId.present ? data.userId.value : this.userId,
      projectId: data.projectId.present ? data.projectId.value : this.projectId,
      assigneeId: data.assigneeId.present
          ? data.assigneeId.value
          : this.assigneeId,
      outletId: data.outletId.present ? data.outletId.value : this.outletId,
      dueDate: data.dueDate.present ? data.dueDate.value : this.dueDate,
      description: data.description.present
          ? data.description.value
          : this.description,
      photoRequired: data.photoRequired.present
          ? data.photoRequired.value
          : this.photoRequired,
      examplePhotoId: data.examplePhotoId.present
          ? data.examplePhotoId.value
          : this.examplePhotoId,
      examplePath: data.examplePath.present
          ? data.examplePath.value
          : this.examplePath,
      exampleSizeBytes: data.exampleSizeBytes.present
          ? data.exampleSizeBytes.value
          : this.exampleSizeBytes,
      exampleSha256: data.exampleSha256.present
          ? data.exampleSha256.value
          : this.exampleSha256,
      status: data.status.present ? data.status.value : this.status,
      rejection: data.rejection.present ? data.rejection.value : this.rejection,
      rejectedAt: data.rejectedAt.present
          ? data.rejectedAt.value
          : this.rejectedAt,
      createdAt: data.createdAt.present ? data.createdAt.value : this.createdAt,
    );
  }

  @override
  String toString() {
    return (StringBuffer('TaskUploadRow(')
          ..write('id: $id, ')
          ..write('userId: $userId, ')
          ..write('projectId: $projectId, ')
          ..write('assigneeId: $assigneeId, ')
          ..write('outletId: $outletId, ')
          ..write('dueDate: $dueDate, ')
          ..write('description: $description, ')
          ..write('photoRequired: $photoRequired, ')
          ..write('examplePhotoId: $examplePhotoId, ')
          ..write('examplePath: $examplePath, ')
          ..write('exampleSizeBytes: $exampleSizeBytes, ')
          ..write('exampleSha256: $exampleSha256, ')
          ..write('status: $status, ')
          ..write('rejection: $rejection, ')
          ..write('rejectedAt: $rejectedAt, ')
          ..write('createdAt: $createdAt')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    id,
    userId,
    projectId,
    assigneeId,
    outletId,
    dueDate,
    description,
    photoRequired,
    examplePhotoId,
    examplePath,
    exampleSizeBytes,
    exampleSha256,
    status,
    rejection,
    rejectedAt,
    createdAt,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is TaskUploadRow &&
          other.id == this.id &&
          other.userId == this.userId &&
          other.projectId == this.projectId &&
          other.assigneeId == this.assigneeId &&
          other.outletId == this.outletId &&
          other.dueDate == this.dueDate &&
          other.description == this.description &&
          other.photoRequired == this.photoRequired &&
          other.examplePhotoId == this.examplePhotoId &&
          other.examplePath == this.examplePath &&
          other.exampleSizeBytes == this.exampleSizeBytes &&
          other.exampleSha256 == this.exampleSha256 &&
          other.status == this.status &&
          other.rejection == this.rejection &&
          other.rejectedAt == this.rejectedAt &&
          other.createdAt == this.createdAt);
}

class TaskUploadsCompanion extends UpdateCompanion<TaskUploadRow> {
  final Value<String> id;
  final Value<String> userId;
  final Value<String> projectId;
  final Value<String> assigneeId;
  final Value<String> outletId;
  final Value<String> dueDate;
  final Value<String> description;
  final Value<bool> photoRequired;
  final Value<String?> examplePhotoId;
  final Value<String?> examplePath;
  final Value<int?> exampleSizeBytes;
  final Value<String?> exampleSha256;
  final Value<TaskUploadStatus> status;
  final Value<String?> rejection;
  final Value<DateTime?> rejectedAt;
  final Value<DateTime> createdAt;
  final Value<int> rowid;
  const TaskUploadsCompanion({
    this.id = const Value.absent(),
    this.userId = const Value.absent(),
    this.projectId = const Value.absent(),
    this.assigneeId = const Value.absent(),
    this.outletId = const Value.absent(),
    this.dueDate = const Value.absent(),
    this.description = const Value.absent(),
    this.photoRequired = const Value.absent(),
    this.examplePhotoId = const Value.absent(),
    this.examplePath = const Value.absent(),
    this.exampleSizeBytes = const Value.absent(),
    this.exampleSha256 = const Value.absent(),
    this.status = const Value.absent(),
    this.rejection = const Value.absent(),
    this.rejectedAt = const Value.absent(),
    this.createdAt = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  TaskUploadsCompanion.insert({
    required String id,
    required String userId,
    required String projectId,
    required String assigneeId,
    required String outletId,
    required String dueDate,
    required String description,
    required bool photoRequired,
    this.examplePhotoId = const Value.absent(),
    this.examplePath = const Value.absent(),
    this.exampleSizeBytes = const Value.absent(),
    this.exampleSha256 = const Value.absent(),
    required TaskUploadStatus status,
    this.rejection = const Value.absent(),
    this.rejectedAt = const Value.absent(),
    required DateTime createdAt,
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       userId = Value(userId),
       projectId = Value(projectId),
       assigneeId = Value(assigneeId),
       outletId = Value(outletId),
       dueDate = Value(dueDate),
       description = Value(description),
       photoRequired = Value(photoRequired),
       status = Value(status),
       createdAt = Value(createdAt);
  static Insertable<TaskUploadRow> custom({
    Expression<String>? id,
    Expression<String>? userId,
    Expression<String>? projectId,
    Expression<String>? assigneeId,
    Expression<String>? outletId,
    Expression<String>? dueDate,
    Expression<String>? description,
    Expression<bool>? photoRequired,
    Expression<String>? examplePhotoId,
    Expression<String>? examplePath,
    Expression<int>? exampleSizeBytes,
    Expression<String>? exampleSha256,
    Expression<String>? status,
    Expression<String>? rejection,
    Expression<DateTime>? rejectedAt,
    Expression<DateTime>? createdAt,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (userId != null) 'user_id': userId,
      if (projectId != null) 'project_id': projectId,
      if (assigneeId != null) 'assignee_id': assigneeId,
      if (outletId != null) 'outlet_id': outletId,
      if (dueDate != null) 'due_date': dueDate,
      if (description != null) 'description': description,
      if (photoRequired != null) 'photo_required': photoRequired,
      if (examplePhotoId != null) 'example_photo_id': examplePhotoId,
      if (examplePath != null) 'example_path': examplePath,
      if (exampleSizeBytes != null) 'example_size_bytes': exampleSizeBytes,
      if (exampleSha256 != null) 'example_sha256': exampleSha256,
      if (status != null) 'status': status,
      if (rejection != null) 'rejection': rejection,
      if (rejectedAt != null) 'rejected_at': rejectedAt,
      if (createdAt != null) 'created_at': createdAt,
      if (rowid != null) 'rowid': rowid,
    });
  }

  TaskUploadsCompanion copyWith({
    Value<String>? id,
    Value<String>? userId,
    Value<String>? projectId,
    Value<String>? assigneeId,
    Value<String>? outletId,
    Value<String>? dueDate,
    Value<String>? description,
    Value<bool>? photoRequired,
    Value<String?>? examplePhotoId,
    Value<String?>? examplePath,
    Value<int?>? exampleSizeBytes,
    Value<String?>? exampleSha256,
    Value<TaskUploadStatus>? status,
    Value<String?>? rejection,
    Value<DateTime?>? rejectedAt,
    Value<DateTime>? createdAt,
    Value<int>? rowid,
  }) {
    return TaskUploadsCompanion(
      id: id ?? this.id,
      userId: userId ?? this.userId,
      projectId: projectId ?? this.projectId,
      assigneeId: assigneeId ?? this.assigneeId,
      outletId: outletId ?? this.outletId,
      dueDate: dueDate ?? this.dueDate,
      description: description ?? this.description,
      photoRequired: photoRequired ?? this.photoRequired,
      examplePhotoId: examplePhotoId ?? this.examplePhotoId,
      examplePath: examplePath ?? this.examplePath,
      exampleSizeBytes: exampleSizeBytes ?? this.exampleSizeBytes,
      exampleSha256: exampleSha256 ?? this.exampleSha256,
      status: status ?? this.status,
      rejection: rejection ?? this.rejection,
      rejectedAt: rejectedAt ?? this.rejectedAt,
      createdAt: createdAt ?? this.createdAt,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (userId.present) {
      map['user_id'] = Variable<String>(userId.value);
    }
    if (projectId.present) {
      map['project_id'] = Variable<String>(projectId.value);
    }
    if (assigneeId.present) {
      map['assignee_id'] = Variable<String>(assigneeId.value);
    }
    if (outletId.present) {
      map['outlet_id'] = Variable<String>(outletId.value);
    }
    if (dueDate.present) {
      map['due_date'] = Variable<String>(dueDate.value);
    }
    if (description.present) {
      map['description'] = Variable<String>(description.value);
    }
    if (photoRequired.present) {
      map['photo_required'] = Variable<bool>(photoRequired.value);
    }
    if (examplePhotoId.present) {
      map['example_photo_id'] = Variable<String>(examplePhotoId.value);
    }
    if (examplePath.present) {
      map['example_path'] = Variable<String>(examplePath.value);
    }
    if (exampleSizeBytes.present) {
      map['example_size_bytes'] = Variable<int>(exampleSizeBytes.value);
    }
    if (exampleSha256.present) {
      map['example_sha256'] = Variable<String>(exampleSha256.value);
    }
    if (status.present) {
      map['status'] = Variable<String>(
        $TaskUploadsTable.$converterstatus.toSql(status.value),
      );
    }
    if (rejection.present) {
      map['rejection'] = Variable<String>(rejection.value);
    }
    if (rejectedAt.present) {
      map['rejected_at'] = Variable<DateTime>(rejectedAt.value);
    }
    if (createdAt.present) {
      map['created_at'] = Variable<DateTime>(createdAt.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('TaskUploadsCompanion(')
          ..write('id: $id, ')
          ..write('userId: $userId, ')
          ..write('projectId: $projectId, ')
          ..write('assigneeId: $assigneeId, ')
          ..write('outletId: $outletId, ')
          ..write('dueDate: $dueDate, ')
          ..write('description: $description, ')
          ..write('photoRequired: $photoRequired, ')
          ..write('examplePhotoId: $examplePhotoId, ')
          ..write('examplePath: $examplePath, ')
          ..write('exampleSizeBytes: $exampleSizeBytes, ')
          ..write('exampleSha256: $exampleSha256, ')
          ..write('status: $status, ')
          ..write('rejection: $rejection, ')
          ..write('rejectedAt: $rejectedAt, ')
          ..write('createdAt: $createdAt, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $TaskChangesTable extends TaskChanges
    with TableInfo<$TaskChangesTable, TaskChangeRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $TaskChangesTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _taskIdMeta = const VerificationMeta('taskId');
  @override
  late final GeneratedColumn<String> taskId = GeneratedColumn<String>(
    'task_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _userIdMeta = const VerificationMeta('userId');
  @override
  late final GeneratedColumn<String> userId = GeneratedColumn<String>(
    'user_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _projectIdMeta = const VerificationMeta(
    'projectId',
  );
  @override
  late final GeneratedColumn<String> projectId = GeneratedColumn<String>(
    'project_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _descriptionMeta = const VerificationMeta(
    'description',
  );
  @override
  late final GeneratedColumn<String> description = GeneratedColumn<String>(
    'description',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _dueDateMeta = const VerificationMeta(
    'dueDate',
  );
  @override
  late final GeneratedColumn<String> dueDate = GeneratedColumn<String>(
    'due_date',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _cancelMeta = const VerificationMeta('cancel');
  @override
  late final GeneratedColumn<bool> cancel = GeneratedColumn<bool>(
    'cancel',
    aliasedName,
    false,
    type: DriftSqlType.bool,
    requiredDuringInsert: false,
    defaultConstraints: GeneratedColumn.constraintIsAlways(
      'CHECK ("cancel" IN (0, 1))',
    ),
    defaultValue: const Constant(false),
  );
  static const VerificationMeta _changedAtMeta = const VerificationMeta(
    'changedAt',
  );
  @override
  late final GeneratedColumn<DateTime> changedAt = GeneratedColumn<DateTime>(
    'changed_at',
    aliasedName,
    false,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [
    taskId,
    userId,
    projectId,
    description,
    dueDate,
    cancel,
    changedAt,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'task_changes';
  @override
  VerificationContext validateIntegrity(
    Insertable<TaskChangeRow> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('task_id')) {
      context.handle(
        _taskIdMeta,
        taskId.isAcceptableOrUnknown(data['task_id']!, _taskIdMeta),
      );
    } else if (isInserting) {
      context.missing(_taskIdMeta);
    }
    if (data.containsKey('user_id')) {
      context.handle(
        _userIdMeta,
        userId.isAcceptableOrUnknown(data['user_id']!, _userIdMeta),
      );
    } else if (isInserting) {
      context.missing(_userIdMeta);
    }
    if (data.containsKey('project_id')) {
      context.handle(
        _projectIdMeta,
        projectId.isAcceptableOrUnknown(data['project_id']!, _projectIdMeta),
      );
    } else if (isInserting) {
      context.missing(_projectIdMeta);
    }
    if (data.containsKey('description')) {
      context.handle(
        _descriptionMeta,
        description.isAcceptableOrUnknown(
          data['description']!,
          _descriptionMeta,
        ),
      );
    }
    if (data.containsKey('due_date')) {
      context.handle(
        _dueDateMeta,
        dueDate.isAcceptableOrUnknown(data['due_date']!, _dueDateMeta),
      );
    }
    if (data.containsKey('cancel')) {
      context.handle(
        _cancelMeta,
        cancel.isAcceptableOrUnknown(data['cancel']!, _cancelMeta),
      );
    }
    if (data.containsKey('changed_at')) {
      context.handle(
        _changedAtMeta,
        changedAt.isAcceptableOrUnknown(data['changed_at']!, _changedAtMeta),
      );
    } else if (isInserting) {
      context.missing(_changedAtMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {taskId};
  @override
  TaskChangeRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return TaskChangeRow(
      taskId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}task_id'],
      )!,
      userId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}user_id'],
      )!,
      projectId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}project_id'],
      )!,
      description: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}description'],
      ),
      dueDate: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}due_date'],
      ),
      cancel: attachedDatabase.typeMapping.read(
        DriftSqlType.bool,
        data['${effectivePrefix}cancel'],
      )!,
      changedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}changed_at'],
      )!,
    );
  }

  @override
  $TaskChangesTable createAlias(String alias) {
    return $TaskChangesTable(attachedDatabase, alias);
  }
}

class TaskChangeRow extends DataClass implements Insertable<TaskChangeRow> {
  final String taskId;
  final String userId;
  final String projectId;
  final String? description;

  /// `YYYY-MM-DD`.
  final String? dueDate;
  final bool cancel;
  final DateTime changedAt;
  const TaskChangeRow({
    required this.taskId,
    required this.userId,
    required this.projectId,
    this.description,
    this.dueDate,
    required this.cancel,
    required this.changedAt,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['task_id'] = Variable<String>(taskId);
    map['user_id'] = Variable<String>(userId);
    map['project_id'] = Variable<String>(projectId);
    if (!nullToAbsent || description != null) {
      map['description'] = Variable<String>(description);
    }
    if (!nullToAbsent || dueDate != null) {
      map['due_date'] = Variable<String>(dueDate);
    }
    map['cancel'] = Variable<bool>(cancel);
    map['changed_at'] = Variable<DateTime>(changedAt);
    return map;
  }

  TaskChangesCompanion toCompanion(bool nullToAbsent) {
    return TaskChangesCompanion(
      taskId: Value(taskId),
      userId: Value(userId),
      projectId: Value(projectId),
      description: description == null && nullToAbsent
          ? const Value.absent()
          : Value(description),
      dueDate: dueDate == null && nullToAbsent
          ? const Value.absent()
          : Value(dueDate),
      cancel: Value(cancel),
      changedAt: Value(changedAt),
    );
  }

  factory TaskChangeRow.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return TaskChangeRow(
      taskId: serializer.fromJson<String>(json['taskId']),
      userId: serializer.fromJson<String>(json['userId']),
      projectId: serializer.fromJson<String>(json['projectId']),
      description: serializer.fromJson<String?>(json['description']),
      dueDate: serializer.fromJson<String?>(json['dueDate']),
      cancel: serializer.fromJson<bool>(json['cancel']),
      changedAt: serializer.fromJson<DateTime>(json['changedAt']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'taskId': serializer.toJson<String>(taskId),
      'userId': serializer.toJson<String>(userId),
      'projectId': serializer.toJson<String>(projectId),
      'description': serializer.toJson<String?>(description),
      'dueDate': serializer.toJson<String?>(dueDate),
      'cancel': serializer.toJson<bool>(cancel),
      'changedAt': serializer.toJson<DateTime>(changedAt),
    };
  }

  TaskChangeRow copyWith({
    String? taskId,
    String? userId,
    String? projectId,
    Value<String?> description = const Value.absent(),
    Value<String?> dueDate = const Value.absent(),
    bool? cancel,
    DateTime? changedAt,
  }) => TaskChangeRow(
    taskId: taskId ?? this.taskId,
    userId: userId ?? this.userId,
    projectId: projectId ?? this.projectId,
    description: description.present ? description.value : this.description,
    dueDate: dueDate.present ? dueDate.value : this.dueDate,
    cancel: cancel ?? this.cancel,
    changedAt: changedAt ?? this.changedAt,
  );
  TaskChangeRow copyWithCompanion(TaskChangesCompanion data) {
    return TaskChangeRow(
      taskId: data.taskId.present ? data.taskId.value : this.taskId,
      userId: data.userId.present ? data.userId.value : this.userId,
      projectId: data.projectId.present ? data.projectId.value : this.projectId,
      description: data.description.present
          ? data.description.value
          : this.description,
      dueDate: data.dueDate.present ? data.dueDate.value : this.dueDate,
      cancel: data.cancel.present ? data.cancel.value : this.cancel,
      changedAt: data.changedAt.present ? data.changedAt.value : this.changedAt,
    );
  }

  @override
  String toString() {
    return (StringBuffer('TaskChangeRow(')
          ..write('taskId: $taskId, ')
          ..write('userId: $userId, ')
          ..write('projectId: $projectId, ')
          ..write('description: $description, ')
          ..write('dueDate: $dueDate, ')
          ..write('cancel: $cancel, ')
          ..write('changedAt: $changedAt')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    taskId,
    userId,
    projectId,
    description,
    dueDate,
    cancel,
    changedAt,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is TaskChangeRow &&
          other.taskId == this.taskId &&
          other.userId == this.userId &&
          other.projectId == this.projectId &&
          other.description == this.description &&
          other.dueDate == this.dueDate &&
          other.cancel == this.cancel &&
          other.changedAt == this.changedAt);
}

class TaskChangesCompanion extends UpdateCompanion<TaskChangeRow> {
  final Value<String> taskId;
  final Value<String> userId;
  final Value<String> projectId;
  final Value<String?> description;
  final Value<String?> dueDate;
  final Value<bool> cancel;
  final Value<DateTime> changedAt;
  final Value<int> rowid;
  const TaskChangesCompanion({
    this.taskId = const Value.absent(),
    this.userId = const Value.absent(),
    this.projectId = const Value.absent(),
    this.description = const Value.absent(),
    this.dueDate = const Value.absent(),
    this.cancel = const Value.absent(),
    this.changedAt = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  TaskChangesCompanion.insert({
    required String taskId,
    required String userId,
    required String projectId,
    this.description = const Value.absent(),
    this.dueDate = const Value.absent(),
    this.cancel = const Value.absent(),
    required DateTime changedAt,
    this.rowid = const Value.absent(),
  }) : taskId = Value(taskId),
       userId = Value(userId),
       projectId = Value(projectId),
       changedAt = Value(changedAt);
  static Insertable<TaskChangeRow> custom({
    Expression<String>? taskId,
    Expression<String>? userId,
    Expression<String>? projectId,
    Expression<String>? description,
    Expression<String>? dueDate,
    Expression<bool>? cancel,
    Expression<DateTime>? changedAt,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (taskId != null) 'task_id': taskId,
      if (userId != null) 'user_id': userId,
      if (projectId != null) 'project_id': projectId,
      if (description != null) 'description': description,
      if (dueDate != null) 'due_date': dueDate,
      if (cancel != null) 'cancel': cancel,
      if (changedAt != null) 'changed_at': changedAt,
      if (rowid != null) 'rowid': rowid,
    });
  }

  TaskChangesCompanion copyWith({
    Value<String>? taskId,
    Value<String>? userId,
    Value<String>? projectId,
    Value<String?>? description,
    Value<String?>? dueDate,
    Value<bool>? cancel,
    Value<DateTime>? changedAt,
    Value<int>? rowid,
  }) {
    return TaskChangesCompanion(
      taskId: taskId ?? this.taskId,
      userId: userId ?? this.userId,
      projectId: projectId ?? this.projectId,
      description: description ?? this.description,
      dueDate: dueDate ?? this.dueDate,
      cancel: cancel ?? this.cancel,
      changedAt: changedAt ?? this.changedAt,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (taskId.present) {
      map['task_id'] = Variable<String>(taskId.value);
    }
    if (userId.present) {
      map['user_id'] = Variable<String>(userId.value);
    }
    if (projectId.present) {
      map['project_id'] = Variable<String>(projectId.value);
    }
    if (description.present) {
      map['description'] = Variable<String>(description.value);
    }
    if (dueDate.present) {
      map['due_date'] = Variable<String>(dueDate.value);
    }
    if (cancel.present) {
      map['cancel'] = Variable<bool>(cancel.value);
    }
    if (changedAt.present) {
      map['changed_at'] = Variable<DateTime>(changedAt.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('TaskChangesCompanion(')
          ..write('taskId: $taskId, ')
          ..write('userId: $userId, ')
          ..write('projectId: $projectId, ')
          ..write('description: $description, ')
          ..write('dueDate: $dueDate, ')
          ..write('cancel: $cancel, ')
          ..write('changedAt: $changedAt, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $VisitsTable extends Visits with TableInfo<$VisitsTable, VisitRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $VisitsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _userIdMeta = const VerificationMeta('userId');
  @override
  late final GeneratedColumn<String> userId = GeneratedColumn<String>(
    'user_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _projectIdMeta = const VerificationMeta(
    'projectId',
  );
  @override
  late final GeneratedColumn<String> projectId = GeneratedColumn<String>(
    'project_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _outletIdMeta = const VerificationMeta(
    'outletId',
  );
  @override
  late final GeneratedColumn<String> outletId = GeneratedColumn<String>(
    'outlet_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _configVersionMeta = const VerificationMeta(
    'configVersion',
  );
  @override
  late final GeneratedColumn<int> configVersion = GeneratedColumn<int>(
    'config_version',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _templateKeyMeta = const VerificationMeta(
    'templateKey',
  );
  @override
  late final GeneratedColumn<String> templateKey = GeneratedColumn<String>(
    'template_key',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _revisionMeta = const VerificationMeta(
    'revision',
  );
  @override
  late final GeneratedColumn<int> revision = GeneratedColumn<int>(
    'revision',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultValue: const Constant(1),
  );
  @override
  late final GeneratedColumnWithTypeConverter<VisitStatus, String> status =
      GeneratedColumn<String>(
        'status',
        aliasedName,
        false,
        type: DriftSqlType.string,
        requiredDuringInsert: true,
      ).withConverter<VisitStatus>($VisitsTable.$converterstatus);
  static const VerificationMeta _startedAtMeta = const VerificationMeta(
    'startedAt',
  );
  @override
  late final GeneratedColumn<DateTime> startedAt = GeneratedColumn<DateTime>(
    'started_at',
    aliasedName,
    false,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _finishedAtMeta = const VerificationMeta(
    'finishedAt',
  );
  @override
  late final GeneratedColumn<DateTime> finishedAt = GeneratedColumn<DateTime>(
    'finished_at',
    aliasedName,
    true,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _startLatitudeMeta = const VerificationMeta(
    'startLatitude',
  );
  @override
  late final GeneratedColumn<double> startLatitude = GeneratedColumn<double>(
    'start_latitude',
    aliasedName,
    true,
    type: DriftSqlType.double,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _startLongitudeMeta = const VerificationMeta(
    'startLongitude',
  );
  @override
  late final GeneratedColumn<double> startLongitude = GeneratedColumn<double>(
    'start_longitude',
    aliasedName,
    true,
    type: DriftSqlType.double,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _startAccuracyMMeta = const VerificationMeta(
    'startAccuracyM',
  );
  @override
  late final GeneratedColumn<double> startAccuracyM = GeneratedColumn<double>(
    'start_accuracy_m',
    aliasedName,
    true,
    type: DriftSqlType.double,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _finishLatitudeMeta = const VerificationMeta(
    'finishLatitude',
  );
  @override
  late final GeneratedColumn<double> finishLatitude = GeneratedColumn<double>(
    'finish_latitude',
    aliasedName,
    true,
    type: DriftSqlType.double,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _finishLongitudeMeta = const VerificationMeta(
    'finishLongitude',
  );
  @override
  late final GeneratedColumn<double> finishLongitude = GeneratedColumn<double>(
    'finish_longitude',
    aliasedName,
    true,
    type: DriftSqlType.double,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _finishAccuracyMMeta = const VerificationMeta(
    'finishAccuracyM',
  );
  @override
  late final GeneratedColumn<double> finishAccuracyM = GeneratedColumn<double>(
    'finish_accuracy_m',
    aliasedName,
    true,
    type: DriftSqlType.double,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _rejectionMeta = const VerificationMeta(
    'rejection',
  );
  @override
  late final GeneratedColumn<String> rejection = GeneratedColumn<String>(
    'rejection',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _rejectedAtMeta = const VerificationMeta(
    'rejectedAt',
  );
  @override
  late final GeneratedColumn<DateTime> rejectedAt = GeneratedColumn<DateTime>(
    'rejected_at',
    aliasedName,
    true,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _outletAttrsMeta = const VerificationMeta(
    'outletAttrs',
  );
  @override
  late final GeneratedColumn<String> outletAttrs = GeneratedColumn<String>(
    'outlet_attrs',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _cancelledAtMeta = const VerificationMeta(
    'cancelledAt',
  );
  @override
  late final GeneratedColumn<DateTime> cancelledAt = GeneratedColumn<DateTime>(
    'cancelled_at',
    aliasedName,
    true,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _cancelReasonMeta = const VerificationMeta(
    'cancelReason',
  );
  @override
  late final GeneratedColumn<String> cancelReason = GeneratedColumn<String>(
    'cancel_reason',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _cancelCommentMeta = const VerificationMeta(
    'cancelComment',
  );
  @override
  late final GeneratedColumn<String> cancelComment = GeneratedColumn<String>(
    'cancel_comment',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _correctedAtMeta = const VerificationMeta(
    'correctedAt',
  );
  @override
  late final GeneratedColumn<DateTime> correctedAt = GeneratedColumn<DateTime>(
    'corrected_at',
    aliasedName,
    true,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _durationMsMeta = const VerificationMeta(
    'durationMs',
  );
  @override
  late final GeneratedColumn<int> durationMs = GeneratedColumn<int>(
    'duration_ms',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _clockAnchorMsMeta = const VerificationMeta(
    'clockAnchorMs',
  );
  @override
  late final GeneratedColumn<int> clockAnchorMs = GeneratedColumn<int>(
    'clock_anchor_ms',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    userId,
    projectId,
    outletId,
    configVersion,
    templateKey,
    revision,
    status,
    startedAt,
    finishedAt,
    startLatitude,
    startLongitude,
    startAccuracyM,
    finishLatitude,
    finishLongitude,
    finishAccuracyM,
    rejection,
    rejectedAt,
    outletAttrs,
    cancelledAt,
    cancelReason,
    cancelComment,
    correctedAt,
    durationMs,
    clockAnchorMs,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'visits';
  @override
  VerificationContext validateIntegrity(
    Insertable<VisitRow> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('user_id')) {
      context.handle(
        _userIdMeta,
        userId.isAcceptableOrUnknown(data['user_id']!, _userIdMeta),
      );
    } else if (isInserting) {
      context.missing(_userIdMeta);
    }
    if (data.containsKey('project_id')) {
      context.handle(
        _projectIdMeta,
        projectId.isAcceptableOrUnknown(data['project_id']!, _projectIdMeta),
      );
    } else if (isInserting) {
      context.missing(_projectIdMeta);
    }
    if (data.containsKey('outlet_id')) {
      context.handle(
        _outletIdMeta,
        outletId.isAcceptableOrUnknown(data['outlet_id']!, _outletIdMeta),
      );
    } else if (isInserting) {
      context.missing(_outletIdMeta);
    }
    if (data.containsKey('config_version')) {
      context.handle(
        _configVersionMeta,
        configVersion.isAcceptableOrUnknown(
          data['config_version']!,
          _configVersionMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_configVersionMeta);
    }
    if (data.containsKey('template_key')) {
      context.handle(
        _templateKeyMeta,
        templateKey.isAcceptableOrUnknown(
          data['template_key']!,
          _templateKeyMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_templateKeyMeta);
    }
    if (data.containsKey('revision')) {
      context.handle(
        _revisionMeta,
        revision.isAcceptableOrUnknown(data['revision']!, _revisionMeta),
      );
    }
    if (data.containsKey('started_at')) {
      context.handle(
        _startedAtMeta,
        startedAt.isAcceptableOrUnknown(data['started_at']!, _startedAtMeta),
      );
    } else if (isInserting) {
      context.missing(_startedAtMeta);
    }
    if (data.containsKey('finished_at')) {
      context.handle(
        _finishedAtMeta,
        finishedAt.isAcceptableOrUnknown(data['finished_at']!, _finishedAtMeta),
      );
    }
    if (data.containsKey('start_latitude')) {
      context.handle(
        _startLatitudeMeta,
        startLatitude.isAcceptableOrUnknown(
          data['start_latitude']!,
          _startLatitudeMeta,
        ),
      );
    }
    if (data.containsKey('start_longitude')) {
      context.handle(
        _startLongitudeMeta,
        startLongitude.isAcceptableOrUnknown(
          data['start_longitude']!,
          _startLongitudeMeta,
        ),
      );
    }
    if (data.containsKey('start_accuracy_m')) {
      context.handle(
        _startAccuracyMMeta,
        startAccuracyM.isAcceptableOrUnknown(
          data['start_accuracy_m']!,
          _startAccuracyMMeta,
        ),
      );
    }
    if (data.containsKey('finish_latitude')) {
      context.handle(
        _finishLatitudeMeta,
        finishLatitude.isAcceptableOrUnknown(
          data['finish_latitude']!,
          _finishLatitudeMeta,
        ),
      );
    }
    if (data.containsKey('finish_longitude')) {
      context.handle(
        _finishLongitudeMeta,
        finishLongitude.isAcceptableOrUnknown(
          data['finish_longitude']!,
          _finishLongitudeMeta,
        ),
      );
    }
    if (data.containsKey('finish_accuracy_m')) {
      context.handle(
        _finishAccuracyMMeta,
        finishAccuracyM.isAcceptableOrUnknown(
          data['finish_accuracy_m']!,
          _finishAccuracyMMeta,
        ),
      );
    }
    if (data.containsKey('rejection')) {
      context.handle(
        _rejectionMeta,
        rejection.isAcceptableOrUnknown(data['rejection']!, _rejectionMeta),
      );
    }
    if (data.containsKey('rejected_at')) {
      context.handle(
        _rejectedAtMeta,
        rejectedAt.isAcceptableOrUnknown(data['rejected_at']!, _rejectedAtMeta),
      );
    }
    if (data.containsKey('outlet_attrs')) {
      context.handle(
        _outletAttrsMeta,
        outletAttrs.isAcceptableOrUnknown(
          data['outlet_attrs']!,
          _outletAttrsMeta,
        ),
      );
    }
    if (data.containsKey('cancelled_at')) {
      context.handle(
        _cancelledAtMeta,
        cancelledAt.isAcceptableOrUnknown(
          data['cancelled_at']!,
          _cancelledAtMeta,
        ),
      );
    }
    if (data.containsKey('cancel_reason')) {
      context.handle(
        _cancelReasonMeta,
        cancelReason.isAcceptableOrUnknown(
          data['cancel_reason']!,
          _cancelReasonMeta,
        ),
      );
    }
    if (data.containsKey('cancel_comment')) {
      context.handle(
        _cancelCommentMeta,
        cancelComment.isAcceptableOrUnknown(
          data['cancel_comment']!,
          _cancelCommentMeta,
        ),
      );
    }
    if (data.containsKey('corrected_at')) {
      context.handle(
        _correctedAtMeta,
        correctedAt.isAcceptableOrUnknown(
          data['corrected_at']!,
          _correctedAtMeta,
        ),
      );
    }
    if (data.containsKey('duration_ms')) {
      context.handle(
        _durationMsMeta,
        durationMs.isAcceptableOrUnknown(data['duration_ms']!, _durationMsMeta),
      );
    }
    if (data.containsKey('clock_anchor_ms')) {
      context.handle(
        _clockAnchorMsMeta,
        clockAnchorMs.isAcceptableOrUnknown(
          data['clock_anchor_ms']!,
          _clockAnchorMsMeta,
        ),
      );
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  VisitRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return VisitRow(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      userId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}user_id'],
      )!,
      projectId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}project_id'],
      )!,
      outletId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}outlet_id'],
      )!,
      configVersion: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}config_version'],
      )!,
      templateKey: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}template_key'],
      )!,
      revision: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}revision'],
      )!,
      status: $VisitsTable.$converterstatus.fromSql(
        attachedDatabase.typeMapping.read(
          DriftSqlType.string,
          data['${effectivePrefix}status'],
        )!,
      ),
      startedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}started_at'],
      )!,
      finishedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}finished_at'],
      ),
      startLatitude: attachedDatabase.typeMapping.read(
        DriftSqlType.double,
        data['${effectivePrefix}start_latitude'],
      ),
      startLongitude: attachedDatabase.typeMapping.read(
        DriftSqlType.double,
        data['${effectivePrefix}start_longitude'],
      ),
      startAccuracyM: attachedDatabase.typeMapping.read(
        DriftSqlType.double,
        data['${effectivePrefix}start_accuracy_m'],
      ),
      finishLatitude: attachedDatabase.typeMapping.read(
        DriftSqlType.double,
        data['${effectivePrefix}finish_latitude'],
      ),
      finishLongitude: attachedDatabase.typeMapping.read(
        DriftSqlType.double,
        data['${effectivePrefix}finish_longitude'],
      ),
      finishAccuracyM: attachedDatabase.typeMapping.read(
        DriftSqlType.double,
        data['${effectivePrefix}finish_accuracy_m'],
      ),
      rejection: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}rejection'],
      ),
      rejectedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}rejected_at'],
      ),
      outletAttrs: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}outlet_attrs'],
      ),
      cancelledAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}cancelled_at'],
      ),
      cancelReason: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}cancel_reason'],
      ),
      cancelComment: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}cancel_comment'],
      ),
      correctedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}corrected_at'],
      ),
      durationMs: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}duration_ms'],
      ),
      clockAnchorMs: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}clock_anchor_ms'],
      ),
    );
  }

  @override
  $VisitsTable createAlias(String alias) {
    return $VisitsTable(attachedDatabase, alias);
  }

  static JsonTypeConverter2<VisitStatus, String, String> $converterstatus =
      const EnumNameConverter<VisitStatus>(VisitStatus.values);
}

class VisitRow extends DataClass implements Insertable<VisitRow> {
  final String id;
  final String userId;
  final String projectId;
  final String outletId;
  final int configVersion;
  final String templateKey;
  final int revision;
  final VisitStatus status;
  final DateTime startedAt;
  final DateTime? finishedAt;
  final double? startLatitude;
  final double? startLongitude;
  final double? startAccuracyM;
  final double? finishLatitude;
  final double? finishLongitude;
  final double? finishAccuracyM;

  /// `code` of the rejection (`VisitRejected`), or the HTTP status when the body has none.
  final String? rejection;

  /// When the server rejected it: a rejected visit stays [rejectedRetention] from then (ADR-0046).
  final DateTime? rejectedAt;

  /// Attributes of the outlet at the visit start, JSON «name → string» (ADR-0033 p. 3): conditions
  /// of the visit read them, not the outlet as it is now. Null for a visit started by a build
  /// without them.
  final String? outletAttrs;

  /// Set: the worker cancelled the visit (В4, ADR-0047 p. 1). It is sent as a header with the
  /// reason; [finishedAt] is the cancellation time on the device and does not go to the server.
  final DateTime? cancelledAt;

  /// Key of the cancel reason of the project (`settings.cancel_reasons` of the pull).
  final String? cancelReason;
  final String? cancelComment;

  /// When the last correction was finished (revision above 1, ADR-0040 p. 3, ADR-0047 p. 2).
  final DateTime? correctedAt;

  /// Time in the visit by the monotonic clock up to [clockAnchorMs], milliseconds (Г4, ADR-0047
  /// p. 3); null for a visit started by a build without it.
  final int? durationMs;

  /// The monotonic clock (time since boot) when [durationMs] was last brought up to date; null
  /// once the visit is finished or cancelled: [durationMs] is then its duration.
  final int? clockAnchorMs;
  const VisitRow({
    required this.id,
    required this.userId,
    required this.projectId,
    required this.outletId,
    required this.configVersion,
    required this.templateKey,
    required this.revision,
    required this.status,
    required this.startedAt,
    this.finishedAt,
    this.startLatitude,
    this.startLongitude,
    this.startAccuracyM,
    this.finishLatitude,
    this.finishLongitude,
    this.finishAccuracyM,
    this.rejection,
    this.rejectedAt,
    this.outletAttrs,
    this.cancelledAt,
    this.cancelReason,
    this.cancelComment,
    this.correctedAt,
    this.durationMs,
    this.clockAnchorMs,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['user_id'] = Variable<String>(userId);
    map['project_id'] = Variable<String>(projectId);
    map['outlet_id'] = Variable<String>(outletId);
    map['config_version'] = Variable<int>(configVersion);
    map['template_key'] = Variable<String>(templateKey);
    map['revision'] = Variable<int>(revision);
    {
      map['status'] = Variable<String>(
        $VisitsTable.$converterstatus.toSql(status),
      );
    }
    map['started_at'] = Variable<DateTime>(startedAt);
    if (!nullToAbsent || finishedAt != null) {
      map['finished_at'] = Variable<DateTime>(finishedAt);
    }
    if (!nullToAbsent || startLatitude != null) {
      map['start_latitude'] = Variable<double>(startLatitude);
    }
    if (!nullToAbsent || startLongitude != null) {
      map['start_longitude'] = Variable<double>(startLongitude);
    }
    if (!nullToAbsent || startAccuracyM != null) {
      map['start_accuracy_m'] = Variable<double>(startAccuracyM);
    }
    if (!nullToAbsent || finishLatitude != null) {
      map['finish_latitude'] = Variable<double>(finishLatitude);
    }
    if (!nullToAbsent || finishLongitude != null) {
      map['finish_longitude'] = Variable<double>(finishLongitude);
    }
    if (!nullToAbsent || finishAccuracyM != null) {
      map['finish_accuracy_m'] = Variable<double>(finishAccuracyM);
    }
    if (!nullToAbsent || rejection != null) {
      map['rejection'] = Variable<String>(rejection);
    }
    if (!nullToAbsent || rejectedAt != null) {
      map['rejected_at'] = Variable<DateTime>(rejectedAt);
    }
    if (!nullToAbsent || outletAttrs != null) {
      map['outlet_attrs'] = Variable<String>(outletAttrs);
    }
    if (!nullToAbsent || cancelledAt != null) {
      map['cancelled_at'] = Variable<DateTime>(cancelledAt);
    }
    if (!nullToAbsent || cancelReason != null) {
      map['cancel_reason'] = Variable<String>(cancelReason);
    }
    if (!nullToAbsent || cancelComment != null) {
      map['cancel_comment'] = Variable<String>(cancelComment);
    }
    if (!nullToAbsent || correctedAt != null) {
      map['corrected_at'] = Variable<DateTime>(correctedAt);
    }
    if (!nullToAbsent || durationMs != null) {
      map['duration_ms'] = Variable<int>(durationMs);
    }
    if (!nullToAbsent || clockAnchorMs != null) {
      map['clock_anchor_ms'] = Variable<int>(clockAnchorMs);
    }
    return map;
  }

  VisitsCompanion toCompanion(bool nullToAbsent) {
    return VisitsCompanion(
      id: Value(id),
      userId: Value(userId),
      projectId: Value(projectId),
      outletId: Value(outletId),
      configVersion: Value(configVersion),
      templateKey: Value(templateKey),
      revision: Value(revision),
      status: Value(status),
      startedAt: Value(startedAt),
      finishedAt: finishedAt == null && nullToAbsent
          ? const Value.absent()
          : Value(finishedAt),
      startLatitude: startLatitude == null && nullToAbsent
          ? const Value.absent()
          : Value(startLatitude),
      startLongitude: startLongitude == null && nullToAbsent
          ? const Value.absent()
          : Value(startLongitude),
      startAccuracyM: startAccuracyM == null && nullToAbsent
          ? const Value.absent()
          : Value(startAccuracyM),
      finishLatitude: finishLatitude == null && nullToAbsent
          ? const Value.absent()
          : Value(finishLatitude),
      finishLongitude: finishLongitude == null && nullToAbsent
          ? const Value.absent()
          : Value(finishLongitude),
      finishAccuracyM: finishAccuracyM == null && nullToAbsent
          ? const Value.absent()
          : Value(finishAccuracyM),
      rejection: rejection == null && nullToAbsent
          ? const Value.absent()
          : Value(rejection),
      rejectedAt: rejectedAt == null && nullToAbsent
          ? const Value.absent()
          : Value(rejectedAt),
      outletAttrs: outletAttrs == null && nullToAbsent
          ? const Value.absent()
          : Value(outletAttrs),
      cancelledAt: cancelledAt == null && nullToAbsent
          ? const Value.absent()
          : Value(cancelledAt),
      cancelReason: cancelReason == null && nullToAbsent
          ? const Value.absent()
          : Value(cancelReason),
      cancelComment: cancelComment == null && nullToAbsent
          ? const Value.absent()
          : Value(cancelComment),
      correctedAt: correctedAt == null && nullToAbsent
          ? const Value.absent()
          : Value(correctedAt),
      durationMs: durationMs == null && nullToAbsent
          ? const Value.absent()
          : Value(durationMs),
      clockAnchorMs: clockAnchorMs == null && nullToAbsent
          ? const Value.absent()
          : Value(clockAnchorMs),
    );
  }

  factory VisitRow.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return VisitRow(
      id: serializer.fromJson<String>(json['id']),
      userId: serializer.fromJson<String>(json['userId']),
      projectId: serializer.fromJson<String>(json['projectId']),
      outletId: serializer.fromJson<String>(json['outletId']),
      configVersion: serializer.fromJson<int>(json['configVersion']),
      templateKey: serializer.fromJson<String>(json['templateKey']),
      revision: serializer.fromJson<int>(json['revision']),
      status: $VisitsTable.$converterstatus.fromJson(
        serializer.fromJson<String>(json['status']),
      ),
      startedAt: serializer.fromJson<DateTime>(json['startedAt']),
      finishedAt: serializer.fromJson<DateTime?>(json['finishedAt']),
      startLatitude: serializer.fromJson<double?>(json['startLatitude']),
      startLongitude: serializer.fromJson<double?>(json['startLongitude']),
      startAccuracyM: serializer.fromJson<double?>(json['startAccuracyM']),
      finishLatitude: serializer.fromJson<double?>(json['finishLatitude']),
      finishLongitude: serializer.fromJson<double?>(json['finishLongitude']),
      finishAccuracyM: serializer.fromJson<double?>(json['finishAccuracyM']),
      rejection: serializer.fromJson<String?>(json['rejection']),
      rejectedAt: serializer.fromJson<DateTime?>(json['rejectedAt']),
      outletAttrs: serializer.fromJson<String?>(json['outletAttrs']),
      cancelledAt: serializer.fromJson<DateTime?>(json['cancelledAt']),
      cancelReason: serializer.fromJson<String?>(json['cancelReason']),
      cancelComment: serializer.fromJson<String?>(json['cancelComment']),
      correctedAt: serializer.fromJson<DateTime?>(json['correctedAt']),
      durationMs: serializer.fromJson<int?>(json['durationMs']),
      clockAnchorMs: serializer.fromJson<int?>(json['clockAnchorMs']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'userId': serializer.toJson<String>(userId),
      'projectId': serializer.toJson<String>(projectId),
      'outletId': serializer.toJson<String>(outletId),
      'configVersion': serializer.toJson<int>(configVersion),
      'templateKey': serializer.toJson<String>(templateKey),
      'revision': serializer.toJson<int>(revision),
      'status': serializer.toJson<String>(
        $VisitsTable.$converterstatus.toJson(status),
      ),
      'startedAt': serializer.toJson<DateTime>(startedAt),
      'finishedAt': serializer.toJson<DateTime?>(finishedAt),
      'startLatitude': serializer.toJson<double?>(startLatitude),
      'startLongitude': serializer.toJson<double?>(startLongitude),
      'startAccuracyM': serializer.toJson<double?>(startAccuracyM),
      'finishLatitude': serializer.toJson<double?>(finishLatitude),
      'finishLongitude': serializer.toJson<double?>(finishLongitude),
      'finishAccuracyM': serializer.toJson<double?>(finishAccuracyM),
      'rejection': serializer.toJson<String?>(rejection),
      'rejectedAt': serializer.toJson<DateTime?>(rejectedAt),
      'outletAttrs': serializer.toJson<String?>(outletAttrs),
      'cancelledAt': serializer.toJson<DateTime?>(cancelledAt),
      'cancelReason': serializer.toJson<String?>(cancelReason),
      'cancelComment': serializer.toJson<String?>(cancelComment),
      'correctedAt': serializer.toJson<DateTime?>(correctedAt),
      'durationMs': serializer.toJson<int?>(durationMs),
      'clockAnchorMs': serializer.toJson<int?>(clockAnchorMs),
    };
  }

  VisitRow copyWith({
    String? id,
    String? userId,
    String? projectId,
    String? outletId,
    int? configVersion,
    String? templateKey,
    int? revision,
    VisitStatus? status,
    DateTime? startedAt,
    Value<DateTime?> finishedAt = const Value.absent(),
    Value<double?> startLatitude = const Value.absent(),
    Value<double?> startLongitude = const Value.absent(),
    Value<double?> startAccuracyM = const Value.absent(),
    Value<double?> finishLatitude = const Value.absent(),
    Value<double?> finishLongitude = const Value.absent(),
    Value<double?> finishAccuracyM = const Value.absent(),
    Value<String?> rejection = const Value.absent(),
    Value<DateTime?> rejectedAt = const Value.absent(),
    Value<String?> outletAttrs = const Value.absent(),
    Value<DateTime?> cancelledAt = const Value.absent(),
    Value<String?> cancelReason = const Value.absent(),
    Value<String?> cancelComment = const Value.absent(),
    Value<DateTime?> correctedAt = const Value.absent(),
    Value<int?> durationMs = const Value.absent(),
    Value<int?> clockAnchorMs = const Value.absent(),
  }) => VisitRow(
    id: id ?? this.id,
    userId: userId ?? this.userId,
    projectId: projectId ?? this.projectId,
    outletId: outletId ?? this.outletId,
    configVersion: configVersion ?? this.configVersion,
    templateKey: templateKey ?? this.templateKey,
    revision: revision ?? this.revision,
    status: status ?? this.status,
    startedAt: startedAt ?? this.startedAt,
    finishedAt: finishedAt.present ? finishedAt.value : this.finishedAt,
    startLatitude: startLatitude.present
        ? startLatitude.value
        : this.startLatitude,
    startLongitude: startLongitude.present
        ? startLongitude.value
        : this.startLongitude,
    startAccuracyM: startAccuracyM.present
        ? startAccuracyM.value
        : this.startAccuracyM,
    finishLatitude: finishLatitude.present
        ? finishLatitude.value
        : this.finishLatitude,
    finishLongitude: finishLongitude.present
        ? finishLongitude.value
        : this.finishLongitude,
    finishAccuracyM: finishAccuracyM.present
        ? finishAccuracyM.value
        : this.finishAccuracyM,
    rejection: rejection.present ? rejection.value : this.rejection,
    rejectedAt: rejectedAt.present ? rejectedAt.value : this.rejectedAt,
    outletAttrs: outletAttrs.present ? outletAttrs.value : this.outletAttrs,
    cancelledAt: cancelledAt.present ? cancelledAt.value : this.cancelledAt,
    cancelReason: cancelReason.present ? cancelReason.value : this.cancelReason,
    cancelComment: cancelComment.present
        ? cancelComment.value
        : this.cancelComment,
    correctedAt: correctedAt.present ? correctedAt.value : this.correctedAt,
    durationMs: durationMs.present ? durationMs.value : this.durationMs,
    clockAnchorMs: clockAnchorMs.present
        ? clockAnchorMs.value
        : this.clockAnchorMs,
  );
  VisitRow copyWithCompanion(VisitsCompanion data) {
    return VisitRow(
      id: data.id.present ? data.id.value : this.id,
      userId: data.userId.present ? data.userId.value : this.userId,
      projectId: data.projectId.present ? data.projectId.value : this.projectId,
      outletId: data.outletId.present ? data.outletId.value : this.outletId,
      configVersion: data.configVersion.present
          ? data.configVersion.value
          : this.configVersion,
      templateKey: data.templateKey.present
          ? data.templateKey.value
          : this.templateKey,
      revision: data.revision.present ? data.revision.value : this.revision,
      status: data.status.present ? data.status.value : this.status,
      startedAt: data.startedAt.present ? data.startedAt.value : this.startedAt,
      finishedAt: data.finishedAt.present
          ? data.finishedAt.value
          : this.finishedAt,
      startLatitude: data.startLatitude.present
          ? data.startLatitude.value
          : this.startLatitude,
      startLongitude: data.startLongitude.present
          ? data.startLongitude.value
          : this.startLongitude,
      startAccuracyM: data.startAccuracyM.present
          ? data.startAccuracyM.value
          : this.startAccuracyM,
      finishLatitude: data.finishLatitude.present
          ? data.finishLatitude.value
          : this.finishLatitude,
      finishLongitude: data.finishLongitude.present
          ? data.finishLongitude.value
          : this.finishLongitude,
      finishAccuracyM: data.finishAccuracyM.present
          ? data.finishAccuracyM.value
          : this.finishAccuracyM,
      rejection: data.rejection.present ? data.rejection.value : this.rejection,
      rejectedAt: data.rejectedAt.present
          ? data.rejectedAt.value
          : this.rejectedAt,
      outletAttrs: data.outletAttrs.present
          ? data.outletAttrs.value
          : this.outletAttrs,
      cancelledAt: data.cancelledAt.present
          ? data.cancelledAt.value
          : this.cancelledAt,
      cancelReason: data.cancelReason.present
          ? data.cancelReason.value
          : this.cancelReason,
      cancelComment: data.cancelComment.present
          ? data.cancelComment.value
          : this.cancelComment,
      correctedAt: data.correctedAt.present
          ? data.correctedAt.value
          : this.correctedAt,
      durationMs: data.durationMs.present
          ? data.durationMs.value
          : this.durationMs,
      clockAnchorMs: data.clockAnchorMs.present
          ? data.clockAnchorMs.value
          : this.clockAnchorMs,
    );
  }

  @override
  String toString() {
    return (StringBuffer('VisitRow(')
          ..write('id: $id, ')
          ..write('userId: $userId, ')
          ..write('projectId: $projectId, ')
          ..write('outletId: $outletId, ')
          ..write('configVersion: $configVersion, ')
          ..write('templateKey: $templateKey, ')
          ..write('revision: $revision, ')
          ..write('status: $status, ')
          ..write('startedAt: $startedAt, ')
          ..write('finishedAt: $finishedAt, ')
          ..write('startLatitude: $startLatitude, ')
          ..write('startLongitude: $startLongitude, ')
          ..write('startAccuracyM: $startAccuracyM, ')
          ..write('finishLatitude: $finishLatitude, ')
          ..write('finishLongitude: $finishLongitude, ')
          ..write('finishAccuracyM: $finishAccuracyM, ')
          ..write('rejection: $rejection, ')
          ..write('rejectedAt: $rejectedAt, ')
          ..write('outletAttrs: $outletAttrs, ')
          ..write('cancelledAt: $cancelledAt, ')
          ..write('cancelReason: $cancelReason, ')
          ..write('cancelComment: $cancelComment, ')
          ..write('correctedAt: $correctedAt, ')
          ..write('durationMs: $durationMs, ')
          ..write('clockAnchorMs: $clockAnchorMs')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hashAll([
    id,
    userId,
    projectId,
    outletId,
    configVersion,
    templateKey,
    revision,
    status,
    startedAt,
    finishedAt,
    startLatitude,
    startLongitude,
    startAccuracyM,
    finishLatitude,
    finishLongitude,
    finishAccuracyM,
    rejection,
    rejectedAt,
    outletAttrs,
    cancelledAt,
    cancelReason,
    cancelComment,
    correctedAt,
    durationMs,
    clockAnchorMs,
  ]);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is VisitRow &&
          other.id == this.id &&
          other.userId == this.userId &&
          other.projectId == this.projectId &&
          other.outletId == this.outletId &&
          other.configVersion == this.configVersion &&
          other.templateKey == this.templateKey &&
          other.revision == this.revision &&
          other.status == this.status &&
          other.startedAt == this.startedAt &&
          other.finishedAt == this.finishedAt &&
          other.startLatitude == this.startLatitude &&
          other.startLongitude == this.startLongitude &&
          other.startAccuracyM == this.startAccuracyM &&
          other.finishLatitude == this.finishLatitude &&
          other.finishLongitude == this.finishLongitude &&
          other.finishAccuracyM == this.finishAccuracyM &&
          other.rejection == this.rejection &&
          other.rejectedAt == this.rejectedAt &&
          other.outletAttrs == this.outletAttrs &&
          other.cancelledAt == this.cancelledAt &&
          other.cancelReason == this.cancelReason &&
          other.cancelComment == this.cancelComment &&
          other.correctedAt == this.correctedAt &&
          other.durationMs == this.durationMs &&
          other.clockAnchorMs == this.clockAnchorMs);
}

class VisitsCompanion extends UpdateCompanion<VisitRow> {
  final Value<String> id;
  final Value<String> userId;
  final Value<String> projectId;
  final Value<String> outletId;
  final Value<int> configVersion;
  final Value<String> templateKey;
  final Value<int> revision;
  final Value<VisitStatus> status;
  final Value<DateTime> startedAt;
  final Value<DateTime?> finishedAt;
  final Value<double?> startLatitude;
  final Value<double?> startLongitude;
  final Value<double?> startAccuracyM;
  final Value<double?> finishLatitude;
  final Value<double?> finishLongitude;
  final Value<double?> finishAccuracyM;
  final Value<String?> rejection;
  final Value<DateTime?> rejectedAt;
  final Value<String?> outletAttrs;
  final Value<DateTime?> cancelledAt;
  final Value<String?> cancelReason;
  final Value<String?> cancelComment;
  final Value<DateTime?> correctedAt;
  final Value<int?> durationMs;
  final Value<int?> clockAnchorMs;
  final Value<int> rowid;
  const VisitsCompanion({
    this.id = const Value.absent(),
    this.userId = const Value.absent(),
    this.projectId = const Value.absent(),
    this.outletId = const Value.absent(),
    this.configVersion = const Value.absent(),
    this.templateKey = const Value.absent(),
    this.revision = const Value.absent(),
    this.status = const Value.absent(),
    this.startedAt = const Value.absent(),
    this.finishedAt = const Value.absent(),
    this.startLatitude = const Value.absent(),
    this.startLongitude = const Value.absent(),
    this.startAccuracyM = const Value.absent(),
    this.finishLatitude = const Value.absent(),
    this.finishLongitude = const Value.absent(),
    this.finishAccuracyM = const Value.absent(),
    this.rejection = const Value.absent(),
    this.rejectedAt = const Value.absent(),
    this.outletAttrs = const Value.absent(),
    this.cancelledAt = const Value.absent(),
    this.cancelReason = const Value.absent(),
    this.cancelComment = const Value.absent(),
    this.correctedAt = const Value.absent(),
    this.durationMs = const Value.absent(),
    this.clockAnchorMs = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  VisitsCompanion.insert({
    required String id,
    required String userId,
    required String projectId,
    required String outletId,
    required int configVersion,
    required String templateKey,
    this.revision = const Value.absent(),
    required VisitStatus status,
    required DateTime startedAt,
    this.finishedAt = const Value.absent(),
    this.startLatitude = const Value.absent(),
    this.startLongitude = const Value.absent(),
    this.startAccuracyM = const Value.absent(),
    this.finishLatitude = const Value.absent(),
    this.finishLongitude = const Value.absent(),
    this.finishAccuracyM = const Value.absent(),
    this.rejection = const Value.absent(),
    this.rejectedAt = const Value.absent(),
    this.outletAttrs = const Value.absent(),
    this.cancelledAt = const Value.absent(),
    this.cancelReason = const Value.absent(),
    this.cancelComment = const Value.absent(),
    this.correctedAt = const Value.absent(),
    this.durationMs = const Value.absent(),
    this.clockAnchorMs = const Value.absent(),
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       userId = Value(userId),
       projectId = Value(projectId),
       outletId = Value(outletId),
       configVersion = Value(configVersion),
       templateKey = Value(templateKey),
       status = Value(status),
       startedAt = Value(startedAt);
  static Insertable<VisitRow> custom({
    Expression<String>? id,
    Expression<String>? userId,
    Expression<String>? projectId,
    Expression<String>? outletId,
    Expression<int>? configVersion,
    Expression<String>? templateKey,
    Expression<int>? revision,
    Expression<String>? status,
    Expression<DateTime>? startedAt,
    Expression<DateTime>? finishedAt,
    Expression<double>? startLatitude,
    Expression<double>? startLongitude,
    Expression<double>? startAccuracyM,
    Expression<double>? finishLatitude,
    Expression<double>? finishLongitude,
    Expression<double>? finishAccuracyM,
    Expression<String>? rejection,
    Expression<DateTime>? rejectedAt,
    Expression<String>? outletAttrs,
    Expression<DateTime>? cancelledAt,
    Expression<String>? cancelReason,
    Expression<String>? cancelComment,
    Expression<DateTime>? correctedAt,
    Expression<int>? durationMs,
    Expression<int>? clockAnchorMs,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (userId != null) 'user_id': userId,
      if (projectId != null) 'project_id': projectId,
      if (outletId != null) 'outlet_id': outletId,
      if (configVersion != null) 'config_version': configVersion,
      if (templateKey != null) 'template_key': templateKey,
      if (revision != null) 'revision': revision,
      if (status != null) 'status': status,
      if (startedAt != null) 'started_at': startedAt,
      if (finishedAt != null) 'finished_at': finishedAt,
      if (startLatitude != null) 'start_latitude': startLatitude,
      if (startLongitude != null) 'start_longitude': startLongitude,
      if (startAccuracyM != null) 'start_accuracy_m': startAccuracyM,
      if (finishLatitude != null) 'finish_latitude': finishLatitude,
      if (finishLongitude != null) 'finish_longitude': finishLongitude,
      if (finishAccuracyM != null) 'finish_accuracy_m': finishAccuracyM,
      if (rejection != null) 'rejection': rejection,
      if (rejectedAt != null) 'rejected_at': rejectedAt,
      if (outletAttrs != null) 'outlet_attrs': outletAttrs,
      if (cancelledAt != null) 'cancelled_at': cancelledAt,
      if (cancelReason != null) 'cancel_reason': cancelReason,
      if (cancelComment != null) 'cancel_comment': cancelComment,
      if (correctedAt != null) 'corrected_at': correctedAt,
      if (durationMs != null) 'duration_ms': durationMs,
      if (clockAnchorMs != null) 'clock_anchor_ms': clockAnchorMs,
      if (rowid != null) 'rowid': rowid,
    });
  }

  VisitsCompanion copyWith({
    Value<String>? id,
    Value<String>? userId,
    Value<String>? projectId,
    Value<String>? outletId,
    Value<int>? configVersion,
    Value<String>? templateKey,
    Value<int>? revision,
    Value<VisitStatus>? status,
    Value<DateTime>? startedAt,
    Value<DateTime?>? finishedAt,
    Value<double?>? startLatitude,
    Value<double?>? startLongitude,
    Value<double?>? startAccuracyM,
    Value<double?>? finishLatitude,
    Value<double?>? finishLongitude,
    Value<double?>? finishAccuracyM,
    Value<String?>? rejection,
    Value<DateTime?>? rejectedAt,
    Value<String?>? outletAttrs,
    Value<DateTime?>? cancelledAt,
    Value<String?>? cancelReason,
    Value<String?>? cancelComment,
    Value<DateTime?>? correctedAt,
    Value<int?>? durationMs,
    Value<int?>? clockAnchorMs,
    Value<int>? rowid,
  }) {
    return VisitsCompanion(
      id: id ?? this.id,
      userId: userId ?? this.userId,
      projectId: projectId ?? this.projectId,
      outletId: outletId ?? this.outletId,
      configVersion: configVersion ?? this.configVersion,
      templateKey: templateKey ?? this.templateKey,
      revision: revision ?? this.revision,
      status: status ?? this.status,
      startedAt: startedAt ?? this.startedAt,
      finishedAt: finishedAt ?? this.finishedAt,
      startLatitude: startLatitude ?? this.startLatitude,
      startLongitude: startLongitude ?? this.startLongitude,
      startAccuracyM: startAccuracyM ?? this.startAccuracyM,
      finishLatitude: finishLatitude ?? this.finishLatitude,
      finishLongitude: finishLongitude ?? this.finishLongitude,
      finishAccuracyM: finishAccuracyM ?? this.finishAccuracyM,
      rejection: rejection ?? this.rejection,
      rejectedAt: rejectedAt ?? this.rejectedAt,
      outletAttrs: outletAttrs ?? this.outletAttrs,
      cancelledAt: cancelledAt ?? this.cancelledAt,
      cancelReason: cancelReason ?? this.cancelReason,
      cancelComment: cancelComment ?? this.cancelComment,
      correctedAt: correctedAt ?? this.correctedAt,
      durationMs: durationMs ?? this.durationMs,
      clockAnchorMs: clockAnchorMs ?? this.clockAnchorMs,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (userId.present) {
      map['user_id'] = Variable<String>(userId.value);
    }
    if (projectId.present) {
      map['project_id'] = Variable<String>(projectId.value);
    }
    if (outletId.present) {
      map['outlet_id'] = Variable<String>(outletId.value);
    }
    if (configVersion.present) {
      map['config_version'] = Variable<int>(configVersion.value);
    }
    if (templateKey.present) {
      map['template_key'] = Variable<String>(templateKey.value);
    }
    if (revision.present) {
      map['revision'] = Variable<int>(revision.value);
    }
    if (status.present) {
      map['status'] = Variable<String>(
        $VisitsTable.$converterstatus.toSql(status.value),
      );
    }
    if (startedAt.present) {
      map['started_at'] = Variable<DateTime>(startedAt.value);
    }
    if (finishedAt.present) {
      map['finished_at'] = Variable<DateTime>(finishedAt.value);
    }
    if (startLatitude.present) {
      map['start_latitude'] = Variable<double>(startLatitude.value);
    }
    if (startLongitude.present) {
      map['start_longitude'] = Variable<double>(startLongitude.value);
    }
    if (startAccuracyM.present) {
      map['start_accuracy_m'] = Variable<double>(startAccuracyM.value);
    }
    if (finishLatitude.present) {
      map['finish_latitude'] = Variable<double>(finishLatitude.value);
    }
    if (finishLongitude.present) {
      map['finish_longitude'] = Variable<double>(finishLongitude.value);
    }
    if (finishAccuracyM.present) {
      map['finish_accuracy_m'] = Variable<double>(finishAccuracyM.value);
    }
    if (rejection.present) {
      map['rejection'] = Variable<String>(rejection.value);
    }
    if (rejectedAt.present) {
      map['rejected_at'] = Variable<DateTime>(rejectedAt.value);
    }
    if (outletAttrs.present) {
      map['outlet_attrs'] = Variable<String>(outletAttrs.value);
    }
    if (cancelledAt.present) {
      map['cancelled_at'] = Variable<DateTime>(cancelledAt.value);
    }
    if (cancelReason.present) {
      map['cancel_reason'] = Variable<String>(cancelReason.value);
    }
    if (cancelComment.present) {
      map['cancel_comment'] = Variable<String>(cancelComment.value);
    }
    if (correctedAt.present) {
      map['corrected_at'] = Variable<DateTime>(correctedAt.value);
    }
    if (durationMs.present) {
      map['duration_ms'] = Variable<int>(durationMs.value);
    }
    if (clockAnchorMs.present) {
      map['clock_anchor_ms'] = Variable<int>(clockAnchorMs.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('VisitsCompanion(')
          ..write('id: $id, ')
          ..write('userId: $userId, ')
          ..write('projectId: $projectId, ')
          ..write('outletId: $outletId, ')
          ..write('configVersion: $configVersion, ')
          ..write('templateKey: $templateKey, ')
          ..write('revision: $revision, ')
          ..write('status: $status, ')
          ..write('startedAt: $startedAt, ')
          ..write('finishedAt: $finishedAt, ')
          ..write('startLatitude: $startLatitude, ')
          ..write('startLongitude: $startLongitude, ')
          ..write('startAccuracyM: $startAccuracyM, ')
          ..write('finishLatitude: $finishLatitude, ')
          ..write('finishLongitude: $finishLongitude, ')
          ..write('finishAccuracyM: $finishAccuracyM, ')
          ..write('rejection: $rejection, ')
          ..write('rejectedAt: $rejectedAt, ')
          ..write('outletAttrs: $outletAttrs, ')
          ..write('cancelledAt: $cancelledAt, ')
          ..write('cancelReason: $cancelReason, ')
          ..write('cancelComment: $cancelComment, ')
          ..write('correctedAt: $correctedAt, ')
          ..write('durationMs: $durationMs, ')
          ..write('clockAnchorMs: $clockAnchorMs, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $VisitProductsTable extends VisitProducts
    with TableInfo<$VisitProductsTable, VisitProductRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $VisitProductsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _visitIdMeta = const VerificationMeta(
    'visitId',
  );
  @override
  late final GeneratedColumn<String> visitId = GeneratedColumn<String>(
    'visit_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
    defaultConstraints: GeneratedColumn.constraintIsAlways(
      'REFERENCES visits (id) ON DELETE CASCADE',
    ),
  );
  static const VerificationMeta _blockKeyMeta = const VerificationMeta(
    'blockKey',
  );
  @override
  late final GeneratedColumn<String> blockKey = GeneratedColumn<String>(
    'block_key',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _positionMeta = const VerificationMeta(
    'position',
  );
  @override
  late final GeneratedColumn<int> position = GeneratedColumn<int>(
    'position',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _productIdMeta = const VerificationMeta(
    'productId',
  );
  @override
  late final GeneratedColumn<String> productId = GeneratedColumn<String>(
    'product_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _externalCodeMeta = const VerificationMeta(
    'externalCode',
  );
  @override
  late final GeneratedColumn<String> externalCode = GeneratedColumn<String>(
    'external_code',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _nameMeta = const VerificationMeta('name');
  @override
  late final GeneratedColumn<String> name = GeneratedColumn<String>(
    'name',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _attrsMeta = const VerificationMeta('attrs');
  @override
  late final GeneratedColumn<String> attrs = GeneratedColumn<String>(
    'attrs',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [
    visitId,
    blockKey,
    position,
    productId,
    externalCode,
    name,
    attrs,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'visit_products';
  @override
  VerificationContext validateIntegrity(
    Insertable<VisitProductRow> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('visit_id')) {
      context.handle(
        _visitIdMeta,
        visitId.isAcceptableOrUnknown(data['visit_id']!, _visitIdMeta),
      );
    } else if (isInserting) {
      context.missing(_visitIdMeta);
    }
    if (data.containsKey('block_key')) {
      context.handle(
        _blockKeyMeta,
        blockKey.isAcceptableOrUnknown(data['block_key']!, _blockKeyMeta),
      );
    } else if (isInserting) {
      context.missing(_blockKeyMeta);
    }
    if (data.containsKey('position')) {
      context.handle(
        _positionMeta,
        position.isAcceptableOrUnknown(data['position']!, _positionMeta),
      );
    } else if (isInserting) {
      context.missing(_positionMeta);
    }
    if (data.containsKey('product_id')) {
      context.handle(
        _productIdMeta,
        productId.isAcceptableOrUnknown(data['product_id']!, _productIdMeta),
      );
    } else if (isInserting) {
      context.missing(_productIdMeta);
    }
    if (data.containsKey('external_code')) {
      context.handle(
        _externalCodeMeta,
        externalCode.isAcceptableOrUnknown(
          data['external_code']!,
          _externalCodeMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_externalCodeMeta);
    }
    if (data.containsKey('name')) {
      context.handle(
        _nameMeta,
        name.isAcceptableOrUnknown(data['name']!, _nameMeta),
      );
    } else if (isInserting) {
      context.missing(_nameMeta);
    }
    if (data.containsKey('attrs')) {
      context.handle(
        _attrsMeta,
        attrs.isAcceptableOrUnknown(data['attrs']!, _attrsMeta),
      );
    } else if (isInserting) {
      context.missing(_attrsMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {visitId, blockKey, productId};
  @override
  VisitProductRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return VisitProductRow(
      visitId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}visit_id'],
      )!,
      blockKey: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}block_key'],
      )!,
      position: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}position'],
      )!,
      productId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}product_id'],
      )!,
      externalCode: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}external_code'],
      )!,
      name: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}name'],
      )!,
      attrs: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}attrs'],
      )!,
    );
  }

  @override
  $VisitProductsTable createAlias(String alias) {
    return $VisitProductsTable(attachedDatabase, alias);
  }
}

class VisitProductRow extends DataClass implements Insertable<VisitProductRow> {
  final String visitId;
  final String blockKey;

  /// Order of the SKU in the block.
  final int position;
  final String productId;
  final String externalCode;
  final String name;

  /// Attributes of the SKU at the visit start, JSON «name → string»: `brand`, `category` and those
  /// of the import (ADR-0026 p. 2).
  final String attrs;
  const VisitProductRow({
    required this.visitId,
    required this.blockKey,
    required this.position,
    required this.productId,
    required this.externalCode,
    required this.name,
    required this.attrs,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['visit_id'] = Variable<String>(visitId);
    map['block_key'] = Variable<String>(blockKey);
    map['position'] = Variable<int>(position);
    map['product_id'] = Variable<String>(productId);
    map['external_code'] = Variable<String>(externalCode);
    map['name'] = Variable<String>(name);
    map['attrs'] = Variable<String>(attrs);
    return map;
  }

  VisitProductsCompanion toCompanion(bool nullToAbsent) {
    return VisitProductsCompanion(
      visitId: Value(visitId),
      blockKey: Value(blockKey),
      position: Value(position),
      productId: Value(productId),
      externalCode: Value(externalCode),
      name: Value(name),
      attrs: Value(attrs),
    );
  }

  factory VisitProductRow.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return VisitProductRow(
      visitId: serializer.fromJson<String>(json['visitId']),
      blockKey: serializer.fromJson<String>(json['blockKey']),
      position: serializer.fromJson<int>(json['position']),
      productId: serializer.fromJson<String>(json['productId']),
      externalCode: serializer.fromJson<String>(json['externalCode']),
      name: serializer.fromJson<String>(json['name']),
      attrs: serializer.fromJson<String>(json['attrs']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'visitId': serializer.toJson<String>(visitId),
      'blockKey': serializer.toJson<String>(blockKey),
      'position': serializer.toJson<int>(position),
      'productId': serializer.toJson<String>(productId),
      'externalCode': serializer.toJson<String>(externalCode),
      'name': serializer.toJson<String>(name),
      'attrs': serializer.toJson<String>(attrs),
    };
  }

  VisitProductRow copyWith({
    String? visitId,
    String? blockKey,
    int? position,
    String? productId,
    String? externalCode,
    String? name,
    String? attrs,
  }) => VisitProductRow(
    visitId: visitId ?? this.visitId,
    blockKey: blockKey ?? this.blockKey,
    position: position ?? this.position,
    productId: productId ?? this.productId,
    externalCode: externalCode ?? this.externalCode,
    name: name ?? this.name,
    attrs: attrs ?? this.attrs,
  );
  VisitProductRow copyWithCompanion(VisitProductsCompanion data) {
    return VisitProductRow(
      visitId: data.visitId.present ? data.visitId.value : this.visitId,
      blockKey: data.blockKey.present ? data.blockKey.value : this.blockKey,
      position: data.position.present ? data.position.value : this.position,
      productId: data.productId.present ? data.productId.value : this.productId,
      externalCode: data.externalCode.present
          ? data.externalCode.value
          : this.externalCode,
      name: data.name.present ? data.name.value : this.name,
      attrs: data.attrs.present ? data.attrs.value : this.attrs,
    );
  }

  @override
  String toString() {
    return (StringBuffer('VisitProductRow(')
          ..write('visitId: $visitId, ')
          ..write('blockKey: $blockKey, ')
          ..write('position: $position, ')
          ..write('productId: $productId, ')
          ..write('externalCode: $externalCode, ')
          ..write('name: $name, ')
          ..write('attrs: $attrs')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    visitId,
    blockKey,
    position,
    productId,
    externalCode,
    name,
    attrs,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is VisitProductRow &&
          other.visitId == this.visitId &&
          other.blockKey == this.blockKey &&
          other.position == this.position &&
          other.productId == this.productId &&
          other.externalCode == this.externalCode &&
          other.name == this.name &&
          other.attrs == this.attrs);
}

class VisitProductsCompanion extends UpdateCompanion<VisitProductRow> {
  final Value<String> visitId;
  final Value<String> blockKey;
  final Value<int> position;
  final Value<String> productId;
  final Value<String> externalCode;
  final Value<String> name;
  final Value<String> attrs;
  final Value<int> rowid;
  const VisitProductsCompanion({
    this.visitId = const Value.absent(),
    this.blockKey = const Value.absent(),
    this.position = const Value.absent(),
    this.productId = const Value.absent(),
    this.externalCode = const Value.absent(),
    this.name = const Value.absent(),
    this.attrs = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  VisitProductsCompanion.insert({
    required String visitId,
    required String blockKey,
    required int position,
    required String productId,
    required String externalCode,
    required String name,
    required String attrs,
    this.rowid = const Value.absent(),
  }) : visitId = Value(visitId),
       blockKey = Value(blockKey),
       position = Value(position),
       productId = Value(productId),
       externalCode = Value(externalCode),
       name = Value(name),
       attrs = Value(attrs);
  static Insertable<VisitProductRow> custom({
    Expression<String>? visitId,
    Expression<String>? blockKey,
    Expression<int>? position,
    Expression<String>? productId,
    Expression<String>? externalCode,
    Expression<String>? name,
    Expression<String>? attrs,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (visitId != null) 'visit_id': visitId,
      if (blockKey != null) 'block_key': blockKey,
      if (position != null) 'position': position,
      if (productId != null) 'product_id': productId,
      if (externalCode != null) 'external_code': externalCode,
      if (name != null) 'name': name,
      if (attrs != null) 'attrs': attrs,
      if (rowid != null) 'rowid': rowid,
    });
  }

  VisitProductsCompanion copyWith({
    Value<String>? visitId,
    Value<String>? blockKey,
    Value<int>? position,
    Value<String>? productId,
    Value<String>? externalCode,
    Value<String>? name,
    Value<String>? attrs,
    Value<int>? rowid,
  }) {
    return VisitProductsCompanion(
      visitId: visitId ?? this.visitId,
      blockKey: blockKey ?? this.blockKey,
      position: position ?? this.position,
      productId: productId ?? this.productId,
      externalCode: externalCode ?? this.externalCode,
      name: name ?? this.name,
      attrs: attrs ?? this.attrs,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (visitId.present) {
      map['visit_id'] = Variable<String>(visitId.value);
    }
    if (blockKey.present) {
      map['block_key'] = Variable<String>(blockKey.value);
    }
    if (position.present) {
      map['position'] = Variable<int>(position.value);
    }
    if (productId.present) {
      map['product_id'] = Variable<String>(productId.value);
    }
    if (externalCode.present) {
      map['external_code'] = Variable<String>(externalCode.value);
    }
    if (name.present) {
      map['name'] = Variable<String>(name.value);
    }
    if (attrs.present) {
      map['attrs'] = Variable<String>(attrs.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('VisitProductsCompanion(')
          ..write('visitId: $visitId, ')
          ..write('blockKey: $blockKey, ')
          ..write('position: $position, ')
          ..write('productId: $productId, ')
          ..write('externalCode: $externalCode, ')
          ..write('name: $name, ')
          ..write('attrs: $attrs, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $AnswersTable extends Answers with TableInfo<$AnswersTable, AnswerRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $AnswersTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<int> id = GeneratedColumn<int>(
    'id',
    aliasedName,
    false,
    hasAutoIncrement: true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultConstraints: GeneratedColumn.constraintIsAlways(
      'PRIMARY KEY AUTOINCREMENT',
    ),
  );
  static const VerificationMeta _visitIdMeta = const VerificationMeta(
    'visitId',
  );
  @override
  late final GeneratedColumn<String> visitId = GeneratedColumn<String>(
    'visit_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
    defaultConstraints: GeneratedColumn.constraintIsAlways(
      'REFERENCES visits (id) ON DELETE CASCADE',
    ),
  );
  static const VerificationMeta _questionKeyMeta = const VerificationMeta(
    'questionKey',
  );
  @override
  late final GeneratedColumn<String> questionKey = GeneratedColumn<String>(
    'question_key',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _productMeta = const VerificationMeta(
    'product',
  );
  @override
  late final GeneratedColumn<String> product = GeneratedColumn<String>(
    'product',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _valueMeta = const VerificationMeta('value');
  @override
  late final GeneratedColumn<String> value = GeneratedColumn<String>(
    'value',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    visitId,
    questionKey,
    product,
    value,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'answers';
  @override
  VerificationContext validateIntegrity(
    Insertable<AnswerRow> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    }
    if (data.containsKey('visit_id')) {
      context.handle(
        _visitIdMeta,
        visitId.isAcceptableOrUnknown(data['visit_id']!, _visitIdMeta),
      );
    } else if (isInserting) {
      context.missing(_visitIdMeta);
    }
    if (data.containsKey('question_key')) {
      context.handle(
        _questionKeyMeta,
        questionKey.isAcceptableOrUnknown(
          data['question_key']!,
          _questionKeyMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_questionKeyMeta);
    }
    if (data.containsKey('product')) {
      context.handle(
        _productMeta,
        product.isAcceptableOrUnknown(data['product']!, _productMeta),
      );
    }
    if (data.containsKey('value')) {
      context.handle(
        _valueMeta,
        value.isAcceptableOrUnknown(data['value']!, _valueMeta),
      );
    } else if (isInserting) {
      context.missing(_valueMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  AnswerRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return AnswerRow(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}id'],
      )!,
      visitId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}visit_id'],
      )!,
      questionKey: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}question_key'],
      )!,
      product: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}product'],
      ),
      value: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}value'],
      )!,
    );
  }

  @override
  $AnswersTable createAlias(String alias) {
    return $AnswersTable(attachedDatabase, alias);
  }
}

class AnswerRow extends DataClass implements Insertable<AnswerRow> {
  final int id;
  final String visitId;
  final String questionKey;

  /// SKU of a per-product answer; always null in slice 1.
  final String? product;
  final String value;
  const AnswerRow({
    required this.id,
    required this.visitId,
    required this.questionKey,
    this.product,
    required this.value,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<int>(id);
    map['visit_id'] = Variable<String>(visitId);
    map['question_key'] = Variable<String>(questionKey);
    if (!nullToAbsent || product != null) {
      map['product'] = Variable<String>(product);
    }
    map['value'] = Variable<String>(value);
    return map;
  }

  AnswersCompanion toCompanion(bool nullToAbsent) {
    return AnswersCompanion(
      id: Value(id),
      visitId: Value(visitId),
      questionKey: Value(questionKey),
      product: product == null && nullToAbsent
          ? const Value.absent()
          : Value(product),
      value: Value(value),
    );
  }

  factory AnswerRow.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return AnswerRow(
      id: serializer.fromJson<int>(json['id']),
      visitId: serializer.fromJson<String>(json['visitId']),
      questionKey: serializer.fromJson<String>(json['questionKey']),
      product: serializer.fromJson<String?>(json['product']),
      value: serializer.fromJson<String>(json['value']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<int>(id),
      'visitId': serializer.toJson<String>(visitId),
      'questionKey': serializer.toJson<String>(questionKey),
      'product': serializer.toJson<String?>(product),
      'value': serializer.toJson<String>(value),
    };
  }

  AnswerRow copyWith({
    int? id,
    String? visitId,
    String? questionKey,
    Value<String?> product = const Value.absent(),
    String? value,
  }) => AnswerRow(
    id: id ?? this.id,
    visitId: visitId ?? this.visitId,
    questionKey: questionKey ?? this.questionKey,
    product: product.present ? product.value : this.product,
    value: value ?? this.value,
  );
  AnswerRow copyWithCompanion(AnswersCompanion data) {
    return AnswerRow(
      id: data.id.present ? data.id.value : this.id,
      visitId: data.visitId.present ? data.visitId.value : this.visitId,
      questionKey: data.questionKey.present
          ? data.questionKey.value
          : this.questionKey,
      product: data.product.present ? data.product.value : this.product,
      value: data.value.present ? data.value.value : this.value,
    );
  }

  @override
  String toString() {
    return (StringBuffer('AnswerRow(')
          ..write('id: $id, ')
          ..write('visitId: $visitId, ')
          ..write('questionKey: $questionKey, ')
          ..write('product: $product, ')
          ..write('value: $value')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(id, visitId, questionKey, product, value);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is AnswerRow &&
          other.id == this.id &&
          other.visitId == this.visitId &&
          other.questionKey == this.questionKey &&
          other.product == this.product &&
          other.value == this.value);
}

class AnswersCompanion extends UpdateCompanion<AnswerRow> {
  final Value<int> id;
  final Value<String> visitId;
  final Value<String> questionKey;
  final Value<String?> product;
  final Value<String> value;
  const AnswersCompanion({
    this.id = const Value.absent(),
    this.visitId = const Value.absent(),
    this.questionKey = const Value.absent(),
    this.product = const Value.absent(),
    this.value = const Value.absent(),
  });
  AnswersCompanion.insert({
    this.id = const Value.absent(),
    required String visitId,
    required String questionKey,
    this.product = const Value.absent(),
    required String value,
  }) : visitId = Value(visitId),
       questionKey = Value(questionKey),
       value = Value(value);
  static Insertable<AnswerRow> custom({
    Expression<int>? id,
    Expression<String>? visitId,
    Expression<String>? questionKey,
    Expression<String>? product,
    Expression<String>? value,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (visitId != null) 'visit_id': visitId,
      if (questionKey != null) 'question_key': questionKey,
      if (product != null) 'product': product,
      if (value != null) 'value': value,
    });
  }

  AnswersCompanion copyWith({
    Value<int>? id,
    Value<String>? visitId,
    Value<String>? questionKey,
    Value<String?>? product,
    Value<String>? value,
  }) {
    return AnswersCompanion(
      id: id ?? this.id,
      visitId: visitId ?? this.visitId,
      questionKey: questionKey ?? this.questionKey,
      product: product ?? this.product,
      value: value ?? this.value,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<int>(id.value);
    }
    if (visitId.present) {
      map['visit_id'] = Variable<String>(visitId.value);
    }
    if (questionKey.present) {
      map['question_key'] = Variable<String>(questionKey.value);
    }
    if (product.present) {
      map['product'] = Variable<String>(product.value);
    }
    if (value.present) {
      map['value'] = Variable<String>(value.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('AnswersCompanion(')
          ..write('id: $id, ')
          ..write('visitId: $visitId, ')
          ..write('questionKey: $questionKey, ')
          ..write('product: $product, ')
          ..write('value: $value')
          ..write(')'))
        .toString();
  }
}

class $TaskResultsTable extends TaskResults
    with TableInfo<$TaskResultsTable, TaskResultRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $TaskResultsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _visitIdMeta = const VerificationMeta(
    'visitId',
  );
  @override
  late final GeneratedColumn<String> visitId = GeneratedColumn<String>(
    'visit_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
    defaultConstraints: GeneratedColumn.constraintIsAlways(
      'REFERENCES visits (id) ON DELETE CASCADE',
    ),
  );
  static const VerificationMeta _taskIdMeta = const VerificationMeta('taskId');
  @override
  late final GeneratedColumn<String> taskId = GeneratedColumn<String>(
    'task_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _doneMeta = const VerificationMeta('done');
  @override
  late final GeneratedColumn<bool> done = GeneratedColumn<bool>(
    'done',
    aliasedName,
    false,
    type: DriftSqlType.bool,
    requiredDuringInsert: true,
    defaultConstraints: GeneratedColumn.constraintIsAlways(
      'CHECK ("done" IN (0, 1))',
    ),
  );
  static const VerificationMeta _commentMeta = const VerificationMeta(
    'comment',
  );
  @override
  late final GeneratedColumn<String> comment = GeneratedColumn<String>(
    'comment',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  @override
  List<GeneratedColumn> get $columns => [visitId, taskId, done, comment];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'task_results';
  @override
  VerificationContext validateIntegrity(
    Insertable<TaskResultRow> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('visit_id')) {
      context.handle(
        _visitIdMeta,
        visitId.isAcceptableOrUnknown(data['visit_id']!, _visitIdMeta),
      );
    } else if (isInserting) {
      context.missing(_visitIdMeta);
    }
    if (data.containsKey('task_id')) {
      context.handle(
        _taskIdMeta,
        taskId.isAcceptableOrUnknown(data['task_id']!, _taskIdMeta),
      );
    } else if (isInserting) {
      context.missing(_taskIdMeta);
    }
    if (data.containsKey('done')) {
      context.handle(
        _doneMeta,
        done.isAcceptableOrUnknown(data['done']!, _doneMeta),
      );
    } else if (isInserting) {
      context.missing(_doneMeta);
    }
    if (data.containsKey('comment')) {
      context.handle(
        _commentMeta,
        comment.isAcceptableOrUnknown(data['comment']!, _commentMeta),
      );
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {visitId, taskId};
  @override
  TaskResultRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return TaskResultRow(
      visitId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}visit_id'],
      )!,
      taskId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}task_id'],
      )!,
      done: attachedDatabase.typeMapping.read(
        DriftSqlType.bool,
        data['${effectivePrefix}done'],
      )!,
      comment: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}comment'],
      ),
    );
  }

  @override
  $TaskResultsTable createAlias(String alias) {
    return $TaskResultsTable(attachedDatabase, alias);
  }
}

class TaskResultRow extends DataClass implements Insertable<TaskResultRow> {
  final String visitId;
  final String taskId;
  final bool done;
  final String? comment;
  const TaskResultRow({
    required this.visitId,
    required this.taskId,
    required this.done,
    this.comment,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['visit_id'] = Variable<String>(visitId);
    map['task_id'] = Variable<String>(taskId);
    map['done'] = Variable<bool>(done);
    if (!nullToAbsent || comment != null) {
      map['comment'] = Variable<String>(comment);
    }
    return map;
  }

  TaskResultsCompanion toCompanion(bool nullToAbsent) {
    return TaskResultsCompanion(
      visitId: Value(visitId),
      taskId: Value(taskId),
      done: Value(done),
      comment: comment == null && nullToAbsent
          ? const Value.absent()
          : Value(comment),
    );
  }

  factory TaskResultRow.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return TaskResultRow(
      visitId: serializer.fromJson<String>(json['visitId']),
      taskId: serializer.fromJson<String>(json['taskId']),
      done: serializer.fromJson<bool>(json['done']),
      comment: serializer.fromJson<String?>(json['comment']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'visitId': serializer.toJson<String>(visitId),
      'taskId': serializer.toJson<String>(taskId),
      'done': serializer.toJson<bool>(done),
      'comment': serializer.toJson<String?>(comment),
    };
  }

  TaskResultRow copyWith({
    String? visitId,
    String? taskId,
    bool? done,
    Value<String?> comment = const Value.absent(),
  }) => TaskResultRow(
    visitId: visitId ?? this.visitId,
    taskId: taskId ?? this.taskId,
    done: done ?? this.done,
    comment: comment.present ? comment.value : this.comment,
  );
  TaskResultRow copyWithCompanion(TaskResultsCompanion data) {
    return TaskResultRow(
      visitId: data.visitId.present ? data.visitId.value : this.visitId,
      taskId: data.taskId.present ? data.taskId.value : this.taskId,
      done: data.done.present ? data.done.value : this.done,
      comment: data.comment.present ? data.comment.value : this.comment,
    );
  }

  @override
  String toString() {
    return (StringBuffer('TaskResultRow(')
          ..write('visitId: $visitId, ')
          ..write('taskId: $taskId, ')
          ..write('done: $done, ')
          ..write('comment: $comment')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(visitId, taskId, done, comment);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is TaskResultRow &&
          other.visitId == this.visitId &&
          other.taskId == this.taskId &&
          other.done == this.done &&
          other.comment == this.comment);
}

class TaskResultsCompanion extends UpdateCompanion<TaskResultRow> {
  final Value<String> visitId;
  final Value<String> taskId;
  final Value<bool> done;
  final Value<String?> comment;
  final Value<int> rowid;
  const TaskResultsCompanion({
    this.visitId = const Value.absent(),
    this.taskId = const Value.absent(),
    this.done = const Value.absent(),
    this.comment = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  TaskResultsCompanion.insert({
    required String visitId,
    required String taskId,
    required bool done,
    this.comment = const Value.absent(),
    this.rowid = const Value.absent(),
  }) : visitId = Value(visitId),
       taskId = Value(taskId),
       done = Value(done);
  static Insertable<TaskResultRow> custom({
    Expression<String>? visitId,
    Expression<String>? taskId,
    Expression<bool>? done,
    Expression<String>? comment,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (visitId != null) 'visit_id': visitId,
      if (taskId != null) 'task_id': taskId,
      if (done != null) 'done': done,
      if (comment != null) 'comment': comment,
      if (rowid != null) 'rowid': rowid,
    });
  }

  TaskResultsCompanion copyWith({
    Value<String>? visitId,
    Value<String>? taskId,
    Value<bool>? done,
    Value<String?>? comment,
    Value<int>? rowid,
  }) {
    return TaskResultsCompanion(
      visitId: visitId ?? this.visitId,
      taskId: taskId ?? this.taskId,
      done: done ?? this.done,
      comment: comment ?? this.comment,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (visitId.present) {
      map['visit_id'] = Variable<String>(visitId.value);
    }
    if (taskId.present) {
      map['task_id'] = Variable<String>(taskId.value);
    }
    if (done.present) {
      map['done'] = Variable<bool>(done.value);
    }
    if (comment.present) {
      map['comment'] = Variable<String>(comment.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('TaskResultsCompanion(')
          ..write('visitId: $visitId, ')
          ..write('taskId: $taskId, ')
          ..write('done: $done, ')
          ..write('comment: $comment, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $PhotosTable extends Photos with TableInfo<$PhotosTable, PhotoRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $PhotosTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _visitIdMeta = const VerificationMeta(
    'visitId',
  );
  @override
  late final GeneratedColumn<String> visitId = GeneratedColumn<String>(
    'visit_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
    defaultConstraints: GeneratedColumn.constraintIsAlways(
      'REFERENCES visits (id) ON DELETE CASCADE',
    ),
  );
  static const VerificationMeta _questionKeyMeta = const VerificationMeta(
    'questionKey',
  );
  @override
  late final GeneratedColumn<String> questionKey = GeneratedColumn<String>(
    'question_key',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _taskIdMeta = const VerificationMeta('taskId');
  @override
  late final GeneratedColumn<String> taskId = GeneratedColumn<String>(
    'task_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _filePathMeta = const VerificationMeta(
    'filePath',
  );
  @override
  late final GeneratedColumn<String> filePath = GeneratedColumn<String>(
    'file_path',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _takenAtMeta = const VerificationMeta(
    'takenAt',
  );
  @override
  late final GeneratedColumn<DateTime> takenAt = GeneratedColumn<DateTime>(
    'taken_at',
    aliasedName,
    false,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _sourceMeta = const VerificationMeta('source');
  @override
  late final GeneratedColumn<String> source = GeneratedColumn<String>(
    'source',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _latitudeMeta = const VerificationMeta(
    'latitude',
  );
  @override
  late final GeneratedColumn<double> latitude = GeneratedColumn<double>(
    'latitude',
    aliasedName,
    true,
    type: DriftSqlType.double,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _longitudeMeta = const VerificationMeta(
    'longitude',
  );
  @override
  late final GeneratedColumn<double> longitude = GeneratedColumn<double>(
    'longitude',
    aliasedName,
    true,
    type: DriftSqlType.double,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _accuracyMMeta = const VerificationMeta(
    'accuracyM',
  );
  @override
  late final GeneratedColumn<double> accuracyM = GeneratedColumn<double>(
    'accuracy_m',
    aliasedName,
    true,
    type: DriftSqlType.double,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _sizeBytesMeta = const VerificationMeta(
    'sizeBytes',
  );
  @override
  late final GeneratedColumn<int> sizeBytes = GeneratedColumn<int>(
    'size_bytes',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _sha256Meta = const VerificationMeta('sha256');
  @override
  late final GeneratedColumn<String> sha256 = GeneratedColumn<String>(
    'sha256',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  @override
  late final GeneratedColumnWithTypeConverter<PhotoStatus, String> status =
      GeneratedColumn<String>(
        'status',
        aliasedName,
        false,
        type: DriftSqlType.string,
        requiredDuringInsert: true,
      ).withConverter<PhotoStatus>($PhotosTable.$converterstatus);
  static const VerificationMeta _reuploadsMeta = const VerificationMeta(
    'reuploads',
  );
  @override
  late final GeneratedColumn<int> reuploads = GeneratedColumn<int>(
    'reuploads',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultValue: const Constant(0),
  );
  static const VerificationMeta _rejectionMeta = const VerificationMeta(
    'rejection',
  );
  @override
  late final GeneratedColumn<String> rejection = GeneratedColumn<String>(
    'rejection',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _rejectedAtMeta = const VerificationMeta(
    'rejectedAt',
  );
  @override
  late final GeneratedColumn<DateTime> rejectedAt = GeneratedColumn<DateTime>(
    'rejected_at',
    aliasedName,
    true,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _awaitedMeta = const VerificationMeta(
    'awaited',
  );
  @override
  late final GeneratedColumn<bool> awaited = GeneratedColumn<bool>(
    'awaited',
    aliasedName,
    false,
    type: DriftSqlType.bool,
    requiredDuringInsert: false,
    defaultConstraints: GeneratedColumn.constraintIsAlways(
      'CHECK ("awaited" IN (0, 1))',
    ),
    defaultValue: const Constant(false),
  );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    visitId,
    questionKey,
    taskId,
    filePath,
    takenAt,
    source,
    latitude,
    longitude,
    accuracyM,
    sizeBytes,
    sha256,
    status,
    reuploads,
    rejection,
    rejectedAt,
    awaited,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'photos';
  @override
  VerificationContext validateIntegrity(
    Insertable<PhotoRow> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('visit_id')) {
      context.handle(
        _visitIdMeta,
        visitId.isAcceptableOrUnknown(data['visit_id']!, _visitIdMeta),
      );
    } else if (isInserting) {
      context.missing(_visitIdMeta);
    }
    if (data.containsKey('question_key')) {
      context.handle(
        _questionKeyMeta,
        questionKey.isAcceptableOrUnknown(
          data['question_key']!,
          _questionKeyMeta,
        ),
      );
    }
    if (data.containsKey('task_id')) {
      context.handle(
        _taskIdMeta,
        taskId.isAcceptableOrUnknown(data['task_id']!, _taskIdMeta),
      );
    }
    if (data.containsKey('file_path')) {
      context.handle(
        _filePathMeta,
        filePath.isAcceptableOrUnknown(data['file_path']!, _filePathMeta),
      );
    } else if (isInserting) {
      context.missing(_filePathMeta);
    }
    if (data.containsKey('taken_at')) {
      context.handle(
        _takenAtMeta,
        takenAt.isAcceptableOrUnknown(data['taken_at']!, _takenAtMeta),
      );
    } else if (isInserting) {
      context.missing(_takenAtMeta);
    }
    if (data.containsKey('source')) {
      context.handle(
        _sourceMeta,
        source.isAcceptableOrUnknown(data['source']!, _sourceMeta),
      );
    } else if (isInserting) {
      context.missing(_sourceMeta);
    }
    if (data.containsKey('latitude')) {
      context.handle(
        _latitudeMeta,
        latitude.isAcceptableOrUnknown(data['latitude']!, _latitudeMeta),
      );
    }
    if (data.containsKey('longitude')) {
      context.handle(
        _longitudeMeta,
        longitude.isAcceptableOrUnknown(data['longitude']!, _longitudeMeta),
      );
    }
    if (data.containsKey('accuracy_m')) {
      context.handle(
        _accuracyMMeta,
        accuracyM.isAcceptableOrUnknown(data['accuracy_m']!, _accuracyMMeta),
      );
    }
    if (data.containsKey('size_bytes')) {
      context.handle(
        _sizeBytesMeta,
        sizeBytes.isAcceptableOrUnknown(data['size_bytes']!, _sizeBytesMeta),
      );
    }
    if (data.containsKey('sha256')) {
      context.handle(
        _sha256Meta,
        sha256.isAcceptableOrUnknown(data['sha256']!, _sha256Meta),
      );
    }
    if (data.containsKey('reuploads')) {
      context.handle(
        _reuploadsMeta,
        reuploads.isAcceptableOrUnknown(data['reuploads']!, _reuploadsMeta),
      );
    }
    if (data.containsKey('rejection')) {
      context.handle(
        _rejectionMeta,
        rejection.isAcceptableOrUnknown(data['rejection']!, _rejectionMeta),
      );
    }
    if (data.containsKey('rejected_at')) {
      context.handle(
        _rejectedAtMeta,
        rejectedAt.isAcceptableOrUnknown(data['rejected_at']!, _rejectedAtMeta),
      );
    }
    if (data.containsKey('awaited')) {
      context.handle(
        _awaitedMeta,
        awaited.isAcceptableOrUnknown(data['awaited']!, _awaitedMeta),
      );
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  PhotoRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return PhotoRow(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      visitId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}visit_id'],
      )!,
      questionKey: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}question_key'],
      ),
      taskId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}task_id'],
      ),
      filePath: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}file_path'],
      )!,
      takenAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}taken_at'],
      )!,
      source: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}source'],
      )!,
      latitude: attachedDatabase.typeMapping.read(
        DriftSqlType.double,
        data['${effectivePrefix}latitude'],
      ),
      longitude: attachedDatabase.typeMapping.read(
        DriftSqlType.double,
        data['${effectivePrefix}longitude'],
      ),
      accuracyM: attachedDatabase.typeMapping.read(
        DriftSqlType.double,
        data['${effectivePrefix}accuracy_m'],
      ),
      sizeBytes: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}size_bytes'],
      ),
      sha256: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}sha256'],
      ),
      status: $PhotosTable.$converterstatus.fromSql(
        attachedDatabase.typeMapping.read(
          DriftSqlType.string,
          data['${effectivePrefix}status'],
        )!,
      ),
      reuploads: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}reuploads'],
      )!,
      rejection: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}rejection'],
      ),
      rejectedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}rejected_at'],
      ),
      awaited: attachedDatabase.typeMapping.read(
        DriftSqlType.bool,
        data['${effectivePrefix}awaited'],
      )!,
    );
  }

  @override
  $PhotosTable createAlias(String alias) {
    return $PhotosTable(attachedDatabase, alias);
  }

  static JsonTypeConverter2<PhotoStatus, String, String> $converterstatus =
      const EnumNameConverter<PhotoStatus>(PhotoStatus.values);
}

class PhotoRow extends DataClass implements Insertable<PhotoRow> {
  final String id;
  final String visitId;
  final String? questionKey;

  /// The task of a task photo (schema 7).
  final String? taskId;

  /// Absolute path of the JPEG; the file is deleted once the upload is confirmed.
  final String filePath;
  final DateTime takenAt;

  /// `camera` or `gallery` (`PhotoMetadataInput.source`).
  final String source;
  final double? latitude;
  final double? longitude;
  final double? accuracyM;

  /// Size and SHA-256 (hex) of the file, computed before the first `upload-url` (ADR-0020).
  final int? sizeBytes;
  final String? sha256;
  final PhotoStatus status;

  /// Uploads repeated after `409 not_uploaded` / `size_mismatch` in a row (ADR-0018 p. 2).
  final int reuploads;
  final String? rejection;

  /// When the photo was rejected: its file stays [rejectedRetention] from then (ADR-0046).
  final DateTime? rejectedAt;

  /// The server awaits the file: the photo was in `missing_photo_ids` of an accepted revision. It
  /// uploads while a correction of the visit is open or rejected (ADR-0047 p. 4).
  final bool awaited;
  const PhotoRow({
    required this.id,
    required this.visitId,
    this.questionKey,
    this.taskId,
    required this.filePath,
    required this.takenAt,
    required this.source,
    this.latitude,
    this.longitude,
    this.accuracyM,
    this.sizeBytes,
    this.sha256,
    required this.status,
    required this.reuploads,
    this.rejection,
    this.rejectedAt,
    required this.awaited,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['visit_id'] = Variable<String>(visitId);
    if (!nullToAbsent || questionKey != null) {
      map['question_key'] = Variable<String>(questionKey);
    }
    if (!nullToAbsent || taskId != null) {
      map['task_id'] = Variable<String>(taskId);
    }
    map['file_path'] = Variable<String>(filePath);
    map['taken_at'] = Variable<DateTime>(takenAt);
    map['source'] = Variable<String>(source);
    if (!nullToAbsent || latitude != null) {
      map['latitude'] = Variable<double>(latitude);
    }
    if (!nullToAbsent || longitude != null) {
      map['longitude'] = Variable<double>(longitude);
    }
    if (!nullToAbsent || accuracyM != null) {
      map['accuracy_m'] = Variable<double>(accuracyM);
    }
    if (!nullToAbsent || sizeBytes != null) {
      map['size_bytes'] = Variable<int>(sizeBytes);
    }
    if (!nullToAbsent || sha256 != null) {
      map['sha256'] = Variable<String>(sha256);
    }
    {
      map['status'] = Variable<String>(
        $PhotosTable.$converterstatus.toSql(status),
      );
    }
    map['reuploads'] = Variable<int>(reuploads);
    if (!nullToAbsent || rejection != null) {
      map['rejection'] = Variable<String>(rejection);
    }
    if (!nullToAbsent || rejectedAt != null) {
      map['rejected_at'] = Variable<DateTime>(rejectedAt);
    }
    map['awaited'] = Variable<bool>(awaited);
    return map;
  }

  PhotosCompanion toCompanion(bool nullToAbsent) {
    return PhotosCompanion(
      id: Value(id),
      visitId: Value(visitId),
      questionKey: questionKey == null && nullToAbsent
          ? const Value.absent()
          : Value(questionKey),
      taskId: taskId == null && nullToAbsent
          ? const Value.absent()
          : Value(taskId),
      filePath: Value(filePath),
      takenAt: Value(takenAt),
      source: Value(source),
      latitude: latitude == null && nullToAbsent
          ? const Value.absent()
          : Value(latitude),
      longitude: longitude == null && nullToAbsent
          ? const Value.absent()
          : Value(longitude),
      accuracyM: accuracyM == null && nullToAbsent
          ? const Value.absent()
          : Value(accuracyM),
      sizeBytes: sizeBytes == null && nullToAbsent
          ? const Value.absent()
          : Value(sizeBytes),
      sha256: sha256 == null && nullToAbsent
          ? const Value.absent()
          : Value(sha256),
      status: Value(status),
      reuploads: Value(reuploads),
      rejection: rejection == null && nullToAbsent
          ? const Value.absent()
          : Value(rejection),
      rejectedAt: rejectedAt == null && nullToAbsent
          ? const Value.absent()
          : Value(rejectedAt),
      awaited: Value(awaited),
    );
  }

  factory PhotoRow.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return PhotoRow(
      id: serializer.fromJson<String>(json['id']),
      visitId: serializer.fromJson<String>(json['visitId']),
      questionKey: serializer.fromJson<String?>(json['questionKey']),
      taskId: serializer.fromJson<String?>(json['taskId']),
      filePath: serializer.fromJson<String>(json['filePath']),
      takenAt: serializer.fromJson<DateTime>(json['takenAt']),
      source: serializer.fromJson<String>(json['source']),
      latitude: serializer.fromJson<double?>(json['latitude']),
      longitude: serializer.fromJson<double?>(json['longitude']),
      accuracyM: serializer.fromJson<double?>(json['accuracyM']),
      sizeBytes: serializer.fromJson<int?>(json['sizeBytes']),
      sha256: serializer.fromJson<String?>(json['sha256']),
      status: $PhotosTable.$converterstatus.fromJson(
        serializer.fromJson<String>(json['status']),
      ),
      reuploads: serializer.fromJson<int>(json['reuploads']),
      rejection: serializer.fromJson<String?>(json['rejection']),
      rejectedAt: serializer.fromJson<DateTime?>(json['rejectedAt']),
      awaited: serializer.fromJson<bool>(json['awaited']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'visitId': serializer.toJson<String>(visitId),
      'questionKey': serializer.toJson<String?>(questionKey),
      'taskId': serializer.toJson<String?>(taskId),
      'filePath': serializer.toJson<String>(filePath),
      'takenAt': serializer.toJson<DateTime>(takenAt),
      'source': serializer.toJson<String>(source),
      'latitude': serializer.toJson<double?>(latitude),
      'longitude': serializer.toJson<double?>(longitude),
      'accuracyM': serializer.toJson<double?>(accuracyM),
      'sizeBytes': serializer.toJson<int?>(sizeBytes),
      'sha256': serializer.toJson<String?>(sha256),
      'status': serializer.toJson<String>(
        $PhotosTable.$converterstatus.toJson(status),
      ),
      'reuploads': serializer.toJson<int>(reuploads),
      'rejection': serializer.toJson<String?>(rejection),
      'rejectedAt': serializer.toJson<DateTime?>(rejectedAt),
      'awaited': serializer.toJson<bool>(awaited),
    };
  }

  PhotoRow copyWith({
    String? id,
    String? visitId,
    Value<String?> questionKey = const Value.absent(),
    Value<String?> taskId = const Value.absent(),
    String? filePath,
    DateTime? takenAt,
    String? source,
    Value<double?> latitude = const Value.absent(),
    Value<double?> longitude = const Value.absent(),
    Value<double?> accuracyM = const Value.absent(),
    Value<int?> sizeBytes = const Value.absent(),
    Value<String?> sha256 = const Value.absent(),
    PhotoStatus? status,
    int? reuploads,
    Value<String?> rejection = const Value.absent(),
    Value<DateTime?> rejectedAt = const Value.absent(),
    bool? awaited,
  }) => PhotoRow(
    id: id ?? this.id,
    visitId: visitId ?? this.visitId,
    questionKey: questionKey.present ? questionKey.value : this.questionKey,
    taskId: taskId.present ? taskId.value : this.taskId,
    filePath: filePath ?? this.filePath,
    takenAt: takenAt ?? this.takenAt,
    source: source ?? this.source,
    latitude: latitude.present ? latitude.value : this.latitude,
    longitude: longitude.present ? longitude.value : this.longitude,
    accuracyM: accuracyM.present ? accuracyM.value : this.accuracyM,
    sizeBytes: sizeBytes.present ? sizeBytes.value : this.sizeBytes,
    sha256: sha256.present ? sha256.value : this.sha256,
    status: status ?? this.status,
    reuploads: reuploads ?? this.reuploads,
    rejection: rejection.present ? rejection.value : this.rejection,
    rejectedAt: rejectedAt.present ? rejectedAt.value : this.rejectedAt,
    awaited: awaited ?? this.awaited,
  );
  PhotoRow copyWithCompanion(PhotosCompanion data) {
    return PhotoRow(
      id: data.id.present ? data.id.value : this.id,
      visitId: data.visitId.present ? data.visitId.value : this.visitId,
      questionKey: data.questionKey.present
          ? data.questionKey.value
          : this.questionKey,
      taskId: data.taskId.present ? data.taskId.value : this.taskId,
      filePath: data.filePath.present ? data.filePath.value : this.filePath,
      takenAt: data.takenAt.present ? data.takenAt.value : this.takenAt,
      source: data.source.present ? data.source.value : this.source,
      latitude: data.latitude.present ? data.latitude.value : this.latitude,
      longitude: data.longitude.present ? data.longitude.value : this.longitude,
      accuracyM: data.accuracyM.present ? data.accuracyM.value : this.accuracyM,
      sizeBytes: data.sizeBytes.present ? data.sizeBytes.value : this.sizeBytes,
      sha256: data.sha256.present ? data.sha256.value : this.sha256,
      status: data.status.present ? data.status.value : this.status,
      reuploads: data.reuploads.present ? data.reuploads.value : this.reuploads,
      rejection: data.rejection.present ? data.rejection.value : this.rejection,
      rejectedAt: data.rejectedAt.present
          ? data.rejectedAt.value
          : this.rejectedAt,
      awaited: data.awaited.present ? data.awaited.value : this.awaited,
    );
  }

  @override
  String toString() {
    return (StringBuffer('PhotoRow(')
          ..write('id: $id, ')
          ..write('visitId: $visitId, ')
          ..write('questionKey: $questionKey, ')
          ..write('taskId: $taskId, ')
          ..write('filePath: $filePath, ')
          ..write('takenAt: $takenAt, ')
          ..write('source: $source, ')
          ..write('latitude: $latitude, ')
          ..write('longitude: $longitude, ')
          ..write('accuracyM: $accuracyM, ')
          ..write('sizeBytes: $sizeBytes, ')
          ..write('sha256: $sha256, ')
          ..write('status: $status, ')
          ..write('reuploads: $reuploads, ')
          ..write('rejection: $rejection, ')
          ..write('rejectedAt: $rejectedAt, ')
          ..write('awaited: $awaited')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    id,
    visitId,
    questionKey,
    taskId,
    filePath,
    takenAt,
    source,
    latitude,
    longitude,
    accuracyM,
    sizeBytes,
    sha256,
    status,
    reuploads,
    rejection,
    rejectedAt,
    awaited,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is PhotoRow &&
          other.id == this.id &&
          other.visitId == this.visitId &&
          other.questionKey == this.questionKey &&
          other.taskId == this.taskId &&
          other.filePath == this.filePath &&
          other.takenAt == this.takenAt &&
          other.source == this.source &&
          other.latitude == this.latitude &&
          other.longitude == this.longitude &&
          other.accuracyM == this.accuracyM &&
          other.sizeBytes == this.sizeBytes &&
          other.sha256 == this.sha256 &&
          other.status == this.status &&
          other.reuploads == this.reuploads &&
          other.rejection == this.rejection &&
          other.rejectedAt == this.rejectedAt &&
          other.awaited == this.awaited);
}

class PhotosCompanion extends UpdateCompanion<PhotoRow> {
  final Value<String> id;
  final Value<String> visitId;
  final Value<String?> questionKey;
  final Value<String?> taskId;
  final Value<String> filePath;
  final Value<DateTime> takenAt;
  final Value<String> source;
  final Value<double?> latitude;
  final Value<double?> longitude;
  final Value<double?> accuracyM;
  final Value<int?> sizeBytes;
  final Value<String?> sha256;
  final Value<PhotoStatus> status;
  final Value<int> reuploads;
  final Value<String?> rejection;
  final Value<DateTime?> rejectedAt;
  final Value<bool> awaited;
  final Value<int> rowid;
  const PhotosCompanion({
    this.id = const Value.absent(),
    this.visitId = const Value.absent(),
    this.questionKey = const Value.absent(),
    this.taskId = const Value.absent(),
    this.filePath = const Value.absent(),
    this.takenAt = const Value.absent(),
    this.source = const Value.absent(),
    this.latitude = const Value.absent(),
    this.longitude = const Value.absent(),
    this.accuracyM = const Value.absent(),
    this.sizeBytes = const Value.absent(),
    this.sha256 = const Value.absent(),
    this.status = const Value.absent(),
    this.reuploads = const Value.absent(),
    this.rejection = const Value.absent(),
    this.rejectedAt = const Value.absent(),
    this.awaited = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  PhotosCompanion.insert({
    required String id,
    required String visitId,
    this.questionKey = const Value.absent(),
    this.taskId = const Value.absent(),
    required String filePath,
    required DateTime takenAt,
    required String source,
    this.latitude = const Value.absent(),
    this.longitude = const Value.absent(),
    this.accuracyM = const Value.absent(),
    this.sizeBytes = const Value.absent(),
    this.sha256 = const Value.absent(),
    required PhotoStatus status,
    this.reuploads = const Value.absent(),
    this.rejection = const Value.absent(),
    this.rejectedAt = const Value.absent(),
    this.awaited = const Value.absent(),
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       visitId = Value(visitId),
       filePath = Value(filePath),
       takenAt = Value(takenAt),
       source = Value(source),
       status = Value(status);
  static Insertable<PhotoRow> custom({
    Expression<String>? id,
    Expression<String>? visitId,
    Expression<String>? questionKey,
    Expression<String>? taskId,
    Expression<String>? filePath,
    Expression<DateTime>? takenAt,
    Expression<String>? source,
    Expression<double>? latitude,
    Expression<double>? longitude,
    Expression<double>? accuracyM,
    Expression<int>? sizeBytes,
    Expression<String>? sha256,
    Expression<String>? status,
    Expression<int>? reuploads,
    Expression<String>? rejection,
    Expression<DateTime>? rejectedAt,
    Expression<bool>? awaited,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (visitId != null) 'visit_id': visitId,
      if (questionKey != null) 'question_key': questionKey,
      if (taskId != null) 'task_id': taskId,
      if (filePath != null) 'file_path': filePath,
      if (takenAt != null) 'taken_at': takenAt,
      if (source != null) 'source': source,
      if (latitude != null) 'latitude': latitude,
      if (longitude != null) 'longitude': longitude,
      if (accuracyM != null) 'accuracy_m': accuracyM,
      if (sizeBytes != null) 'size_bytes': sizeBytes,
      if (sha256 != null) 'sha256': sha256,
      if (status != null) 'status': status,
      if (reuploads != null) 'reuploads': reuploads,
      if (rejection != null) 'rejection': rejection,
      if (rejectedAt != null) 'rejected_at': rejectedAt,
      if (awaited != null) 'awaited': awaited,
      if (rowid != null) 'rowid': rowid,
    });
  }

  PhotosCompanion copyWith({
    Value<String>? id,
    Value<String>? visitId,
    Value<String?>? questionKey,
    Value<String?>? taskId,
    Value<String>? filePath,
    Value<DateTime>? takenAt,
    Value<String>? source,
    Value<double?>? latitude,
    Value<double?>? longitude,
    Value<double?>? accuracyM,
    Value<int?>? sizeBytes,
    Value<String?>? sha256,
    Value<PhotoStatus>? status,
    Value<int>? reuploads,
    Value<String?>? rejection,
    Value<DateTime?>? rejectedAt,
    Value<bool>? awaited,
    Value<int>? rowid,
  }) {
    return PhotosCompanion(
      id: id ?? this.id,
      visitId: visitId ?? this.visitId,
      questionKey: questionKey ?? this.questionKey,
      taskId: taskId ?? this.taskId,
      filePath: filePath ?? this.filePath,
      takenAt: takenAt ?? this.takenAt,
      source: source ?? this.source,
      latitude: latitude ?? this.latitude,
      longitude: longitude ?? this.longitude,
      accuracyM: accuracyM ?? this.accuracyM,
      sizeBytes: sizeBytes ?? this.sizeBytes,
      sha256: sha256 ?? this.sha256,
      status: status ?? this.status,
      reuploads: reuploads ?? this.reuploads,
      rejection: rejection ?? this.rejection,
      rejectedAt: rejectedAt ?? this.rejectedAt,
      awaited: awaited ?? this.awaited,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (visitId.present) {
      map['visit_id'] = Variable<String>(visitId.value);
    }
    if (questionKey.present) {
      map['question_key'] = Variable<String>(questionKey.value);
    }
    if (taskId.present) {
      map['task_id'] = Variable<String>(taskId.value);
    }
    if (filePath.present) {
      map['file_path'] = Variable<String>(filePath.value);
    }
    if (takenAt.present) {
      map['taken_at'] = Variable<DateTime>(takenAt.value);
    }
    if (source.present) {
      map['source'] = Variable<String>(source.value);
    }
    if (latitude.present) {
      map['latitude'] = Variable<double>(latitude.value);
    }
    if (longitude.present) {
      map['longitude'] = Variable<double>(longitude.value);
    }
    if (accuracyM.present) {
      map['accuracy_m'] = Variable<double>(accuracyM.value);
    }
    if (sizeBytes.present) {
      map['size_bytes'] = Variable<int>(sizeBytes.value);
    }
    if (sha256.present) {
      map['sha256'] = Variable<String>(sha256.value);
    }
    if (status.present) {
      map['status'] = Variable<String>(
        $PhotosTable.$converterstatus.toSql(status.value),
      );
    }
    if (reuploads.present) {
      map['reuploads'] = Variable<int>(reuploads.value);
    }
    if (rejection.present) {
      map['rejection'] = Variable<String>(rejection.value);
    }
    if (rejectedAt.present) {
      map['rejected_at'] = Variable<DateTime>(rejectedAt.value);
    }
    if (awaited.present) {
      map['awaited'] = Variable<bool>(awaited.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('PhotosCompanion(')
          ..write('id: $id, ')
          ..write('visitId: $visitId, ')
          ..write('questionKey: $questionKey, ')
          ..write('taskId: $taskId, ')
          ..write('filePath: $filePath, ')
          ..write('takenAt: $takenAt, ')
          ..write('source: $source, ')
          ..write('latitude: $latitude, ')
          ..write('longitude: $longitude, ')
          ..write('accuracyM: $accuracyM, ')
          ..write('sizeBytes: $sizeBytes, ')
          ..write('sha256: $sha256, ')
          ..write('status: $status, ')
          ..write('reuploads: $reuploads, ')
          ..write('rejection: $rejection, ')
          ..write('rejectedAt: $rejectedAt, ')
          ..write('awaited: $awaited, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $OutboxTable extends Outbox with TableInfo<$OutboxTable, OutboxRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $OutboxTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<int> id = GeneratedColumn<int>(
    'id',
    aliasedName,
    false,
    hasAutoIncrement: true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultConstraints: GeneratedColumn.constraintIsAlways(
      'PRIMARY KEY AUTOINCREMENT',
    ),
  );
  @override
  late final GeneratedColumnWithTypeConverter<OutboxKind, String> kind =
      GeneratedColumn<String>(
        'kind',
        aliasedName,
        false,
        type: DriftSqlType.string,
        requiredDuringInsert: true,
      ).withConverter<OutboxKind>($OutboxTable.$converterkind);
  static const VerificationMeta _entityIdMeta = const VerificationMeta(
    'entityId',
  );
  @override
  late final GeneratedColumn<String> entityId = GeneratedColumn<String>(
    'entity_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _attemptsMeta = const VerificationMeta(
    'attempts',
  );
  @override
  late final GeneratedColumn<int> attempts = GeneratedColumn<int>(
    'attempts',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultValue: const Constant(0),
  );
  static const VerificationMeta _nextAttemptAtMeta = const VerificationMeta(
    'nextAttemptAt',
  );
  @override
  late final GeneratedColumn<DateTime> nextAttemptAt =
      GeneratedColumn<DateTime>(
        'next_attempt_at',
        aliasedName,
        true,
        type: DriftSqlType.dateTime,
        requiredDuringInsert: false,
      );
  static const VerificationMeta _lastErrorMeta = const VerificationMeta(
    'lastError',
  );
  @override
  late final GeneratedColumn<String> lastError = GeneratedColumn<String>(
    'last_error',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _createdAtMeta = const VerificationMeta(
    'createdAt',
  );
  @override
  late final GeneratedColumn<DateTime> createdAt = GeneratedColumn<DateTime>(
    'created_at',
    aliasedName,
    false,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    kind,
    entityId,
    attempts,
    nextAttemptAt,
    lastError,
    createdAt,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'outbox';
  @override
  VerificationContext validateIntegrity(
    Insertable<OutboxRow> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    }
    if (data.containsKey('entity_id')) {
      context.handle(
        _entityIdMeta,
        entityId.isAcceptableOrUnknown(data['entity_id']!, _entityIdMeta),
      );
    } else if (isInserting) {
      context.missing(_entityIdMeta);
    }
    if (data.containsKey('attempts')) {
      context.handle(
        _attemptsMeta,
        attempts.isAcceptableOrUnknown(data['attempts']!, _attemptsMeta),
      );
    }
    if (data.containsKey('next_attempt_at')) {
      context.handle(
        _nextAttemptAtMeta,
        nextAttemptAt.isAcceptableOrUnknown(
          data['next_attempt_at']!,
          _nextAttemptAtMeta,
        ),
      );
    }
    if (data.containsKey('last_error')) {
      context.handle(
        _lastErrorMeta,
        lastError.isAcceptableOrUnknown(data['last_error']!, _lastErrorMeta),
      );
    }
    if (data.containsKey('created_at')) {
      context.handle(
        _createdAtMeta,
        createdAt.isAcceptableOrUnknown(data['created_at']!, _createdAtMeta),
      );
    } else if (isInserting) {
      context.missing(_createdAtMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  List<Set<GeneratedColumn>> get uniqueKeys => [
    {kind, entityId},
  ];
  @override
  OutboxRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return OutboxRow(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}id'],
      )!,
      kind: $OutboxTable.$converterkind.fromSql(
        attachedDatabase.typeMapping.read(
          DriftSqlType.string,
          data['${effectivePrefix}kind'],
        )!,
      ),
      entityId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}entity_id'],
      )!,
      attempts: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}attempts'],
      )!,
      nextAttemptAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}next_attempt_at'],
      ),
      lastError: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}last_error'],
      ),
      createdAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}created_at'],
      )!,
    );
  }

  @override
  $OutboxTable createAlias(String alias) {
    return $OutboxTable(attachedDatabase, alias);
  }

  static JsonTypeConverter2<OutboxKind, String, String> $converterkind =
      const EnumNameConverter<OutboxKind>(OutboxKind.values);
}

class OutboxRow extends DataClass implements Insertable<OutboxRow> {
  final int id;
  final OutboxKind kind;
  final String entityId;

  /// Failed attempts in a row; picks the delay of the next one.
  final int attempts;

  /// Automatic sessions skip the entry until then (ADR-0021 p. 3).
  final DateTime? nextAttemptAt;

  /// Short reason of the last failure (status or error type), without bodies.
  final String? lastError;
  final DateTime createdAt;
  const OutboxRow({
    required this.id,
    required this.kind,
    required this.entityId,
    required this.attempts,
    this.nextAttemptAt,
    this.lastError,
    required this.createdAt,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<int>(id);
    {
      map['kind'] = Variable<String>($OutboxTable.$converterkind.toSql(kind));
    }
    map['entity_id'] = Variable<String>(entityId);
    map['attempts'] = Variable<int>(attempts);
    if (!nullToAbsent || nextAttemptAt != null) {
      map['next_attempt_at'] = Variable<DateTime>(nextAttemptAt);
    }
    if (!nullToAbsent || lastError != null) {
      map['last_error'] = Variable<String>(lastError);
    }
    map['created_at'] = Variable<DateTime>(createdAt);
    return map;
  }

  OutboxCompanion toCompanion(bool nullToAbsent) {
    return OutboxCompanion(
      id: Value(id),
      kind: Value(kind),
      entityId: Value(entityId),
      attempts: Value(attempts),
      nextAttemptAt: nextAttemptAt == null && nullToAbsent
          ? const Value.absent()
          : Value(nextAttemptAt),
      lastError: lastError == null && nullToAbsent
          ? const Value.absent()
          : Value(lastError),
      createdAt: Value(createdAt),
    );
  }

  factory OutboxRow.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return OutboxRow(
      id: serializer.fromJson<int>(json['id']),
      kind: $OutboxTable.$converterkind.fromJson(
        serializer.fromJson<String>(json['kind']),
      ),
      entityId: serializer.fromJson<String>(json['entityId']),
      attempts: serializer.fromJson<int>(json['attempts']),
      nextAttemptAt: serializer.fromJson<DateTime?>(json['nextAttemptAt']),
      lastError: serializer.fromJson<String?>(json['lastError']),
      createdAt: serializer.fromJson<DateTime>(json['createdAt']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<int>(id),
      'kind': serializer.toJson<String>(
        $OutboxTable.$converterkind.toJson(kind),
      ),
      'entityId': serializer.toJson<String>(entityId),
      'attempts': serializer.toJson<int>(attempts),
      'nextAttemptAt': serializer.toJson<DateTime?>(nextAttemptAt),
      'lastError': serializer.toJson<String?>(lastError),
      'createdAt': serializer.toJson<DateTime>(createdAt),
    };
  }

  OutboxRow copyWith({
    int? id,
    OutboxKind? kind,
    String? entityId,
    int? attempts,
    Value<DateTime?> nextAttemptAt = const Value.absent(),
    Value<String?> lastError = const Value.absent(),
    DateTime? createdAt,
  }) => OutboxRow(
    id: id ?? this.id,
    kind: kind ?? this.kind,
    entityId: entityId ?? this.entityId,
    attempts: attempts ?? this.attempts,
    nextAttemptAt: nextAttemptAt.present
        ? nextAttemptAt.value
        : this.nextAttemptAt,
    lastError: lastError.present ? lastError.value : this.lastError,
    createdAt: createdAt ?? this.createdAt,
  );
  OutboxRow copyWithCompanion(OutboxCompanion data) {
    return OutboxRow(
      id: data.id.present ? data.id.value : this.id,
      kind: data.kind.present ? data.kind.value : this.kind,
      entityId: data.entityId.present ? data.entityId.value : this.entityId,
      attempts: data.attempts.present ? data.attempts.value : this.attempts,
      nextAttemptAt: data.nextAttemptAt.present
          ? data.nextAttemptAt.value
          : this.nextAttemptAt,
      lastError: data.lastError.present ? data.lastError.value : this.lastError,
      createdAt: data.createdAt.present ? data.createdAt.value : this.createdAt,
    );
  }

  @override
  String toString() {
    return (StringBuffer('OutboxRow(')
          ..write('id: $id, ')
          ..write('kind: $kind, ')
          ..write('entityId: $entityId, ')
          ..write('attempts: $attempts, ')
          ..write('nextAttemptAt: $nextAttemptAt, ')
          ..write('lastError: $lastError, ')
          ..write('createdAt: $createdAt')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    id,
    kind,
    entityId,
    attempts,
    nextAttemptAt,
    lastError,
    createdAt,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is OutboxRow &&
          other.id == this.id &&
          other.kind == this.kind &&
          other.entityId == this.entityId &&
          other.attempts == this.attempts &&
          other.nextAttemptAt == this.nextAttemptAt &&
          other.lastError == this.lastError &&
          other.createdAt == this.createdAt);
}

class OutboxCompanion extends UpdateCompanion<OutboxRow> {
  final Value<int> id;
  final Value<OutboxKind> kind;
  final Value<String> entityId;
  final Value<int> attempts;
  final Value<DateTime?> nextAttemptAt;
  final Value<String?> lastError;
  final Value<DateTime> createdAt;
  const OutboxCompanion({
    this.id = const Value.absent(),
    this.kind = const Value.absent(),
    this.entityId = const Value.absent(),
    this.attempts = const Value.absent(),
    this.nextAttemptAt = const Value.absent(),
    this.lastError = const Value.absent(),
    this.createdAt = const Value.absent(),
  });
  OutboxCompanion.insert({
    this.id = const Value.absent(),
    required OutboxKind kind,
    required String entityId,
    this.attempts = const Value.absent(),
    this.nextAttemptAt = const Value.absent(),
    this.lastError = const Value.absent(),
    required DateTime createdAt,
  }) : kind = Value(kind),
       entityId = Value(entityId),
       createdAt = Value(createdAt);
  static Insertable<OutboxRow> custom({
    Expression<int>? id,
    Expression<String>? kind,
    Expression<String>? entityId,
    Expression<int>? attempts,
    Expression<DateTime>? nextAttemptAt,
    Expression<String>? lastError,
    Expression<DateTime>? createdAt,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (kind != null) 'kind': kind,
      if (entityId != null) 'entity_id': entityId,
      if (attempts != null) 'attempts': attempts,
      if (nextAttemptAt != null) 'next_attempt_at': nextAttemptAt,
      if (lastError != null) 'last_error': lastError,
      if (createdAt != null) 'created_at': createdAt,
    });
  }

  OutboxCompanion copyWith({
    Value<int>? id,
    Value<OutboxKind>? kind,
    Value<String>? entityId,
    Value<int>? attempts,
    Value<DateTime?>? nextAttemptAt,
    Value<String?>? lastError,
    Value<DateTime>? createdAt,
  }) {
    return OutboxCompanion(
      id: id ?? this.id,
      kind: kind ?? this.kind,
      entityId: entityId ?? this.entityId,
      attempts: attempts ?? this.attempts,
      nextAttemptAt: nextAttemptAt ?? this.nextAttemptAt,
      lastError: lastError ?? this.lastError,
      createdAt: createdAt ?? this.createdAt,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<int>(id.value);
    }
    if (kind.present) {
      map['kind'] = Variable<String>(
        $OutboxTable.$converterkind.toSql(kind.value),
      );
    }
    if (entityId.present) {
      map['entity_id'] = Variable<String>(entityId.value);
    }
    if (attempts.present) {
      map['attempts'] = Variable<int>(attempts.value);
    }
    if (nextAttemptAt.present) {
      map['next_attempt_at'] = Variable<DateTime>(nextAttemptAt.value);
    }
    if (lastError.present) {
      map['last_error'] = Variable<String>(lastError.value);
    }
    if (createdAt.present) {
      map['created_at'] = Variable<DateTime>(createdAt.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('OutboxCompanion(')
          ..write('id: $id, ')
          ..write('kind: $kind, ')
          ..write('entityId: $entityId, ')
          ..write('attempts: $attempts, ')
          ..write('nextAttemptAt: $nextAttemptAt, ')
          ..write('lastError: $lastError, ')
          ..write('createdAt: $createdAt')
          ..write(')'))
        .toString();
  }
}

class $SyncStateTable extends SyncState
    with TableInfo<$SyncStateTable, SyncStateRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $SyncStateTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _keyMeta = const VerificationMeta('key');
  @override
  late final GeneratedColumn<String> key = GeneratedColumn<String>(
    'key',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _valueMeta = const VerificationMeta('value');
  @override
  late final GeneratedColumn<String> value = GeneratedColumn<String>(
    'value',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  @override
  List<GeneratedColumn> get $columns => [key, value];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'sync_state';
  @override
  VerificationContext validateIntegrity(
    Insertable<SyncStateRow> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('key')) {
      context.handle(
        _keyMeta,
        key.isAcceptableOrUnknown(data['key']!, _keyMeta),
      );
    } else if (isInserting) {
      context.missing(_keyMeta);
    }
    if (data.containsKey('value')) {
      context.handle(
        _valueMeta,
        value.isAcceptableOrUnknown(data['value']!, _valueMeta),
      );
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {key};
  @override
  SyncStateRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return SyncStateRow(
      key: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}key'],
      )!,
      value: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}value'],
      ),
    );
  }

  @override
  $SyncStateTable createAlias(String alias) {
    return $SyncStateTable(attachedDatabase, alias);
  }
}

class SyncStateRow extends DataClass implements Insertable<SyncStateRow> {
  final String key;
  final String? value;
  const SyncStateRow({required this.key, this.value});
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['key'] = Variable<String>(key);
    if (!nullToAbsent || value != null) {
      map['value'] = Variable<String>(value);
    }
    return map;
  }

  SyncStateCompanion toCompanion(bool nullToAbsent) {
    return SyncStateCompanion(
      key: Value(key),
      value: value == null && nullToAbsent
          ? const Value.absent()
          : Value(value),
    );
  }

  factory SyncStateRow.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return SyncStateRow(
      key: serializer.fromJson<String>(json['key']),
      value: serializer.fromJson<String?>(json['value']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'key': serializer.toJson<String>(key),
      'value': serializer.toJson<String?>(value),
    };
  }

  SyncStateRow copyWith({
    String? key,
    Value<String?> value = const Value.absent(),
  }) => SyncStateRow(
    key: key ?? this.key,
    value: value.present ? value.value : this.value,
  );
  SyncStateRow copyWithCompanion(SyncStateCompanion data) {
    return SyncStateRow(
      key: data.key.present ? data.key.value : this.key,
      value: data.value.present ? data.value.value : this.value,
    );
  }

  @override
  String toString() {
    return (StringBuffer('SyncStateRow(')
          ..write('key: $key, ')
          ..write('value: $value')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(key, value);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is SyncStateRow &&
          other.key == this.key &&
          other.value == this.value);
}

class SyncStateCompanion extends UpdateCompanion<SyncStateRow> {
  final Value<String> key;
  final Value<String?> value;
  final Value<int> rowid;
  const SyncStateCompanion({
    this.key = const Value.absent(),
    this.value = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  SyncStateCompanion.insert({
    required String key,
    this.value = const Value.absent(),
    this.rowid = const Value.absent(),
  }) : key = Value(key);
  static Insertable<SyncStateRow> custom({
    Expression<String>? key,
    Expression<String>? value,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (key != null) 'key': key,
      if (value != null) 'value': value,
      if (rowid != null) 'rowid': rowid,
    });
  }

  SyncStateCompanion copyWith({
    Value<String>? key,
    Value<String?>? value,
    Value<int>? rowid,
  }) {
    return SyncStateCompanion(
      key: key ?? this.key,
      value: value ?? this.value,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (key.present) {
      map['key'] = Variable<String>(key.value);
    }
    if (value.present) {
      map['value'] = Variable<String>(value.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('SyncStateCompanion(')
          ..write('key: $key, ')
          ..write('value: $value, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $LocationPointsTable extends LocationPoints
    with TableInfo<$LocationPointsTable, LocationPointRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $LocationPointsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _userIdMeta = const VerificationMeta('userId');
  @override
  late final GeneratedColumn<String> userId = GeneratedColumn<String>(
    'user_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _projectIdMeta = const VerificationMeta(
    'projectId',
  );
  @override
  late final GeneratedColumn<String> projectId = GeneratedColumn<String>(
    'project_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _sourceMeta = const VerificationMeta('source');
  @override
  late final GeneratedColumn<String> source = GeneratedColumn<String>(
    'source',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _latitudeMeta = const VerificationMeta(
    'latitude',
  );
  @override
  late final GeneratedColumn<double> latitude = GeneratedColumn<double>(
    'latitude',
    aliasedName,
    false,
    type: DriftSqlType.double,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _longitudeMeta = const VerificationMeta(
    'longitude',
  );
  @override
  late final GeneratedColumn<double> longitude = GeneratedColumn<double>(
    'longitude',
    aliasedName,
    false,
    type: DriftSqlType.double,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _accuracyMMeta = const VerificationMeta(
    'accuracyM',
  );
  @override
  late final GeneratedColumn<double> accuracyM = GeneratedColumn<double>(
    'accuracy_m',
    aliasedName,
    false,
    type: DriftSqlType.double,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _measuredAtMeta = const VerificationMeta(
    'measuredAt',
  );
  @override
  late final GeneratedColumn<DateTime> measuredAt = GeneratedColumn<DateTime>(
    'measured_at',
    aliasedName,
    false,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _visitIdMeta = const VerificationMeta(
    'visitId',
  );
  @override
  late final GeneratedColumn<String> visitId = GeneratedColumn<String>(
    'visit_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    userId,
    projectId,
    source,
    latitude,
    longitude,
    accuracyM,
    measuredAt,
    visitId,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'location_points';
  @override
  VerificationContext validateIntegrity(
    Insertable<LocationPointRow> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('user_id')) {
      context.handle(
        _userIdMeta,
        userId.isAcceptableOrUnknown(data['user_id']!, _userIdMeta),
      );
    } else if (isInserting) {
      context.missing(_userIdMeta);
    }
    if (data.containsKey('project_id')) {
      context.handle(
        _projectIdMeta,
        projectId.isAcceptableOrUnknown(data['project_id']!, _projectIdMeta),
      );
    } else if (isInserting) {
      context.missing(_projectIdMeta);
    }
    if (data.containsKey('source')) {
      context.handle(
        _sourceMeta,
        source.isAcceptableOrUnknown(data['source']!, _sourceMeta),
      );
    } else if (isInserting) {
      context.missing(_sourceMeta);
    }
    if (data.containsKey('latitude')) {
      context.handle(
        _latitudeMeta,
        latitude.isAcceptableOrUnknown(data['latitude']!, _latitudeMeta),
      );
    } else if (isInserting) {
      context.missing(_latitudeMeta);
    }
    if (data.containsKey('longitude')) {
      context.handle(
        _longitudeMeta,
        longitude.isAcceptableOrUnknown(data['longitude']!, _longitudeMeta),
      );
    } else if (isInserting) {
      context.missing(_longitudeMeta);
    }
    if (data.containsKey('accuracy_m')) {
      context.handle(
        _accuracyMMeta,
        accuracyM.isAcceptableOrUnknown(data['accuracy_m']!, _accuracyMMeta),
      );
    } else if (isInserting) {
      context.missing(_accuracyMMeta);
    }
    if (data.containsKey('measured_at')) {
      context.handle(
        _measuredAtMeta,
        measuredAt.isAcceptableOrUnknown(data['measured_at']!, _measuredAtMeta),
      );
    } else if (isInserting) {
      context.missing(_measuredAtMeta);
    }
    if (data.containsKey('visit_id')) {
      context.handle(
        _visitIdMeta,
        visitId.isAcceptableOrUnknown(data['visit_id']!, _visitIdMeta),
      );
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  LocationPointRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return LocationPointRow(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      userId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}user_id'],
      )!,
      projectId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}project_id'],
      )!,
      source: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}source'],
      )!,
      latitude: attachedDatabase.typeMapping.read(
        DriftSqlType.double,
        data['${effectivePrefix}latitude'],
      )!,
      longitude: attachedDatabase.typeMapping.read(
        DriftSqlType.double,
        data['${effectivePrefix}longitude'],
      )!,
      accuracyM: attachedDatabase.typeMapping.read(
        DriftSqlType.double,
        data['${effectivePrefix}accuracy_m'],
      )!,
      measuredAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}measured_at'],
      )!,
      visitId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}visit_id'],
      ),
    );
  }

  @override
  $LocationPointsTable createAlias(String alias) {
    return $LocationPointsTable(attachedDatabase, alias);
  }
}

class LocationPointRow extends DataClass
    implements Insertable<LocationPointRow> {
  final String id;
  final String userId;
  final String projectId;

  /// `visit_start`, `visit_finish`, `photo`, `task_photo` or `day_map` (ADR-0124 p. 2).
  final String source;
  final double latitude;
  final double longitude;
  final double accuracyM;

  /// The device clock when the wrapper got the fix, not the time of the fix itself (p. 7).
  final DateTime measuredAt;

  /// The visit of a start, finish or photo point; it may never reach the server (a start given up).
  final String? visitId;
  const LocationPointRow({
    required this.id,
    required this.userId,
    required this.projectId,
    required this.source,
    required this.latitude,
    required this.longitude,
    required this.accuracyM,
    required this.measuredAt,
    this.visitId,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['user_id'] = Variable<String>(userId);
    map['project_id'] = Variable<String>(projectId);
    map['source'] = Variable<String>(source);
    map['latitude'] = Variable<double>(latitude);
    map['longitude'] = Variable<double>(longitude);
    map['accuracy_m'] = Variable<double>(accuracyM);
    map['measured_at'] = Variable<DateTime>(measuredAt);
    if (!nullToAbsent || visitId != null) {
      map['visit_id'] = Variable<String>(visitId);
    }
    return map;
  }

  LocationPointsCompanion toCompanion(bool nullToAbsent) {
    return LocationPointsCompanion(
      id: Value(id),
      userId: Value(userId),
      projectId: Value(projectId),
      source: Value(source),
      latitude: Value(latitude),
      longitude: Value(longitude),
      accuracyM: Value(accuracyM),
      measuredAt: Value(measuredAt),
      visitId: visitId == null && nullToAbsent
          ? const Value.absent()
          : Value(visitId),
    );
  }

  factory LocationPointRow.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return LocationPointRow(
      id: serializer.fromJson<String>(json['id']),
      userId: serializer.fromJson<String>(json['userId']),
      projectId: serializer.fromJson<String>(json['projectId']),
      source: serializer.fromJson<String>(json['source']),
      latitude: serializer.fromJson<double>(json['latitude']),
      longitude: serializer.fromJson<double>(json['longitude']),
      accuracyM: serializer.fromJson<double>(json['accuracyM']),
      measuredAt: serializer.fromJson<DateTime>(json['measuredAt']),
      visitId: serializer.fromJson<String?>(json['visitId']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'userId': serializer.toJson<String>(userId),
      'projectId': serializer.toJson<String>(projectId),
      'source': serializer.toJson<String>(source),
      'latitude': serializer.toJson<double>(latitude),
      'longitude': serializer.toJson<double>(longitude),
      'accuracyM': serializer.toJson<double>(accuracyM),
      'measuredAt': serializer.toJson<DateTime>(measuredAt),
      'visitId': serializer.toJson<String?>(visitId),
    };
  }

  LocationPointRow copyWith({
    String? id,
    String? userId,
    String? projectId,
    String? source,
    double? latitude,
    double? longitude,
    double? accuracyM,
    DateTime? measuredAt,
    Value<String?> visitId = const Value.absent(),
  }) => LocationPointRow(
    id: id ?? this.id,
    userId: userId ?? this.userId,
    projectId: projectId ?? this.projectId,
    source: source ?? this.source,
    latitude: latitude ?? this.latitude,
    longitude: longitude ?? this.longitude,
    accuracyM: accuracyM ?? this.accuracyM,
    measuredAt: measuredAt ?? this.measuredAt,
    visitId: visitId.present ? visitId.value : this.visitId,
  );
  LocationPointRow copyWithCompanion(LocationPointsCompanion data) {
    return LocationPointRow(
      id: data.id.present ? data.id.value : this.id,
      userId: data.userId.present ? data.userId.value : this.userId,
      projectId: data.projectId.present ? data.projectId.value : this.projectId,
      source: data.source.present ? data.source.value : this.source,
      latitude: data.latitude.present ? data.latitude.value : this.latitude,
      longitude: data.longitude.present ? data.longitude.value : this.longitude,
      accuracyM: data.accuracyM.present ? data.accuracyM.value : this.accuracyM,
      measuredAt: data.measuredAt.present
          ? data.measuredAt.value
          : this.measuredAt,
      visitId: data.visitId.present ? data.visitId.value : this.visitId,
    );
  }

  @override
  String toString() {
    return (StringBuffer('LocationPointRow(')
          ..write('id: $id, ')
          ..write('userId: $userId, ')
          ..write('projectId: $projectId, ')
          ..write('source: $source, ')
          ..write('latitude: $latitude, ')
          ..write('longitude: $longitude, ')
          ..write('accuracyM: $accuracyM, ')
          ..write('measuredAt: $measuredAt, ')
          ..write('visitId: $visitId')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    id,
    userId,
    projectId,
    source,
    latitude,
    longitude,
    accuracyM,
    measuredAt,
    visitId,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is LocationPointRow &&
          other.id == this.id &&
          other.userId == this.userId &&
          other.projectId == this.projectId &&
          other.source == this.source &&
          other.latitude == this.latitude &&
          other.longitude == this.longitude &&
          other.accuracyM == this.accuracyM &&
          other.measuredAt == this.measuredAt &&
          other.visitId == this.visitId);
}

class LocationPointsCompanion extends UpdateCompanion<LocationPointRow> {
  final Value<String> id;
  final Value<String> userId;
  final Value<String> projectId;
  final Value<String> source;
  final Value<double> latitude;
  final Value<double> longitude;
  final Value<double> accuracyM;
  final Value<DateTime> measuredAt;
  final Value<String?> visitId;
  final Value<int> rowid;
  const LocationPointsCompanion({
    this.id = const Value.absent(),
    this.userId = const Value.absent(),
    this.projectId = const Value.absent(),
    this.source = const Value.absent(),
    this.latitude = const Value.absent(),
    this.longitude = const Value.absent(),
    this.accuracyM = const Value.absent(),
    this.measuredAt = const Value.absent(),
    this.visitId = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  LocationPointsCompanion.insert({
    required String id,
    required String userId,
    required String projectId,
    required String source,
    required double latitude,
    required double longitude,
    required double accuracyM,
    required DateTime measuredAt,
    this.visitId = const Value.absent(),
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       userId = Value(userId),
       projectId = Value(projectId),
       source = Value(source),
       latitude = Value(latitude),
       longitude = Value(longitude),
       accuracyM = Value(accuracyM),
       measuredAt = Value(measuredAt);
  static Insertable<LocationPointRow> custom({
    Expression<String>? id,
    Expression<String>? userId,
    Expression<String>? projectId,
    Expression<String>? source,
    Expression<double>? latitude,
    Expression<double>? longitude,
    Expression<double>? accuracyM,
    Expression<DateTime>? measuredAt,
    Expression<String>? visitId,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (userId != null) 'user_id': userId,
      if (projectId != null) 'project_id': projectId,
      if (source != null) 'source': source,
      if (latitude != null) 'latitude': latitude,
      if (longitude != null) 'longitude': longitude,
      if (accuracyM != null) 'accuracy_m': accuracyM,
      if (measuredAt != null) 'measured_at': measuredAt,
      if (visitId != null) 'visit_id': visitId,
      if (rowid != null) 'rowid': rowid,
    });
  }

  LocationPointsCompanion copyWith({
    Value<String>? id,
    Value<String>? userId,
    Value<String>? projectId,
    Value<String>? source,
    Value<double>? latitude,
    Value<double>? longitude,
    Value<double>? accuracyM,
    Value<DateTime>? measuredAt,
    Value<String?>? visitId,
    Value<int>? rowid,
  }) {
    return LocationPointsCompanion(
      id: id ?? this.id,
      userId: userId ?? this.userId,
      projectId: projectId ?? this.projectId,
      source: source ?? this.source,
      latitude: latitude ?? this.latitude,
      longitude: longitude ?? this.longitude,
      accuracyM: accuracyM ?? this.accuracyM,
      measuredAt: measuredAt ?? this.measuredAt,
      visitId: visitId ?? this.visitId,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (userId.present) {
      map['user_id'] = Variable<String>(userId.value);
    }
    if (projectId.present) {
      map['project_id'] = Variable<String>(projectId.value);
    }
    if (source.present) {
      map['source'] = Variable<String>(source.value);
    }
    if (latitude.present) {
      map['latitude'] = Variable<double>(latitude.value);
    }
    if (longitude.present) {
      map['longitude'] = Variable<double>(longitude.value);
    }
    if (accuracyM.present) {
      map['accuracy_m'] = Variable<double>(accuracyM.value);
    }
    if (measuredAt.present) {
      map['measured_at'] = Variable<DateTime>(measuredAt.value);
    }
    if (visitId.present) {
      map['visit_id'] = Variable<String>(visitId.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('LocationPointsCompanion(')
          ..write('id: $id, ')
          ..write('userId: $userId, ')
          ..write('projectId: $projectId, ')
          ..write('source: $source, ')
          ..write('latitude: $latitude, ')
          ..write('longitude: $longitude, ')
          ..write('accuracyM: $accuracyM, ')
          ..write('measuredAt: $measuredAt, ')
          ..write('visitId: $visitId, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $ProductGroupsTable extends ProductGroups
    with TableInfo<$ProductGroupsTable, ProductGroupRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $ProductGroupsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _nameMeta = const VerificationMeta('name');
  @override
  late final GeneratedColumn<String> name = GeneratedColumn<String>(
    'name',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _parentIdMeta = const VerificationMeta(
    'parentId',
  );
  @override
  late final GeneratedColumn<String> parentId = GeneratedColumn<String>(
    'parent_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _sortIndexMeta = const VerificationMeta(
    'sortIndex',
  );
  @override
  late final GeneratedColumn<int> sortIndex = GeneratedColumn<int>(
    'sort_index',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _productIdsMeta = const VerificationMeta(
    'productIds',
  );
  @override
  late final GeneratedColumn<String> productIds = GeneratedColumn<String>(
    'product_ids',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _fetchGenerationMeta = const VerificationMeta(
    'fetchGeneration',
  );
  @override
  late final GeneratedColumn<int> fetchGeneration = GeneratedColumn<int>(
    'fetch_generation',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    name,
    parentId,
    sortIndex,
    productIds,
    fetchGeneration,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'product_groups';
  @override
  VerificationContext validateIntegrity(
    Insertable<ProductGroupRow> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('name')) {
      context.handle(
        _nameMeta,
        name.isAcceptableOrUnknown(data['name']!, _nameMeta),
      );
    } else if (isInserting) {
      context.missing(_nameMeta);
    }
    if (data.containsKey('parent_id')) {
      context.handle(
        _parentIdMeta,
        parentId.isAcceptableOrUnknown(data['parent_id']!, _parentIdMeta),
      );
    }
    if (data.containsKey('sort_index')) {
      context.handle(
        _sortIndexMeta,
        sortIndex.isAcceptableOrUnknown(data['sort_index']!, _sortIndexMeta),
      );
    }
    if (data.containsKey('product_ids')) {
      context.handle(
        _productIdsMeta,
        productIds.isAcceptableOrUnknown(data['product_ids']!, _productIdsMeta),
      );
    } else if (isInserting) {
      context.missing(_productIdsMeta);
    }
    if (data.containsKey('fetch_generation')) {
      context.handle(
        _fetchGenerationMeta,
        fetchGeneration.isAcceptableOrUnknown(
          data['fetch_generation']!,
          _fetchGenerationMeta,
        ),
      );
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  ProductGroupRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return ProductGroupRow(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      name: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}name'],
      )!,
      parentId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}parent_id'],
      ),
      sortIndex: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}sort_index'],
      ),
      productIds: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}product_ids'],
      )!,
      fetchGeneration: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}fetch_generation'],
      ),
    );
  }

  @override
  $ProductGroupsTable createAlias(String alias) {
    return $ProductGroupsTable(attachedDatabase, alias);
  }
}

class ProductGroupRow extends DataClass implements Insertable<ProductGroupRow> {
  final String id;
  final String name;
  final String? parentId;
  final int? sortIndex;

  /// SKU linked to the group directly, JSON array of ids.
  final String productIds;

  /// The full fetch of the stream that last delivered this row (see `SyncState.fullFetch`).
  final int? fetchGeneration;
  const ProductGroupRow({
    required this.id,
    required this.name,
    this.parentId,
    this.sortIndex,
    required this.productIds,
    this.fetchGeneration,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['name'] = Variable<String>(name);
    if (!nullToAbsent || parentId != null) {
      map['parent_id'] = Variable<String>(parentId);
    }
    if (!nullToAbsent || sortIndex != null) {
      map['sort_index'] = Variable<int>(sortIndex);
    }
    map['product_ids'] = Variable<String>(productIds);
    if (!nullToAbsent || fetchGeneration != null) {
      map['fetch_generation'] = Variable<int>(fetchGeneration);
    }
    return map;
  }

  ProductGroupsCompanion toCompanion(bool nullToAbsent) {
    return ProductGroupsCompanion(
      id: Value(id),
      name: Value(name),
      parentId: parentId == null && nullToAbsent
          ? const Value.absent()
          : Value(parentId),
      sortIndex: sortIndex == null && nullToAbsent
          ? const Value.absent()
          : Value(sortIndex),
      productIds: Value(productIds),
      fetchGeneration: fetchGeneration == null && nullToAbsent
          ? const Value.absent()
          : Value(fetchGeneration),
    );
  }

  factory ProductGroupRow.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return ProductGroupRow(
      id: serializer.fromJson<String>(json['id']),
      name: serializer.fromJson<String>(json['name']),
      parentId: serializer.fromJson<String?>(json['parentId']),
      sortIndex: serializer.fromJson<int?>(json['sortIndex']),
      productIds: serializer.fromJson<String>(json['productIds']),
      fetchGeneration: serializer.fromJson<int?>(json['fetchGeneration']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'name': serializer.toJson<String>(name),
      'parentId': serializer.toJson<String?>(parentId),
      'sortIndex': serializer.toJson<int?>(sortIndex),
      'productIds': serializer.toJson<String>(productIds),
      'fetchGeneration': serializer.toJson<int?>(fetchGeneration),
    };
  }

  ProductGroupRow copyWith({
    String? id,
    String? name,
    Value<String?> parentId = const Value.absent(),
    Value<int?> sortIndex = const Value.absent(),
    String? productIds,
    Value<int?> fetchGeneration = const Value.absent(),
  }) => ProductGroupRow(
    id: id ?? this.id,
    name: name ?? this.name,
    parentId: parentId.present ? parentId.value : this.parentId,
    sortIndex: sortIndex.present ? sortIndex.value : this.sortIndex,
    productIds: productIds ?? this.productIds,
    fetchGeneration: fetchGeneration.present
        ? fetchGeneration.value
        : this.fetchGeneration,
  );
  ProductGroupRow copyWithCompanion(ProductGroupsCompanion data) {
    return ProductGroupRow(
      id: data.id.present ? data.id.value : this.id,
      name: data.name.present ? data.name.value : this.name,
      parentId: data.parentId.present ? data.parentId.value : this.parentId,
      sortIndex: data.sortIndex.present ? data.sortIndex.value : this.sortIndex,
      productIds: data.productIds.present
          ? data.productIds.value
          : this.productIds,
      fetchGeneration: data.fetchGeneration.present
          ? data.fetchGeneration.value
          : this.fetchGeneration,
    );
  }

  @override
  String toString() {
    return (StringBuffer('ProductGroupRow(')
          ..write('id: $id, ')
          ..write('name: $name, ')
          ..write('parentId: $parentId, ')
          ..write('sortIndex: $sortIndex, ')
          ..write('productIds: $productIds, ')
          ..write('fetchGeneration: $fetchGeneration')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode =>
      Object.hash(id, name, parentId, sortIndex, productIds, fetchGeneration);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is ProductGroupRow &&
          other.id == this.id &&
          other.name == this.name &&
          other.parentId == this.parentId &&
          other.sortIndex == this.sortIndex &&
          other.productIds == this.productIds &&
          other.fetchGeneration == this.fetchGeneration);
}

class ProductGroupsCompanion extends UpdateCompanion<ProductGroupRow> {
  final Value<String> id;
  final Value<String> name;
  final Value<String?> parentId;
  final Value<int?> sortIndex;
  final Value<String> productIds;
  final Value<int?> fetchGeneration;
  final Value<int> rowid;
  const ProductGroupsCompanion({
    this.id = const Value.absent(),
    this.name = const Value.absent(),
    this.parentId = const Value.absent(),
    this.sortIndex = const Value.absent(),
    this.productIds = const Value.absent(),
    this.fetchGeneration = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  ProductGroupsCompanion.insert({
    required String id,
    required String name,
    this.parentId = const Value.absent(),
    this.sortIndex = const Value.absent(),
    required String productIds,
    this.fetchGeneration = const Value.absent(),
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       name = Value(name),
       productIds = Value(productIds);
  static Insertable<ProductGroupRow> custom({
    Expression<String>? id,
    Expression<String>? name,
    Expression<String>? parentId,
    Expression<int>? sortIndex,
    Expression<String>? productIds,
    Expression<int>? fetchGeneration,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (name != null) 'name': name,
      if (parentId != null) 'parent_id': parentId,
      if (sortIndex != null) 'sort_index': sortIndex,
      if (productIds != null) 'product_ids': productIds,
      if (fetchGeneration != null) 'fetch_generation': fetchGeneration,
      if (rowid != null) 'rowid': rowid,
    });
  }

  ProductGroupsCompanion copyWith({
    Value<String>? id,
    Value<String>? name,
    Value<String?>? parentId,
    Value<int?>? sortIndex,
    Value<String>? productIds,
    Value<int?>? fetchGeneration,
    Value<int>? rowid,
  }) {
    return ProductGroupsCompanion(
      id: id ?? this.id,
      name: name ?? this.name,
      parentId: parentId ?? this.parentId,
      sortIndex: sortIndex ?? this.sortIndex,
      productIds: productIds ?? this.productIds,
      fetchGeneration: fetchGeneration ?? this.fetchGeneration,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (name.present) {
      map['name'] = Variable<String>(name.value);
    }
    if (parentId.present) {
      map['parent_id'] = Variable<String>(parentId.value);
    }
    if (sortIndex.present) {
      map['sort_index'] = Variable<int>(sortIndex.value);
    }
    if (productIds.present) {
      map['product_ids'] = Variable<String>(productIds.value);
    }
    if (fetchGeneration.present) {
      map['fetch_generation'] = Variable<int>(fetchGeneration.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('ProductGroupsCompanion(')
          ..write('id: $id, ')
          ..write('name: $name, ')
          ..write('parentId: $parentId, ')
          ..write('sortIndex: $sortIndex, ')
          ..write('productIds: $productIds, ')
          ..write('fetchGeneration: $fetchGeneration, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $PriceListsTable extends PriceLists
    with TableInfo<$PriceListsTable, PriceListRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $PriceListsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _nameMeta = const VerificationMeta('name');
  @override
  late final GeneratedColumn<String> name = GeneratedColumn<String>(
    'name',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _fetchGenerationMeta = const VerificationMeta(
    'fetchGeneration',
  );
  @override
  late final GeneratedColumn<int> fetchGeneration = GeneratedColumn<int>(
    'fetch_generation',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  @override
  List<GeneratedColumn> get $columns => [id, name, fetchGeneration];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'price_lists';
  @override
  VerificationContext validateIntegrity(
    Insertable<PriceListRow> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('name')) {
      context.handle(
        _nameMeta,
        name.isAcceptableOrUnknown(data['name']!, _nameMeta),
      );
    } else if (isInserting) {
      context.missing(_nameMeta);
    }
    if (data.containsKey('fetch_generation')) {
      context.handle(
        _fetchGenerationMeta,
        fetchGeneration.isAcceptableOrUnknown(
          data['fetch_generation']!,
          _fetchGenerationMeta,
        ),
      );
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  PriceListRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return PriceListRow(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      name: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}name'],
      )!,
      fetchGeneration: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}fetch_generation'],
      ),
    );
  }

  @override
  $PriceListsTable createAlias(String alias) {
    return $PriceListsTable(attachedDatabase, alias);
  }
}

class PriceListRow extends DataClass implements Insertable<PriceListRow> {
  final String id;
  final String name;
  final int? fetchGeneration;
  const PriceListRow({
    required this.id,
    required this.name,
    this.fetchGeneration,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['name'] = Variable<String>(name);
    if (!nullToAbsent || fetchGeneration != null) {
      map['fetch_generation'] = Variable<int>(fetchGeneration);
    }
    return map;
  }

  PriceListsCompanion toCompanion(bool nullToAbsent) {
    return PriceListsCompanion(
      id: Value(id),
      name: Value(name),
      fetchGeneration: fetchGeneration == null && nullToAbsent
          ? const Value.absent()
          : Value(fetchGeneration),
    );
  }

  factory PriceListRow.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return PriceListRow(
      id: serializer.fromJson<String>(json['id']),
      name: serializer.fromJson<String>(json['name']),
      fetchGeneration: serializer.fromJson<int?>(json['fetchGeneration']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'name': serializer.toJson<String>(name),
      'fetchGeneration': serializer.toJson<int?>(fetchGeneration),
    };
  }

  PriceListRow copyWith({
    String? id,
    String? name,
    Value<int?> fetchGeneration = const Value.absent(),
  }) => PriceListRow(
    id: id ?? this.id,
    name: name ?? this.name,
    fetchGeneration: fetchGeneration.present
        ? fetchGeneration.value
        : this.fetchGeneration,
  );
  PriceListRow copyWithCompanion(PriceListsCompanion data) {
    return PriceListRow(
      id: data.id.present ? data.id.value : this.id,
      name: data.name.present ? data.name.value : this.name,
      fetchGeneration: data.fetchGeneration.present
          ? data.fetchGeneration.value
          : this.fetchGeneration,
    );
  }

  @override
  String toString() {
    return (StringBuffer('PriceListRow(')
          ..write('id: $id, ')
          ..write('name: $name, ')
          ..write('fetchGeneration: $fetchGeneration')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(id, name, fetchGeneration);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is PriceListRow &&
          other.id == this.id &&
          other.name == this.name &&
          other.fetchGeneration == this.fetchGeneration);
}

class PriceListsCompanion extends UpdateCompanion<PriceListRow> {
  final Value<String> id;
  final Value<String> name;
  final Value<int?> fetchGeneration;
  final Value<int> rowid;
  const PriceListsCompanion({
    this.id = const Value.absent(),
    this.name = const Value.absent(),
    this.fetchGeneration = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  PriceListsCompanion.insert({
    required String id,
    required String name,
    this.fetchGeneration = const Value.absent(),
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       name = Value(name);
  static Insertable<PriceListRow> custom({
    Expression<String>? id,
    Expression<String>? name,
    Expression<int>? fetchGeneration,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (name != null) 'name': name,
      if (fetchGeneration != null) 'fetch_generation': fetchGeneration,
      if (rowid != null) 'rowid': rowid,
    });
  }

  PriceListsCompanion copyWith({
    Value<String>? id,
    Value<String>? name,
    Value<int?>? fetchGeneration,
    Value<int>? rowid,
  }) {
    return PriceListsCompanion(
      id: id ?? this.id,
      name: name ?? this.name,
      fetchGeneration: fetchGeneration ?? this.fetchGeneration,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (name.present) {
      map['name'] = Variable<String>(name.value);
    }
    if (fetchGeneration.present) {
      map['fetch_generation'] = Variable<int>(fetchGeneration.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('PriceListsCompanion(')
          ..write('id: $id, ')
          ..write('name: $name, ')
          ..write('fetchGeneration: $fetchGeneration, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $PricesTable extends Prices with TableInfo<$PricesTable, PriceRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $PricesTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _priceListIdMeta = const VerificationMeta(
    'priceListId',
  );
  @override
  late final GeneratedColumn<String> priceListId = GeneratedColumn<String>(
    'price_list_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _productIdMeta = const VerificationMeta(
    'productId',
  );
  @override
  late final GeneratedColumn<String> productId = GeneratedColumn<String>(
    'product_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _priceMeta = const VerificationMeta('price');
  @override
  late final GeneratedColumn<String> price = GeneratedColumn<String>(
    'price',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _fetchGenerationMeta = const VerificationMeta(
    'fetchGeneration',
  );
  @override
  late final GeneratedColumn<int> fetchGeneration = GeneratedColumn<int>(
    'fetch_generation',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    priceListId,
    productId,
    price,
    fetchGeneration,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'prices';
  @override
  VerificationContext validateIntegrity(
    Insertable<PriceRow> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('price_list_id')) {
      context.handle(
        _priceListIdMeta,
        priceListId.isAcceptableOrUnknown(
          data['price_list_id']!,
          _priceListIdMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_priceListIdMeta);
    }
    if (data.containsKey('product_id')) {
      context.handle(
        _productIdMeta,
        productId.isAcceptableOrUnknown(data['product_id']!, _productIdMeta),
      );
    } else if (isInserting) {
      context.missing(_productIdMeta);
    }
    if (data.containsKey('price')) {
      context.handle(
        _priceMeta,
        price.isAcceptableOrUnknown(data['price']!, _priceMeta),
      );
    } else if (isInserting) {
      context.missing(_priceMeta);
    }
    if (data.containsKey('fetch_generation')) {
      context.handle(
        _fetchGenerationMeta,
        fetchGeneration.isAcceptableOrUnknown(
          data['fetch_generation']!,
          _fetchGenerationMeta,
        ),
      );
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  PriceRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return PriceRow(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      priceListId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}price_list_id'],
      )!,
      productId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}product_id'],
      )!,
      price: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}price'],
      )!,
      fetchGeneration: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}fetch_generation'],
      ),
    );
  }

  @override
  $PricesTable createAlias(String alias) {
    return $PricesTable(attachedDatabase, alias);
  }
}

class PriceRow extends DataClass implements Insertable<PriceRow> {
  final String id;
  final String priceListId;
  final String productId;

  /// Decimal string (`"12.50"`).
  final String price;
  final int? fetchGeneration;
  const PriceRow({
    required this.id,
    required this.priceListId,
    required this.productId,
    required this.price,
    this.fetchGeneration,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['price_list_id'] = Variable<String>(priceListId);
    map['product_id'] = Variable<String>(productId);
    map['price'] = Variable<String>(price);
    if (!nullToAbsent || fetchGeneration != null) {
      map['fetch_generation'] = Variable<int>(fetchGeneration);
    }
    return map;
  }

  PricesCompanion toCompanion(bool nullToAbsent) {
    return PricesCompanion(
      id: Value(id),
      priceListId: Value(priceListId),
      productId: Value(productId),
      price: Value(price),
      fetchGeneration: fetchGeneration == null && nullToAbsent
          ? const Value.absent()
          : Value(fetchGeneration),
    );
  }

  factory PriceRow.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return PriceRow(
      id: serializer.fromJson<String>(json['id']),
      priceListId: serializer.fromJson<String>(json['priceListId']),
      productId: serializer.fromJson<String>(json['productId']),
      price: serializer.fromJson<String>(json['price']),
      fetchGeneration: serializer.fromJson<int?>(json['fetchGeneration']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'priceListId': serializer.toJson<String>(priceListId),
      'productId': serializer.toJson<String>(productId),
      'price': serializer.toJson<String>(price),
      'fetchGeneration': serializer.toJson<int?>(fetchGeneration),
    };
  }

  PriceRow copyWith({
    String? id,
    String? priceListId,
    String? productId,
    String? price,
    Value<int?> fetchGeneration = const Value.absent(),
  }) => PriceRow(
    id: id ?? this.id,
    priceListId: priceListId ?? this.priceListId,
    productId: productId ?? this.productId,
    price: price ?? this.price,
    fetchGeneration: fetchGeneration.present
        ? fetchGeneration.value
        : this.fetchGeneration,
  );
  PriceRow copyWithCompanion(PricesCompanion data) {
    return PriceRow(
      id: data.id.present ? data.id.value : this.id,
      priceListId: data.priceListId.present
          ? data.priceListId.value
          : this.priceListId,
      productId: data.productId.present ? data.productId.value : this.productId,
      price: data.price.present ? data.price.value : this.price,
      fetchGeneration: data.fetchGeneration.present
          ? data.fetchGeneration.value
          : this.fetchGeneration,
    );
  }

  @override
  String toString() {
    return (StringBuffer('PriceRow(')
          ..write('id: $id, ')
          ..write('priceListId: $priceListId, ')
          ..write('productId: $productId, ')
          ..write('price: $price, ')
          ..write('fetchGeneration: $fetchGeneration')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode =>
      Object.hash(id, priceListId, productId, price, fetchGeneration);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is PriceRow &&
          other.id == this.id &&
          other.priceListId == this.priceListId &&
          other.productId == this.productId &&
          other.price == this.price &&
          other.fetchGeneration == this.fetchGeneration);
}

class PricesCompanion extends UpdateCompanion<PriceRow> {
  final Value<String> id;
  final Value<String> priceListId;
  final Value<String> productId;
  final Value<String> price;
  final Value<int?> fetchGeneration;
  final Value<int> rowid;
  const PricesCompanion({
    this.id = const Value.absent(),
    this.priceListId = const Value.absent(),
    this.productId = const Value.absent(),
    this.price = const Value.absent(),
    this.fetchGeneration = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  PricesCompanion.insert({
    required String id,
    required String priceListId,
    required String productId,
    required String price,
    this.fetchGeneration = const Value.absent(),
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       priceListId = Value(priceListId),
       productId = Value(productId),
       price = Value(price);
  static Insertable<PriceRow> custom({
    Expression<String>? id,
    Expression<String>? priceListId,
    Expression<String>? productId,
    Expression<String>? price,
    Expression<int>? fetchGeneration,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (priceListId != null) 'price_list_id': priceListId,
      if (productId != null) 'product_id': productId,
      if (price != null) 'price': price,
      if (fetchGeneration != null) 'fetch_generation': fetchGeneration,
      if (rowid != null) 'rowid': rowid,
    });
  }

  PricesCompanion copyWith({
    Value<String>? id,
    Value<String>? priceListId,
    Value<String>? productId,
    Value<String>? price,
    Value<int?>? fetchGeneration,
    Value<int>? rowid,
  }) {
    return PricesCompanion(
      id: id ?? this.id,
      priceListId: priceListId ?? this.priceListId,
      productId: productId ?? this.productId,
      price: price ?? this.price,
      fetchGeneration: fetchGeneration ?? this.fetchGeneration,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (priceListId.present) {
      map['price_list_id'] = Variable<String>(priceListId.value);
    }
    if (productId.present) {
      map['product_id'] = Variable<String>(productId.value);
    }
    if (price.present) {
      map['price'] = Variable<String>(price.value);
    }
    if (fetchGeneration.present) {
      map['fetch_generation'] = Variable<int>(fetchGeneration.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('PricesCompanion(')
          ..write('id: $id, ')
          ..write('priceListId: $priceListId, ')
          ..write('productId: $productId, ')
          ..write('price: $price, ')
          ..write('fetchGeneration: $fetchGeneration, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $WarehousesTable extends Warehouses
    with TableInfo<$WarehousesTable, WarehouseRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $WarehousesTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _nameMeta = const VerificationMeta('name');
  @override
  late final GeneratedColumn<String> name = GeneratedColumn<String>(
    'name',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _fetchGenerationMeta = const VerificationMeta(
    'fetchGeneration',
  );
  @override
  late final GeneratedColumn<int> fetchGeneration = GeneratedColumn<int>(
    'fetch_generation',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  @override
  List<GeneratedColumn> get $columns => [id, name, fetchGeneration];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'warehouses';
  @override
  VerificationContext validateIntegrity(
    Insertable<WarehouseRow> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('name')) {
      context.handle(
        _nameMeta,
        name.isAcceptableOrUnknown(data['name']!, _nameMeta),
      );
    } else if (isInserting) {
      context.missing(_nameMeta);
    }
    if (data.containsKey('fetch_generation')) {
      context.handle(
        _fetchGenerationMeta,
        fetchGeneration.isAcceptableOrUnknown(
          data['fetch_generation']!,
          _fetchGenerationMeta,
        ),
      );
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  WarehouseRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return WarehouseRow(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      name: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}name'],
      )!,
      fetchGeneration: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}fetch_generation'],
      ),
    );
  }

  @override
  $WarehousesTable createAlias(String alias) {
    return $WarehousesTable(attachedDatabase, alias);
  }
}

class WarehouseRow extends DataClass implements Insertable<WarehouseRow> {
  final String id;
  final String name;
  final int? fetchGeneration;
  const WarehouseRow({
    required this.id,
    required this.name,
    this.fetchGeneration,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['name'] = Variable<String>(name);
    if (!nullToAbsent || fetchGeneration != null) {
      map['fetch_generation'] = Variable<int>(fetchGeneration);
    }
    return map;
  }

  WarehousesCompanion toCompanion(bool nullToAbsent) {
    return WarehousesCompanion(
      id: Value(id),
      name: Value(name),
      fetchGeneration: fetchGeneration == null && nullToAbsent
          ? const Value.absent()
          : Value(fetchGeneration),
    );
  }

  factory WarehouseRow.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return WarehouseRow(
      id: serializer.fromJson<String>(json['id']),
      name: serializer.fromJson<String>(json['name']),
      fetchGeneration: serializer.fromJson<int?>(json['fetchGeneration']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'name': serializer.toJson<String>(name),
      'fetchGeneration': serializer.toJson<int?>(fetchGeneration),
    };
  }

  WarehouseRow copyWith({
    String? id,
    String? name,
    Value<int?> fetchGeneration = const Value.absent(),
  }) => WarehouseRow(
    id: id ?? this.id,
    name: name ?? this.name,
    fetchGeneration: fetchGeneration.present
        ? fetchGeneration.value
        : this.fetchGeneration,
  );
  WarehouseRow copyWithCompanion(WarehousesCompanion data) {
    return WarehouseRow(
      id: data.id.present ? data.id.value : this.id,
      name: data.name.present ? data.name.value : this.name,
      fetchGeneration: data.fetchGeneration.present
          ? data.fetchGeneration.value
          : this.fetchGeneration,
    );
  }

  @override
  String toString() {
    return (StringBuffer('WarehouseRow(')
          ..write('id: $id, ')
          ..write('name: $name, ')
          ..write('fetchGeneration: $fetchGeneration')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(id, name, fetchGeneration);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is WarehouseRow &&
          other.id == this.id &&
          other.name == this.name &&
          other.fetchGeneration == this.fetchGeneration);
}

class WarehousesCompanion extends UpdateCompanion<WarehouseRow> {
  final Value<String> id;
  final Value<String> name;
  final Value<int?> fetchGeneration;
  final Value<int> rowid;
  const WarehousesCompanion({
    this.id = const Value.absent(),
    this.name = const Value.absent(),
    this.fetchGeneration = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  WarehousesCompanion.insert({
    required String id,
    required String name,
    this.fetchGeneration = const Value.absent(),
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       name = Value(name);
  static Insertable<WarehouseRow> custom({
    Expression<String>? id,
    Expression<String>? name,
    Expression<int>? fetchGeneration,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (name != null) 'name': name,
      if (fetchGeneration != null) 'fetch_generation': fetchGeneration,
      if (rowid != null) 'rowid': rowid,
    });
  }

  WarehousesCompanion copyWith({
    Value<String>? id,
    Value<String>? name,
    Value<int?>? fetchGeneration,
    Value<int>? rowid,
  }) {
    return WarehousesCompanion(
      id: id ?? this.id,
      name: name ?? this.name,
      fetchGeneration: fetchGeneration ?? this.fetchGeneration,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (name.present) {
      map['name'] = Variable<String>(name.value);
    }
    if (fetchGeneration.present) {
      map['fetch_generation'] = Variable<int>(fetchGeneration.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('WarehousesCompanion(')
          ..write('id: $id, ')
          ..write('name: $name, ')
          ..write('fetchGeneration: $fetchGeneration, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $StockTable extends Stock with TableInfo<$StockTable, StockRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $StockTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _warehouseIdMeta = const VerificationMeta(
    'warehouseId',
  );
  @override
  late final GeneratedColumn<String> warehouseId = GeneratedColumn<String>(
    'warehouse_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _productIdMeta = const VerificationMeta(
    'productId',
  );
  @override
  late final GeneratedColumn<String> productId = GeneratedColumn<String>(
    'product_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _quantityMeta = const VerificationMeta(
    'quantity',
  );
  @override
  late final GeneratedColumn<int> quantity = GeneratedColumn<int>(
    'quantity',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _updatedAtMeta = const VerificationMeta(
    'updatedAt',
  );
  @override
  late final GeneratedColumn<DateTime> updatedAt = GeneratedColumn<DateTime>(
    'updated_at',
    aliasedName,
    false,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _fetchGenerationMeta = const VerificationMeta(
    'fetchGeneration',
  );
  @override
  late final GeneratedColumn<int> fetchGeneration = GeneratedColumn<int>(
    'fetch_generation',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    warehouseId,
    productId,
    quantity,
    updatedAt,
    fetchGeneration,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'stock';
  @override
  VerificationContext validateIntegrity(
    Insertable<StockRow> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('warehouse_id')) {
      context.handle(
        _warehouseIdMeta,
        warehouseId.isAcceptableOrUnknown(
          data['warehouse_id']!,
          _warehouseIdMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_warehouseIdMeta);
    }
    if (data.containsKey('product_id')) {
      context.handle(
        _productIdMeta,
        productId.isAcceptableOrUnknown(data['product_id']!, _productIdMeta),
      );
    } else if (isInserting) {
      context.missing(_productIdMeta);
    }
    if (data.containsKey('quantity')) {
      context.handle(
        _quantityMeta,
        quantity.isAcceptableOrUnknown(data['quantity']!, _quantityMeta),
      );
    } else if (isInserting) {
      context.missing(_quantityMeta);
    }
    if (data.containsKey('updated_at')) {
      context.handle(
        _updatedAtMeta,
        updatedAt.isAcceptableOrUnknown(data['updated_at']!, _updatedAtMeta),
      );
    } else if (isInserting) {
      context.missing(_updatedAtMeta);
    }
    if (data.containsKey('fetch_generation')) {
      context.handle(
        _fetchGenerationMeta,
        fetchGeneration.isAcceptableOrUnknown(
          data['fetch_generation']!,
          _fetchGenerationMeta,
        ),
      );
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  StockRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return StockRow(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      warehouseId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}warehouse_id'],
      )!,
      productId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}product_id'],
      )!,
      quantity: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}quantity'],
      )!,
      updatedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}updated_at'],
      )!,
      fetchGeneration: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}fetch_generation'],
      ),
    );
  }

  @override
  $StockTable createAlias(String alias) {
    return $StockTable(attachedDatabase, alias);
  }
}

class StockRow extends DataClass implements Insertable<StockRow> {
  final String id;
  final String warehouseId;
  final String productId;
  final int quantity;
  final DateTime updatedAt;
  final int? fetchGeneration;
  const StockRow({
    required this.id,
    required this.warehouseId,
    required this.productId,
    required this.quantity,
    required this.updatedAt,
    this.fetchGeneration,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['warehouse_id'] = Variable<String>(warehouseId);
    map['product_id'] = Variable<String>(productId);
    map['quantity'] = Variable<int>(quantity);
    map['updated_at'] = Variable<DateTime>(updatedAt);
    if (!nullToAbsent || fetchGeneration != null) {
      map['fetch_generation'] = Variable<int>(fetchGeneration);
    }
    return map;
  }

  StockCompanion toCompanion(bool nullToAbsent) {
    return StockCompanion(
      id: Value(id),
      warehouseId: Value(warehouseId),
      productId: Value(productId),
      quantity: Value(quantity),
      updatedAt: Value(updatedAt),
      fetchGeneration: fetchGeneration == null && nullToAbsent
          ? const Value.absent()
          : Value(fetchGeneration),
    );
  }

  factory StockRow.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return StockRow(
      id: serializer.fromJson<String>(json['id']),
      warehouseId: serializer.fromJson<String>(json['warehouseId']),
      productId: serializer.fromJson<String>(json['productId']),
      quantity: serializer.fromJson<int>(json['quantity']),
      updatedAt: serializer.fromJson<DateTime>(json['updatedAt']),
      fetchGeneration: serializer.fromJson<int?>(json['fetchGeneration']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'warehouseId': serializer.toJson<String>(warehouseId),
      'productId': serializer.toJson<String>(productId),
      'quantity': serializer.toJson<int>(quantity),
      'updatedAt': serializer.toJson<DateTime>(updatedAt),
      'fetchGeneration': serializer.toJson<int?>(fetchGeneration),
    };
  }

  StockRow copyWith({
    String? id,
    String? warehouseId,
    String? productId,
    int? quantity,
    DateTime? updatedAt,
    Value<int?> fetchGeneration = const Value.absent(),
  }) => StockRow(
    id: id ?? this.id,
    warehouseId: warehouseId ?? this.warehouseId,
    productId: productId ?? this.productId,
    quantity: quantity ?? this.quantity,
    updatedAt: updatedAt ?? this.updatedAt,
    fetchGeneration: fetchGeneration.present
        ? fetchGeneration.value
        : this.fetchGeneration,
  );
  StockRow copyWithCompanion(StockCompanion data) {
    return StockRow(
      id: data.id.present ? data.id.value : this.id,
      warehouseId: data.warehouseId.present
          ? data.warehouseId.value
          : this.warehouseId,
      productId: data.productId.present ? data.productId.value : this.productId,
      quantity: data.quantity.present ? data.quantity.value : this.quantity,
      updatedAt: data.updatedAt.present ? data.updatedAt.value : this.updatedAt,
      fetchGeneration: data.fetchGeneration.present
          ? data.fetchGeneration.value
          : this.fetchGeneration,
    );
  }

  @override
  String toString() {
    return (StringBuffer('StockRow(')
          ..write('id: $id, ')
          ..write('warehouseId: $warehouseId, ')
          ..write('productId: $productId, ')
          ..write('quantity: $quantity, ')
          ..write('updatedAt: $updatedAt, ')
          ..write('fetchGeneration: $fetchGeneration')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    id,
    warehouseId,
    productId,
    quantity,
    updatedAt,
    fetchGeneration,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is StockRow &&
          other.id == this.id &&
          other.warehouseId == this.warehouseId &&
          other.productId == this.productId &&
          other.quantity == this.quantity &&
          other.updatedAt == this.updatedAt &&
          other.fetchGeneration == this.fetchGeneration);
}

class StockCompanion extends UpdateCompanion<StockRow> {
  final Value<String> id;
  final Value<String> warehouseId;
  final Value<String> productId;
  final Value<int> quantity;
  final Value<DateTime> updatedAt;
  final Value<int?> fetchGeneration;
  final Value<int> rowid;
  const StockCompanion({
    this.id = const Value.absent(),
    this.warehouseId = const Value.absent(),
    this.productId = const Value.absent(),
    this.quantity = const Value.absent(),
    this.updatedAt = const Value.absent(),
    this.fetchGeneration = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  StockCompanion.insert({
    required String id,
    required String warehouseId,
    required String productId,
    required int quantity,
    required DateTime updatedAt,
    this.fetchGeneration = const Value.absent(),
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       warehouseId = Value(warehouseId),
       productId = Value(productId),
       quantity = Value(quantity),
       updatedAt = Value(updatedAt);
  static Insertable<StockRow> custom({
    Expression<String>? id,
    Expression<String>? warehouseId,
    Expression<String>? productId,
    Expression<int>? quantity,
    Expression<DateTime>? updatedAt,
    Expression<int>? fetchGeneration,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (warehouseId != null) 'warehouse_id': warehouseId,
      if (productId != null) 'product_id': productId,
      if (quantity != null) 'quantity': quantity,
      if (updatedAt != null) 'updated_at': updatedAt,
      if (fetchGeneration != null) 'fetch_generation': fetchGeneration,
      if (rowid != null) 'rowid': rowid,
    });
  }

  StockCompanion copyWith({
    Value<String>? id,
    Value<String>? warehouseId,
    Value<String>? productId,
    Value<int>? quantity,
    Value<DateTime>? updatedAt,
    Value<int?>? fetchGeneration,
    Value<int>? rowid,
  }) {
    return StockCompanion(
      id: id ?? this.id,
      warehouseId: warehouseId ?? this.warehouseId,
      productId: productId ?? this.productId,
      quantity: quantity ?? this.quantity,
      updatedAt: updatedAt ?? this.updatedAt,
      fetchGeneration: fetchGeneration ?? this.fetchGeneration,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (warehouseId.present) {
      map['warehouse_id'] = Variable<String>(warehouseId.value);
    }
    if (productId.present) {
      map['product_id'] = Variable<String>(productId.value);
    }
    if (quantity.present) {
      map['quantity'] = Variable<int>(quantity.value);
    }
    if (updatedAt.present) {
      map['updated_at'] = Variable<DateTime>(updatedAt.value);
    }
    if (fetchGeneration.present) {
      map['fetch_generation'] = Variable<int>(fetchGeneration.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('StockCompanion(')
          ..write('id: $id, ')
          ..write('warehouseId: $warehouseId, ')
          ..write('productId: $productId, ')
          ..write('quantity: $quantity, ')
          ..write('updatedAt: $updatedAt, ')
          ..write('fetchGeneration: $fetchGeneration, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $OutletOrderDataTable extends OutletOrderData
    with TableInfo<$OutletOrderDataTable, OutletOrderDataRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $OutletOrderDataTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _outletIdMeta = const VerificationMeta(
    'outletId',
  );
  @override
  late final GeneratedColumn<String> outletId = GeneratedColumn<String>(
    'outlet_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _contractsMeta = const VerificationMeta(
    'contracts',
  );
  @override
  late final GeneratedColumn<String> contracts = GeneratedColumn<String>(
    'contracts',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _promosMeta = const VerificationMeta('promos');
  @override
  late final GeneratedColumn<String> promos = GeneratedColumn<String>(
    'promos',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _closedDaysMeta = const VerificationMeta(
    'closedDays',
  );
  @override
  late final GeneratedColumn<String> closedDays = GeneratedColumn<String>(
    'closed_days',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _lastContractIdMeta = const VerificationMeta(
    'lastContractId',
  );
  @override
  late final GeneratedColumn<String> lastContractId = GeneratedColumn<String>(
    'last_contract_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _lastWarehouseIdMeta = const VerificationMeta(
    'lastWarehouseId',
  );
  @override
  late final GeneratedColumn<String> lastWarehouseId = GeneratedColumn<String>(
    'last_warehouse_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _fetchGenerationMeta = const VerificationMeta(
    'fetchGeneration',
  );
  @override
  late final GeneratedColumn<int> fetchGeneration = GeneratedColumn<int>(
    'fetch_generation',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  @override
  List<GeneratedColumn> get $columns => [
    outletId,
    contracts,
    promos,
    closedDays,
    lastContractId,
    lastWarehouseId,
    fetchGeneration,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'outlet_order_data';
  @override
  VerificationContext validateIntegrity(
    Insertable<OutletOrderDataRow> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('outlet_id')) {
      context.handle(
        _outletIdMeta,
        outletId.isAcceptableOrUnknown(data['outlet_id']!, _outletIdMeta),
      );
    } else if (isInserting) {
      context.missing(_outletIdMeta);
    }
    if (data.containsKey('contracts')) {
      context.handle(
        _contractsMeta,
        contracts.isAcceptableOrUnknown(data['contracts']!, _contractsMeta),
      );
    } else if (isInserting) {
      context.missing(_contractsMeta);
    }
    if (data.containsKey('promos')) {
      context.handle(
        _promosMeta,
        promos.isAcceptableOrUnknown(data['promos']!, _promosMeta),
      );
    } else if (isInserting) {
      context.missing(_promosMeta);
    }
    if (data.containsKey('closed_days')) {
      context.handle(
        _closedDaysMeta,
        closedDays.isAcceptableOrUnknown(data['closed_days']!, _closedDaysMeta),
      );
    } else if (isInserting) {
      context.missing(_closedDaysMeta);
    }
    if (data.containsKey('last_contract_id')) {
      context.handle(
        _lastContractIdMeta,
        lastContractId.isAcceptableOrUnknown(
          data['last_contract_id']!,
          _lastContractIdMeta,
        ),
      );
    }
    if (data.containsKey('last_warehouse_id')) {
      context.handle(
        _lastWarehouseIdMeta,
        lastWarehouseId.isAcceptableOrUnknown(
          data['last_warehouse_id']!,
          _lastWarehouseIdMeta,
        ),
      );
    }
    if (data.containsKey('fetch_generation')) {
      context.handle(
        _fetchGenerationMeta,
        fetchGeneration.isAcceptableOrUnknown(
          data['fetch_generation']!,
          _fetchGenerationMeta,
        ),
      );
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {outletId};
  @override
  OutletOrderDataRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return OutletOrderDataRow(
      outletId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}outlet_id'],
      )!,
      contracts: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}contracts'],
      )!,
      promos: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}promos'],
      )!,
      closedDays: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}closed_days'],
      )!,
      lastContractId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}last_contract_id'],
      ),
      lastWarehouseId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}last_warehouse_id'],
      ),
      fetchGeneration: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}fetch_generation'],
      ),
    );
  }

  @override
  $OutletOrderDataTable createAlias(String alias) {
    return $OutletOrderDataTable(attachedDatabase, alias);
  }
}

class OutletOrderDataRow extends DataClass
    implements Insertable<OutletOrderDataRow> {
  final String outletId;

  /// Contracts of the outlet, inactive ones too, JSON array of `SyncContract` in the order of the
  /// picker.
  final String contracts;

  /// Promotions of the outlet ending yesterday of the project or later, JSON array of `SyncPromo`.
  final String promos;

  /// Closed days of the outlet from yesterday on, JSON array of `YYYY-MM-DD`.
  final String closedDays;

  /// Contract and warehouse of the user's last order at the outlet (spec B2): the prefill of
  /// «Details» (spec §7.1).
  final String? lastContractId;
  final String? lastWarehouseId;
  final int? fetchGeneration;
  const OutletOrderDataRow({
    required this.outletId,
    required this.contracts,
    required this.promos,
    required this.closedDays,
    this.lastContractId,
    this.lastWarehouseId,
    this.fetchGeneration,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['outlet_id'] = Variable<String>(outletId);
    map['contracts'] = Variable<String>(contracts);
    map['promos'] = Variable<String>(promos);
    map['closed_days'] = Variable<String>(closedDays);
    if (!nullToAbsent || lastContractId != null) {
      map['last_contract_id'] = Variable<String>(lastContractId);
    }
    if (!nullToAbsent || lastWarehouseId != null) {
      map['last_warehouse_id'] = Variable<String>(lastWarehouseId);
    }
    if (!nullToAbsent || fetchGeneration != null) {
      map['fetch_generation'] = Variable<int>(fetchGeneration);
    }
    return map;
  }

  OutletOrderDataCompanion toCompanion(bool nullToAbsent) {
    return OutletOrderDataCompanion(
      outletId: Value(outletId),
      contracts: Value(contracts),
      promos: Value(promos),
      closedDays: Value(closedDays),
      lastContractId: lastContractId == null && nullToAbsent
          ? const Value.absent()
          : Value(lastContractId),
      lastWarehouseId: lastWarehouseId == null && nullToAbsent
          ? const Value.absent()
          : Value(lastWarehouseId),
      fetchGeneration: fetchGeneration == null && nullToAbsent
          ? const Value.absent()
          : Value(fetchGeneration),
    );
  }

  factory OutletOrderDataRow.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return OutletOrderDataRow(
      outletId: serializer.fromJson<String>(json['outletId']),
      contracts: serializer.fromJson<String>(json['contracts']),
      promos: serializer.fromJson<String>(json['promos']),
      closedDays: serializer.fromJson<String>(json['closedDays']),
      lastContractId: serializer.fromJson<String?>(json['lastContractId']),
      lastWarehouseId: serializer.fromJson<String?>(json['lastWarehouseId']),
      fetchGeneration: serializer.fromJson<int?>(json['fetchGeneration']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'outletId': serializer.toJson<String>(outletId),
      'contracts': serializer.toJson<String>(contracts),
      'promos': serializer.toJson<String>(promos),
      'closedDays': serializer.toJson<String>(closedDays),
      'lastContractId': serializer.toJson<String?>(lastContractId),
      'lastWarehouseId': serializer.toJson<String?>(lastWarehouseId),
      'fetchGeneration': serializer.toJson<int?>(fetchGeneration),
    };
  }

  OutletOrderDataRow copyWith({
    String? outletId,
    String? contracts,
    String? promos,
    String? closedDays,
    Value<String?> lastContractId = const Value.absent(),
    Value<String?> lastWarehouseId = const Value.absent(),
    Value<int?> fetchGeneration = const Value.absent(),
  }) => OutletOrderDataRow(
    outletId: outletId ?? this.outletId,
    contracts: contracts ?? this.contracts,
    promos: promos ?? this.promos,
    closedDays: closedDays ?? this.closedDays,
    lastContractId: lastContractId.present
        ? lastContractId.value
        : this.lastContractId,
    lastWarehouseId: lastWarehouseId.present
        ? lastWarehouseId.value
        : this.lastWarehouseId,
    fetchGeneration: fetchGeneration.present
        ? fetchGeneration.value
        : this.fetchGeneration,
  );
  OutletOrderDataRow copyWithCompanion(OutletOrderDataCompanion data) {
    return OutletOrderDataRow(
      outletId: data.outletId.present ? data.outletId.value : this.outletId,
      contracts: data.contracts.present ? data.contracts.value : this.contracts,
      promos: data.promos.present ? data.promos.value : this.promos,
      closedDays: data.closedDays.present
          ? data.closedDays.value
          : this.closedDays,
      lastContractId: data.lastContractId.present
          ? data.lastContractId.value
          : this.lastContractId,
      lastWarehouseId: data.lastWarehouseId.present
          ? data.lastWarehouseId.value
          : this.lastWarehouseId,
      fetchGeneration: data.fetchGeneration.present
          ? data.fetchGeneration.value
          : this.fetchGeneration,
    );
  }

  @override
  String toString() {
    return (StringBuffer('OutletOrderDataRow(')
          ..write('outletId: $outletId, ')
          ..write('contracts: $contracts, ')
          ..write('promos: $promos, ')
          ..write('closedDays: $closedDays, ')
          ..write('lastContractId: $lastContractId, ')
          ..write('lastWarehouseId: $lastWarehouseId, ')
          ..write('fetchGeneration: $fetchGeneration')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    outletId,
    contracts,
    promos,
    closedDays,
    lastContractId,
    lastWarehouseId,
    fetchGeneration,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is OutletOrderDataRow &&
          other.outletId == this.outletId &&
          other.contracts == this.contracts &&
          other.promos == this.promos &&
          other.closedDays == this.closedDays &&
          other.lastContractId == this.lastContractId &&
          other.lastWarehouseId == this.lastWarehouseId &&
          other.fetchGeneration == this.fetchGeneration);
}

class OutletOrderDataCompanion extends UpdateCompanion<OutletOrderDataRow> {
  final Value<String> outletId;
  final Value<String> contracts;
  final Value<String> promos;
  final Value<String> closedDays;
  final Value<String?> lastContractId;
  final Value<String?> lastWarehouseId;
  final Value<int?> fetchGeneration;
  final Value<int> rowid;
  const OutletOrderDataCompanion({
    this.outletId = const Value.absent(),
    this.contracts = const Value.absent(),
    this.promos = const Value.absent(),
    this.closedDays = const Value.absent(),
    this.lastContractId = const Value.absent(),
    this.lastWarehouseId = const Value.absent(),
    this.fetchGeneration = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  OutletOrderDataCompanion.insert({
    required String outletId,
    required String contracts,
    required String promos,
    required String closedDays,
    this.lastContractId = const Value.absent(),
    this.lastWarehouseId = const Value.absent(),
    this.fetchGeneration = const Value.absent(),
    this.rowid = const Value.absent(),
  }) : outletId = Value(outletId),
       contracts = Value(contracts),
       promos = Value(promos),
       closedDays = Value(closedDays);
  static Insertable<OutletOrderDataRow> custom({
    Expression<String>? outletId,
    Expression<String>? contracts,
    Expression<String>? promos,
    Expression<String>? closedDays,
    Expression<String>? lastContractId,
    Expression<String>? lastWarehouseId,
    Expression<int>? fetchGeneration,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (outletId != null) 'outlet_id': outletId,
      if (contracts != null) 'contracts': contracts,
      if (promos != null) 'promos': promos,
      if (closedDays != null) 'closed_days': closedDays,
      if (lastContractId != null) 'last_contract_id': lastContractId,
      if (lastWarehouseId != null) 'last_warehouse_id': lastWarehouseId,
      if (fetchGeneration != null) 'fetch_generation': fetchGeneration,
      if (rowid != null) 'rowid': rowid,
    });
  }

  OutletOrderDataCompanion copyWith({
    Value<String>? outletId,
    Value<String>? contracts,
    Value<String>? promos,
    Value<String>? closedDays,
    Value<String?>? lastContractId,
    Value<String?>? lastWarehouseId,
    Value<int?>? fetchGeneration,
    Value<int>? rowid,
  }) {
    return OutletOrderDataCompanion(
      outletId: outletId ?? this.outletId,
      contracts: contracts ?? this.contracts,
      promos: promos ?? this.promos,
      closedDays: closedDays ?? this.closedDays,
      lastContractId: lastContractId ?? this.lastContractId,
      lastWarehouseId: lastWarehouseId ?? this.lastWarehouseId,
      fetchGeneration: fetchGeneration ?? this.fetchGeneration,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (outletId.present) {
      map['outlet_id'] = Variable<String>(outletId.value);
    }
    if (contracts.present) {
      map['contracts'] = Variable<String>(contracts.value);
    }
    if (promos.present) {
      map['promos'] = Variable<String>(promos.value);
    }
    if (closedDays.present) {
      map['closed_days'] = Variable<String>(closedDays.value);
    }
    if (lastContractId.present) {
      map['last_contract_id'] = Variable<String>(lastContractId.value);
    }
    if (lastWarehouseId.present) {
      map['last_warehouse_id'] = Variable<String>(lastWarehouseId.value);
    }
    if (fetchGeneration.present) {
      map['fetch_generation'] = Variable<int>(fetchGeneration.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('OutletOrderDataCompanion(')
          ..write('outletId: $outletId, ')
          ..write('contracts: $contracts, ')
          ..write('promos: $promos, ')
          ..write('closedDays: $closedDays, ')
          ..write('lastContractId: $lastContractId, ')
          ..write('lastWarehouseId: $lastWarehouseId, ')
          ..write('fetchGeneration: $fetchGeneration, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $OrdersTable extends Orders with TableInfo<$OrdersTable, OrderRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $OrdersTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _numberMeta = const VerificationMeta('number');
  @override
  late final GeneratedColumn<int> number = GeneratedColumn<int>(
    'number',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _outletIdMeta = const VerificationMeta(
    'outletId',
  );
  @override
  late final GeneratedColumn<String> outletId = GeneratedColumn<String>(
    'outlet_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _visitIdMeta = const VerificationMeta(
    'visitId',
  );
  @override
  late final GeneratedColumn<String> visitId = GeneratedColumn<String>(
    'visit_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _acceptedAtMeta = const VerificationMeta(
    'acceptedAt',
  );
  @override
  late final GeneratedColumn<DateTime> acceptedAt = GeneratedColumn<DateTime>(
    'accepted_at',
    aliasedName,
    false,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _recordMeta = const VerificationMeta('record');
  @override
  late final GeneratedColumn<String> record = GeneratedColumn<String>(
    'record',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _fetchGenerationMeta = const VerificationMeta(
    'fetchGeneration',
  );
  @override
  late final GeneratedColumn<int> fetchGeneration = GeneratedColumn<int>(
    'fetch_generation',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    number,
    outletId,
    visitId,
    acceptedAt,
    record,
    fetchGeneration,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'orders';
  @override
  VerificationContext validateIntegrity(
    Insertable<OrderRow> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('number')) {
      context.handle(
        _numberMeta,
        number.isAcceptableOrUnknown(data['number']!, _numberMeta),
      );
    } else if (isInserting) {
      context.missing(_numberMeta);
    }
    if (data.containsKey('outlet_id')) {
      context.handle(
        _outletIdMeta,
        outletId.isAcceptableOrUnknown(data['outlet_id']!, _outletIdMeta),
      );
    } else if (isInserting) {
      context.missing(_outletIdMeta);
    }
    if (data.containsKey('visit_id')) {
      context.handle(
        _visitIdMeta,
        visitId.isAcceptableOrUnknown(data['visit_id']!, _visitIdMeta),
      );
    }
    if (data.containsKey('accepted_at')) {
      context.handle(
        _acceptedAtMeta,
        acceptedAt.isAcceptableOrUnknown(data['accepted_at']!, _acceptedAtMeta),
      );
    } else if (isInserting) {
      context.missing(_acceptedAtMeta);
    }
    if (data.containsKey('record')) {
      context.handle(
        _recordMeta,
        record.isAcceptableOrUnknown(data['record']!, _recordMeta),
      );
    } else if (isInserting) {
      context.missing(_recordMeta);
    }
    if (data.containsKey('fetch_generation')) {
      context.handle(
        _fetchGenerationMeta,
        fetchGeneration.isAcceptableOrUnknown(
          data['fetch_generation']!,
          _fetchGenerationMeta,
        ),
      );
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  OrderRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return OrderRow(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      number: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}number'],
      )!,
      outletId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}outlet_id'],
      )!,
      visitId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}visit_id'],
      ),
      acceptedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}accepted_at'],
      )!,
      record: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}record'],
      )!,
      fetchGeneration: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}fetch_generation'],
      ),
    );
  }

  @override
  $OrdersTable createAlias(String alias) {
    return $OrdersTable(attachedDatabase, alias);
  }
}

class OrderRow extends DataClass implements Insertable<OrderRow> {
  final String id;
  final int number;
  final String outletId;

  /// The visit the order was made in, if any (RFC-7 «Отличия от спеки»).
  final String? visitId;
  final DateTime acceptedAt;

  /// The record as the server sent it, JSON of `SyncOrder` (the generated model reads it).
  final String record;
  final int? fetchGeneration;
  const OrderRow({
    required this.id,
    required this.number,
    required this.outletId,
    this.visitId,
    required this.acceptedAt,
    required this.record,
    this.fetchGeneration,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['number'] = Variable<int>(number);
    map['outlet_id'] = Variable<String>(outletId);
    if (!nullToAbsent || visitId != null) {
      map['visit_id'] = Variable<String>(visitId);
    }
    map['accepted_at'] = Variable<DateTime>(acceptedAt);
    map['record'] = Variable<String>(record);
    if (!nullToAbsent || fetchGeneration != null) {
      map['fetch_generation'] = Variable<int>(fetchGeneration);
    }
    return map;
  }

  OrdersCompanion toCompanion(bool nullToAbsent) {
    return OrdersCompanion(
      id: Value(id),
      number: Value(number),
      outletId: Value(outletId),
      visitId: visitId == null && nullToAbsent
          ? const Value.absent()
          : Value(visitId),
      acceptedAt: Value(acceptedAt),
      record: Value(record),
      fetchGeneration: fetchGeneration == null && nullToAbsent
          ? const Value.absent()
          : Value(fetchGeneration),
    );
  }

  factory OrderRow.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return OrderRow(
      id: serializer.fromJson<String>(json['id']),
      number: serializer.fromJson<int>(json['number']),
      outletId: serializer.fromJson<String>(json['outletId']),
      visitId: serializer.fromJson<String?>(json['visitId']),
      acceptedAt: serializer.fromJson<DateTime>(json['acceptedAt']),
      record: serializer.fromJson<String>(json['record']),
      fetchGeneration: serializer.fromJson<int?>(json['fetchGeneration']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'number': serializer.toJson<int>(number),
      'outletId': serializer.toJson<String>(outletId),
      'visitId': serializer.toJson<String?>(visitId),
      'acceptedAt': serializer.toJson<DateTime>(acceptedAt),
      'record': serializer.toJson<String>(record),
      'fetchGeneration': serializer.toJson<int?>(fetchGeneration),
    };
  }

  OrderRow copyWith({
    String? id,
    int? number,
    String? outletId,
    Value<String?> visitId = const Value.absent(),
    DateTime? acceptedAt,
    String? record,
    Value<int?> fetchGeneration = const Value.absent(),
  }) => OrderRow(
    id: id ?? this.id,
    number: number ?? this.number,
    outletId: outletId ?? this.outletId,
    visitId: visitId.present ? visitId.value : this.visitId,
    acceptedAt: acceptedAt ?? this.acceptedAt,
    record: record ?? this.record,
    fetchGeneration: fetchGeneration.present
        ? fetchGeneration.value
        : this.fetchGeneration,
  );
  OrderRow copyWithCompanion(OrdersCompanion data) {
    return OrderRow(
      id: data.id.present ? data.id.value : this.id,
      number: data.number.present ? data.number.value : this.number,
      outletId: data.outletId.present ? data.outletId.value : this.outletId,
      visitId: data.visitId.present ? data.visitId.value : this.visitId,
      acceptedAt: data.acceptedAt.present
          ? data.acceptedAt.value
          : this.acceptedAt,
      record: data.record.present ? data.record.value : this.record,
      fetchGeneration: data.fetchGeneration.present
          ? data.fetchGeneration.value
          : this.fetchGeneration,
    );
  }

  @override
  String toString() {
    return (StringBuffer('OrderRow(')
          ..write('id: $id, ')
          ..write('number: $number, ')
          ..write('outletId: $outletId, ')
          ..write('visitId: $visitId, ')
          ..write('acceptedAt: $acceptedAt, ')
          ..write('record: $record, ')
          ..write('fetchGeneration: $fetchGeneration')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    id,
    number,
    outletId,
    visitId,
    acceptedAt,
    record,
    fetchGeneration,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is OrderRow &&
          other.id == this.id &&
          other.number == this.number &&
          other.outletId == this.outletId &&
          other.visitId == this.visitId &&
          other.acceptedAt == this.acceptedAt &&
          other.record == this.record &&
          other.fetchGeneration == this.fetchGeneration);
}

class OrdersCompanion extends UpdateCompanion<OrderRow> {
  final Value<String> id;
  final Value<int> number;
  final Value<String> outletId;
  final Value<String?> visitId;
  final Value<DateTime> acceptedAt;
  final Value<String> record;
  final Value<int?> fetchGeneration;
  final Value<int> rowid;
  const OrdersCompanion({
    this.id = const Value.absent(),
    this.number = const Value.absent(),
    this.outletId = const Value.absent(),
    this.visitId = const Value.absent(),
    this.acceptedAt = const Value.absent(),
    this.record = const Value.absent(),
    this.fetchGeneration = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  OrdersCompanion.insert({
    required String id,
    required int number,
    required String outletId,
    this.visitId = const Value.absent(),
    required DateTime acceptedAt,
    required String record,
    this.fetchGeneration = const Value.absent(),
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       number = Value(number),
       outletId = Value(outletId),
       acceptedAt = Value(acceptedAt),
       record = Value(record);
  static Insertable<OrderRow> custom({
    Expression<String>? id,
    Expression<int>? number,
    Expression<String>? outletId,
    Expression<String>? visitId,
    Expression<DateTime>? acceptedAt,
    Expression<String>? record,
    Expression<int>? fetchGeneration,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (number != null) 'number': number,
      if (outletId != null) 'outlet_id': outletId,
      if (visitId != null) 'visit_id': visitId,
      if (acceptedAt != null) 'accepted_at': acceptedAt,
      if (record != null) 'record': record,
      if (fetchGeneration != null) 'fetch_generation': fetchGeneration,
      if (rowid != null) 'rowid': rowid,
    });
  }

  OrdersCompanion copyWith({
    Value<String>? id,
    Value<int>? number,
    Value<String>? outletId,
    Value<String?>? visitId,
    Value<DateTime>? acceptedAt,
    Value<String>? record,
    Value<int?>? fetchGeneration,
    Value<int>? rowid,
  }) {
    return OrdersCompanion(
      id: id ?? this.id,
      number: number ?? this.number,
      outletId: outletId ?? this.outletId,
      visitId: visitId ?? this.visitId,
      acceptedAt: acceptedAt ?? this.acceptedAt,
      record: record ?? this.record,
      fetchGeneration: fetchGeneration ?? this.fetchGeneration,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (number.present) {
      map['number'] = Variable<int>(number.value);
    }
    if (outletId.present) {
      map['outlet_id'] = Variable<String>(outletId.value);
    }
    if (visitId.present) {
      map['visit_id'] = Variable<String>(visitId.value);
    }
    if (acceptedAt.present) {
      map['accepted_at'] = Variable<DateTime>(acceptedAt.value);
    }
    if (record.present) {
      map['record'] = Variable<String>(record.value);
    }
    if (fetchGeneration.present) {
      map['fetch_generation'] = Variable<int>(fetchGeneration.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('OrdersCompanion(')
          ..write('id: $id, ')
          ..write('number: $number, ')
          ..write('outletId: $outletId, ')
          ..write('visitId: $visitId, ')
          ..write('acceptedAt: $acceptedAt, ')
          ..write('record: $record, ')
          ..write('fetchGeneration: $fetchGeneration, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $OrderDraftsTable extends OrderDrafts
    with TableInfo<$OrderDraftsTable, OrderDraftRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $OrderDraftsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _userIdMeta = const VerificationMeta('userId');
  @override
  late final GeneratedColumn<String> userId = GeneratedColumn<String>(
    'user_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _outletIdMeta = const VerificationMeta(
    'outletId',
  );
  @override
  late final GeneratedColumn<String> outletId = GeneratedColumn<String>(
    'outlet_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _projectIdMeta = const VerificationMeta(
    'projectId',
  );
  @override
  late final GeneratedColumn<String> projectId = GeneratedColumn<String>(
    'project_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _visitIdMeta = const VerificationMeta(
    'visitId',
  );
  @override
  late final GeneratedColumn<String> visitId = GeneratedColumn<String>(
    'visit_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _contractIdMeta = const VerificationMeta(
    'contractId',
  );
  @override
  late final GeneratedColumn<String> contractId = GeneratedColumn<String>(
    'contract_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _warehouseIdMeta = const VerificationMeta(
    'warehouseId',
  );
  @override
  late final GeneratedColumn<String> warehouseId = GeneratedColumn<String>(
    'warehouse_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _priceListIdMeta = const VerificationMeta(
    'priceListId',
  );
  @override
  late final GeneratedColumn<String> priceListId = GeneratedColumn<String>(
    'price_list_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _deliveryDateMeta = const VerificationMeta(
    'deliveryDate',
  );
  @override
  late final GeneratedColumn<String> deliveryDate = GeneratedColumn<String>(
    'delivery_date',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _deliveryMethodMeta = const VerificationMeta(
    'deliveryMethod',
  );
  @override
  late final GeneratedColumn<String> deliveryMethod = GeneratedColumn<String>(
    'delivery_method',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _discountMeta = const VerificationMeta(
    'discount',
  );
  @override
  late final GeneratedColumn<String> discount = GeneratedColumn<String>(
    'discount',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _promoIdMeta = const VerificationMeta(
    'promoId',
  );
  @override
  late final GeneratedColumn<String> promoId = GeneratedColumn<String>(
    'promo_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _promoParticipationMeta =
      const VerificationMeta('promoParticipation');
  @override
  late final GeneratedColumn<bool> promoParticipation = GeneratedColumn<bool>(
    'promo_participation',
    aliasedName,
    false,
    type: DriftSqlType.bool,
    requiredDuringInsert: false,
    defaultConstraints: GeneratedColumn.constraintIsAlways(
      'CHECK ("promo_participation" IN (0, 1))',
    ),
    defaultValue: const Constant(false),
  );
  static const VerificationMeta _commentMeta = const VerificationMeta(
    'comment',
  );
  @override
  late final GeneratedColumn<String> comment = GeneratedColumn<String>(
    'comment',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  @override
  late final GeneratedColumnWithTypeConverter<OrderDraftStatus, String> status =
      GeneratedColumn<String>(
        'status',
        aliasedName,
        false,
        type: DriftSqlType.string,
        requiredDuringInsert: false,
        defaultValue: Constant(OrderDraftStatus.draft.name),
      ).withConverter<OrderDraftStatus>($OrderDraftsTable.$converterstatus);
  static const VerificationMeta _rejectionMeta = const VerificationMeta(
    'rejection',
  );
  @override
  late final GeneratedColumn<String> rejection = GeneratedColumn<String>(
    'rejection',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _bodyMeta = const VerificationMeta('body');
  @override
  late final GeneratedColumn<String> body = GeneratedColumn<String>(
    'body',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _sendAttemptedMeta = const VerificationMeta(
    'sendAttempted',
  );
  @override
  late final GeneratedColumn<bool> sendAttempted = GeneratedColumn<bool>(
    'send_attempted',
    aliasedName,
    false,
    type: DriftSqlType.bool,
    requiredDuringInsert: false,
    defaultConstraints: GeneratedColumn.constraintIsAlways(
      'CHECK ("send_attempted" IN (0, 1))',
    ),
    defaultValue: const Constant(false),
  );
  static const VerificationMeta _pricesSeenMeta = const VerificationMeta(
    'pricesSeen',
  );
  @override
  late final GeneratedColumn<String> pricesSeen = GeneratedColumn<String>(
    'prices_seen',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _createdAtMeta = const VerificationMeta(
    'createdAt',
  );
  @override
  late final GeneratedColumn<DateTime> createdAt = GeneratedColumn<DateTime>(
    'created_at',
    aliasedName,
    false,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _updatedAtMeta = const VerificationMeta(
    'updatedAt',
  );
  @override
  late final GeneratedColumn<DateTime> updatedAt = GeneratedColumn<DateTime>(
    'updated_at',
    aliasedName,
    false,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [
    userId,
    outletId,
    id,
    projectId,
    visitId,
    contractId,
    warehouseId,
    priceListId,
    deliveryDate,
    deliveryMethod,
    discount,
    promoId,
    promoParticipation,
    comment,
    status,
    rejection,
    body,
    sendAttempted,
    pricesSeen,
    createdAt,
    updatedAt,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'order_drafts';
  @override
  VerificationContext validateIntegrity(
    Insertable<OrderDraftRow> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('user_id')) {
      context.handle(
        _userIdMeta,
        userId.isAcceptableOrUnknown(data['user_id']!, _userIdMeta),
      );
    } else if (isInserting) {
      context.missing(_userIdMeta);
    }
    if (data.containsKey('outlet_id')) {
      context.handle(
        _outletIdMeta,
        outletId.isAcceptableOrUnknown(data['outlet_id']!, _outletIdMeta),
      );
    } else if (isInserting) {
      context.missing(_outletIdMeta);
    }
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('project_id')) {
      context.handle(
        _projectIdMeta,
        projectId.isAcceptableOrUnknown(data['project_id']!, _projectIdMeta),
      );
    } else if (isInserting) {
      context.missing(_projectIdMeta);
    }
    if (data.containsKey('visit_id')) {
      context.handle(
        _visitIdMeta,
        visitId.isAcceptableOrUnknown(data['visit_id']!, _visitIdMeta),
      );
    }
    if (data.containsKey('contract_id')) {
      context.handle(
        _contractIdMeta,
        contractId.isAcceptableOrUnknown(data['contract_id']!, _contractIdMeta),
      );
    }
    if (data.containsKey('warehouse_id')) {
      context.handle(
        _warehouseIdMeta,
        warehouseId.isAcceptableOrUnknown(
          data['warehouse_id']!,
          _warehouseIdMeta,
        ),
      );
    }
    if (data.containsKey('price_list_id')) {
      context.handle(
        _priceListIdMeta,
        priceListId.isAcceptableOrUnknown(
          data['price_list_id']!,
          _priceListIdMeta,
        ),
      );
    }
    if (data.containsKey('delivery_date')) {
      context.handle(
        _deliveryDateMeta,
        deliveryDate.isAcceptableOrUnknown(
          data['delivery_date']!,
          _deliveryDateMeta,
        ),
      );
    }
    if (data.containsKey('delivery_method')) {
      context.handle(
        _deliveryMethodMeta,
        deliveryMethod.isAcceptableOrUnknown(
          data['delivery_method']!,
          _deliveryMethodMeta,
        ),
      );
    }
    if (data.containsKey('discount')) {
      context.handle(
        _discountMeta,
        discount.isAcceptableOrUnknown(data['discount']!, _discountMeta),
      );
    }
    if (data.containsKey('promo_id')) {
      context.handle(
        _promoIdMeta,
        promoId.isAcceptableOrUnknown(data['promo_id']!, _promoIdMeta),
      );
    }
    if (data.containsKey('promo_participation')) {
      context.handle(
        _promoParticipationMeta,
        promoParticipation.isAcceptableOrUnknown(
          data['promo_participation']!,
          _promoParticipationMeta,
        ),
      );
    }
    if (data.containsKey('comment')) {
      context.handle(
        _commentMeta,
        comment.isAcceptableOrUnknown(data['comment']!, _commentMeta),
      );
    }
    if (data.containsKey('rejection')) {
      context.handle(
        _rejectionMeta,
        rejection.isAcceptableOrUnknown(data['rejection']!, _rejectionMeta),
      );
    }
    if (data.containsKey('body')) {
      context.handle(
        _bodyMeta,
        body.isAcceptableOrUnknown(data['body']!, _bodyMeta),
      );
    }
    if (data.containsKey('send_attempted')) {
      context.handle(
        _sendAttemptedMeta,
        sendAttempted.isAcceptableOrUnknown(
          data['send_attempted']!,
          _sendAttemptedMeta,
        ),
      );
    }
    if (data.containsKey('prices_seen')) {
      context.handle(
        _pricesSeenMeta,
        pricesSeen.isAcceptableOrUnknown(data['prices_seen']!, _pricesSeenMeta),
      );
    }
    if (data.containsKey('created_at')) {
      context.handle(
        _createdAtMeta,
        createdAt.isAcceptableOrUnknown(data['created_at']!, _createdAtMeta),
      );
    } else if (isInserting) {
      context.missing(_createdAtMeta);
    }
    if (data.containsKey('updated_at')) {
      context.handle(
        _updatedAtMeta,
        updatedAt.isAcceptableOrUnknown(data['updated_at']!, _updatedAtMeta),
      );
    } else if (isInserting) {
      context.missing(_updatedAtMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {userId, outletId};
  @override
  OrderDraftRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return OrderDraftRow(
      userId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}user_id'],
      )!,
      outletId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}outlet_id'],
      )!,
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      projectId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}project_id'],
      )!,
      visitId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}visit_id'],
      ),
      contractId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}contract_id'],
      ),
      warehouseId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}warehouse_id'],
      ),
      priceListId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}price_list_id'],
      ),
      deliveryDate: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}delivery_date'],
      ),
      deliveryMethod: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}delivery_method'],
      ),
      discount: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}discount'],
      ),
      promoId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}promo_id'],
      ),
      promoParticipation: attachedDatabase.typeMapping.read(
        DriftSqlType.bool,
        data['${effectivePrefix}promo_participation'],
      )!,
      comment: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}comment'],
      ),
      status: $OrderDraftsTable.$converterstatus.fromSql(
        attachedDatabase.typeMapping.read(
          DriftSqlType.string,
          data['${effectivePrefix}status'],
        )!,
      ),
      rejection: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}rejection'],
      ),
      body: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}body'],
      ),
      sendAttempted: attachedDatabase.typeMapping.read(
        DriftSqlType.bool,
        data['${effectivePrefix}send_attempted'],
      )!,
      pricesSeen: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}prices_seen'],
      ),
      createdAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}created_at'],
      )!,
      updatedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}updated_at'],
      )!,
    );
  }

  @override
  $OrderDraftsTable createAlias(String alias) {
    return $OrderDraftsTable(attachedDatabase, alias);
  }

  static JsonTypeConverter2<OrderDraftStatus, String, String> $converterstatus =
      const EnumNameConverter<OrderDraftStatus>(OrderDraftStatus.values);
}

class OrderDraftRow extends DataClass implements Insertable<OrderDraftRow> {
  final String userId;
  final String outletId;

  /// UUID of the order this draft is sent as (`PUT /orders/{uuid}`); a send after a refusal gets
  /// a new one (RFC-7 «Состояния»).
  final String id;
  final String projectId;

  /// The visit in progress the draft was last opened from, sent as `visit_id` (RFC-7 «Отправка»,
  /// ADR-0137 p. 4); null — opened outside a visit.
  final String? visitId;
  final String? contractId;
  final String? warehouseId;

  /// Price list of the order: the default of new lines (spec §7.5).
  final String? priceListId;

  /// `YYYY-MM-DD`.
  final String? deliveryDate;

  /// [DeliveryMethod] by name; kept while the setting is off, then ignored (spec §4).
  final String? deliveryMethod;

  /// Canonical discount on the order, % (`parseDiscount`); null — none.
  final String? discount;
  final String? promoId;

  /// «Participates in a promotion» while the project has no promotions to choose (spec §7).
  final bool promoParticipation;

  /// Trimmed; null — empty.
  final String? comment;
  final OrderDraftStatus status;

  /// The last refusal of the server, JSON of `OrderRefusal` (`orders.dart`, ADR-0139 p. 4): its
  /// code and the fields and lines it names; null — none.
  final String? rejection;

  /// The body of `PUT /orders/{uuid}` frozen by «Send», JSON (schema 13, ADR-0139 p. 1): every
  /// attempt sends the same body, so a repeat after a lost answer is the same order (spec §20
  /// No. 19). Kept on a refusal: its line numbers name the lines of this body.
  final String? body;

  /// An attempt with [id] may have reached the server: the order was taken back from the queue
  /// after a failed attempt without an answer (schema 13, ADR-0139 p. 3). The draft then says
  /// «This order may already have been received» (spec §12.1).
  final bool sendAttempted;

  /// The prices of the lines as the worker last saw them (`linePrices` of `orders.dart`, schema
  /// 12, ADR-0138 p. 6): another value now means the catalog changed under the lines, and the
  /// draft screen says «Product prices have been updated» (spec R-DATA-3). Null — no lines saved
  /// yet.
  final String? pricesSeen;
  final DateTime createdAt;
  final DateTime updatedAt;
  const OrderDraftRow({
    required this.userId,
    required this.outletId,
    required this.id,
    required this.projectId,
    this.visitId,
    this.contractId,
    this.warehouseId,
    this.priceListId,
    this.deliveryDate,
    this.deliveryMethod,
    this.discount,
    this.promoId,
    required this.promoParticipation,
    this.comment,
    required this.status,
    this.rejection,
    this.body,
    required this.sendAttempted,
    this.pricesSeen,
    required this.createdAt,
    required this.updatedAt,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['user_id'] = Variable<String>(userId);
    map['outlet_id'] = Variable<String>(outletId);
    map['id'] = Variable<String>(id);
    map['project_id'] = Variable<String>(projectId);
    if (!nullToAbsent || visitId != null) {
      map['visit_id'] = Variable<String>(visitId);
    }
    if (!nullToAbsent || contractId != null) {
      map['contract_id'] = Variable<String>(contractId);
    }
    if (!nullToAbsent || warehouseId != null) {
      map['warehouse_id'] = Variable<String>(warehouseId);
    }
    if (!nullToAbsent || priceListId != null) {
      map['price_list_id'] = Variable<String>(priceListId);
    }
    if (!nullToAbsent || deliveryDate != null) {
      map['delivery_date'] = Variable<String>(deliveryDate);
    }
    if (!nullToAbsent || deliveryMethod != null) {
      map['delivery_method'] = Variable<String>(deliveryMethod);
    }
    if (!nullToAbsent || discount != null) {
      map['discount'] = Variable<String>(discount);
    }
    if (!nullToAbsent || promoId != null) {
      map['promo_id'] = Variable<String>(promoId);
    }
    map['promo_participation'] = Variable<bool>(promoParticipation);
    if (!nullToAbsent || comment != null) {
      map['comment'] = Variable<String>(comment);
    }
    {
      map['status'] = Variable<String>(
        $OrderDraftsTable.$converterstatus.toSql(status),
      );
    }
    if (!nullToAbsent || rejection != null) {
      map['rejection'] = Variable<String>(rejection);
    }
    if (!nullToAbsent || body != null) {
      map['body'] = Variable<String>(body);
    }
    map['send_attempted'] = Variable<bool>(sendAttempted);
    if (!nullToAbsent || pricesSeen != null) {
      map['prices_seen'] = Variable<String>(pricesSeen);
    }
    map['created_at'] = Variable<DateTime>(createdAt);
    map['updated_at'] = Variable<DateTime>(updatedAt);
    return map;
  }

  OrderDraftsCompanion toCompanion(bool nullToAbsent) {
    return OrderDraftsCompanion(
      userId: Value(userId),
      outletId: Value(outletId),
      id: Value(id),
      projectId: Value(projectId),
      visitId: visitId == null && nullToAbsent
          ? const Value.absent()
          : Value(visitId),
      contractId: contractId == null && nullToAbsent
          ? const Value.absent()
          : Value(contractId),
      warehouseId: warehouseId == null && nullToAbsent
          ? const Value.absent()
          : Value(warehouseId),
      priceListId: priceListId == null && nullToAbsent
          ? const Value.absent()
          : Value(priceListId),
      deliveryDate: deliveryDate == null && nullToAbsent
          ? const Value.absent()
          : Value(deliveryDate),
      deliveryMethod: deliveryMethod == null && nullToAbsent
          ? const Value.absent()
          : Value(deliveryMethod),
      discount: discount == null && nullToAbsent
          ? const Value.absent()
          : Value(discount),
      promoId: promoId == null && nullToAbsent
          ? const Value.absent()
          : Value(promoId),
      promoParticipation: Value(promoParticipation),
      comment: comment == null && nullToAbsent
          ? const Value.absent()
          : Value(comment),
      status: Value(status),
      rejection: rejection == null && nullToAbsent
          ? const Value.absent()
          : Value(rejection),
      body: body == null && nullToAbsent ? const Value.absent() : Value(body),
      sendAttempted: Value(sendAttempted),
      pricesSeen: pricesSeen == null && nullToAbsent
          ? const Value.absent()
          : Value(pricesSeen),
      createdAt: Value(createdAt),
      updatedAt: Value(updatedAt),
    );
  }

  factory OrderDraftRow.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return OrderDraftRow(
      userId: serializer.fromJson<String>(json['userId']),
      outletId: serializer.fromJson<String>(json['outletId']),
      id: serializer.fromJson<String>(json['id']),
      projectId: serializer.fromJson<String>(json['projectId']),
      visitId: serializer.fromJson<String?>(json['visitId']),
      contractId: serializer.fromJson<String?>(json['contractId']),
      warehouseId: serializer.fromJson<String?>(json['warehouseId']),
      priceListId: serializer.fromJson<String?>(json['priceListId']),
      deliveryDate: serializer.fromJson<String?>(json['deliveryDate']),
      deliveryMethod: serializer.fromJson<String?>(json['deliveryMethod']),
      discount: serializer.fromJson<String?>(json['discount']),
      promoId: serializer.fromJson<String?>(json['promoId']),
      promoParticipation: serializer.fromJson<bool>(json['promoParticipation']),
      comment: serializer.fromJson<String?>(json['comment']),
      status: $OrderDraftsTable.$converterstatus.fromJson(
        serializer.fromJson<String>(json['status']),
      ),
      rejection: serializer.fromJson<String?>(json['rejection']),
      body: serializer.fromJson<String?>(json['body']),
      sendAttempted: serializer.fromJson<bool>(json['sendAttempted']),
      pricesSeen: serializer.fromJson<String?>(json['pricesSeen']),
      createdAt: serializer.fromJson<DateTime>(json['createdAt']),
      updatedAt: serializer.fromJson<DateTime>(json['updatedAt']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'userId': serializer.toJson<String>(userId),
      'outletId': serializer.toJson<String>(outletId),
      'id': serializer.toJson<String>(id),
      'projectId': serializer.toJson<String>(projectId),
      'visitId': serializer.toJson<String?>(visitId),
      'contractId': serializer.toJson<String?>(contractId),
      'warehouseId': serializer.toJson<String?>(warehouseId),
      'priceListId': serializer.toJson<String?>(priceListId),
      'deliveryDate': serializer.toJson<String?>(deliveryDate),
      'deliveryMethod': serializer.toJson<String?>(deliveryMethod),
      'discount': serializer.toJson<String?>(discount),
      'promoId': serializer.toJson<String?>(promoId),
      'promoParticipation': serializer.toJson<bool>(promoParticipation),
      'comment': serializer.toJson<String?>(comment),
      'status': serializer.toJson<String>(
        $OrderDraftsTable.$converterstatus.toJson(status),
      ),
      'rejection': serializer.toJson<String?>(rejection),
      'body': serializer.toJson<String?>(body),
      'sendAttempted': serializer.toJson<bool>(sendAttempted),
      'pricesSeen': serializer.toJson<String?>(pricesSeen),
      'createdAt': serializer.toJson<DateTime>(createdAt),
      'updatedAt': serializer.toJson<DateTime>(updatedAt),
    };
  }

  OrderDraftRow copyWith({
    String? userId,
    String? outletId,
    String? id,
    String? projectId,
    Value<String?> visitId = const Value.absent(),
    Value<String?> contractId = const Value.absent(),
    Value<String?> warehouseId = const Value.absent(),
    Value<String?> priceListId = const Value.absent(),
    Value<String?> deliveryDate = const Value.absent(),
    Value<String?> deliveryMethod = const Value.absent(),
    Value<String?> discount = const Value.absent(),
    Value<String?> promoId = const Value.absent(),
    bool? promoParticipation,
    Value<String?> comment = const Value.absent(),
    OrderDraftStatus? status,
    Value<String?> rejection = const Value.absent(),
    Value<String?> body = const Value.absent(),
    bool? sendAttempted,
    Value<String?> pricesSeen = const Value.absent(),
    DateTime? createdAt,
    DateTime? updatedAt,
  }) => OrderDraftRow(
    userId: userId ?? this.userId,
    outletId: outletId ?? this.outletId,
    id: id ?? this.id,
    projectId: projectId ?? this.projectId,
    visitId: visitId.present ? visitId.value : this.visitId,
    contractId: contractId.present ? contractId.value : this.contractId,
    warehouseId: warehouseId.present ? warehouseId.value : this.warehouseId,
    priceListId: priceListId.present ? priceListId.value : this.priceListId,
    deliveryDate: deliveryDate.present ? deliveryDate.value : this.deliveryDate,
    deliveryMethod: deliveryMethod.present
        ? deliveryMethod.value
        : this.deliveryMethod,
    discount: discount.present ? discount.value : this.discount,
    promoId: promoId.present ? promoId.value : this.promoId,
    promoParticipation: promoParticipation ?? this.promoParticipation,
    comment: comment.present ? comment.value : this.comment,
    status: status ?? this.status,
    rejection: rejection.present ? rejection.value : this.rejection,
    body: body.present ? body.value : this.body,
    sendAttempted: sendAttempted ?? this.sendAttempted,
    pricesSeen: pricesSeen.present ? pricesSeen.value : this.pricesSeen,
    createdAt: createdAt ?? this.createdAt,
    updatedAt: updatedAt ?? this.updatedAt,
  );
  OrderDraftRow copyWithCompanion(OrderDraftsCompanion data) {
    return OrderDraftRow(
      userId: data.userId.present ? data.userId.value : this.userId,
      outletId: data.outletId.present ? data.outletId.value : this.outletId,
      id: data.id.present ? data.id.value : this.id,
      projectId: data.projectId.present ? data.projectId.value : this.projectId,
      visitId: data.visitId.present ? data.visitId.value : this.visitId,
      contractId: data.contractId.present
          ? data.contractId.value
          : this.contractId,
      warehouseId: data.warehouseId.present
          ? data.warehouseId.value
          : this.warehouseId,
      priceListId: data.priceListId.present
          ? data.priceListId.value
          : this.priceListId,
      deliveryDate: data.deliveryDate.present
          ? data.deliveryDate.value
          : this.deliveryDate,
      deliveryMethod: data.deliveryMethod.present
          ? data.deliveryMethod.value
          : this.deliveryMethod,
      discount: data.discount.present ? data.discount.value : this.discount,
      promoId: data.promoId.present ? data.promoId.value : this.promoId,
      promoParticipation: data.promoParticipation.present
          ? data.promoParticipation.value
          : this.promoParticipation,
      comment: data.comment.present ? data.comment.value : this.comment,
      status: data.status.present ? data.status.value : this.status,
      rejection: data.rejection.present ? data.rejection.value : this.rejection,
      body: data.body.present ? data.body.value : this.body,
      sendAttempted: data.sendAttempted.present
          ? data.sendAttempted.value
          : this.sendAttempted,
      pricesSeen: data.pricesSeen.present
          ? data.pricesSeen.value
          : this.pricesSeen,
      createdAt: data.createdAt.present ? data.createdAt.value : this.createdAt,
      updatedAt: data.updatedAt.present ? data.updatedAt.value : this.updatedAt,
    );
  }

  @override
  String toString() {
    return (StringBuffer('OrderDraftRow(')
          ..write('userId: $userId, ')
          ..write('outletId: $outletId, ')
          ..write('id: $id, ')
          ..write('projectId: $projectId, ')
          ..write('visitId: $visitId, ')
          ..write('contractId: $contractId, ')
          ..write('warehouseId: $warehouseId, ')
          ..write('priceListId: $priceListId, ')
          ..write('deliveryDate: $deliveryDate, ')
          ..write('deliveryMethod: $deliveryMethod, ')
          ..write('discount: $discount, ')
          ..write('promoId: $promoId, ')
          ..write('promoParticipation: $promoParticipation, ')
          ..write('comment: $comment, ')
          ..write('status: $status, ')
          ..write('rejection: $rejection, ')
          ..write('body: $body, ')
          ..write('sendAttempted: $sendAttempted, ')
          ..write('pricesSeen: $pricesSeen, ')
          ..write('createdAt: $createdAt, ')
          ..write('updatedAt: $updatedAt')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hashAll([
    userId,
    outletId,
    id,
    projectId,
    visitId,
    contractId,
    warehouseId,
    priceListId,
    deliveryDate,
    deliveryMethod,
    discount,
    promoId,
    promoParticipation,
    comment,
    status,
    rejection,
    body,
    sendAttempted,
    pricesSeen,
    createdAt,
    updatedAt,
  ]);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is OrderDraftRow &&
          other.userId == this.userId &&
          other.outletId == this.outletId &&
          other.id == this.id &&
          other.projectId == this.projectId &&
          other.visitId == this.visitId &&
          other.contractId == this.contractId &&
          other.warehouseId == this.warehouseId &&
          other.priceListId == this.priceListId &&
          other.deliveryDate == this.deliveryDate &&
          other.deliveryMethod == this.deliveryMethod &&
          other.discount == this.discount &&
          other.promoId == this.promoId &&
          other.promoParticipation == this.promoParticipation &&
          other.comment == this.comment &&
          other.status == this.status &&
          other.rejection == this.rejection &&
          other.body == this.body &&
          other.sendAttempted == this.sendAttempted &&
          other.pricesSeen == this.pricesSeen &&
          other.createdAt == this.createdAt &&
          other.updatedAt == this.updatedAt);
}

class OrderDraftsCompanion extends UpdateCompanion<OrderDraftRow> {
  final Value<String> userId;
  final Value<String> outletId;
  final Value<String> id;
  final Value<String> projectId;
  final Value<String?> visitId;
  final Value<String?> contractId;
  final Value<String?> warehouseId;
  final Value<String?> priceListId;
  final Value<String?> deliveryDate;
  final Value<String?> deliveryMethod;
  final Value<String?> discount;
  final Value<String?> promoId;
  final Value<bool> promoParticipation;
  final Value<String?> comment;
  final Value<OrderDraftStatus> status;
  final Value<String?> rejection;
  final Value<String?> body;
  final Value<bool> sendAttempted;
  final Value<String?> pricesSeen;
  final Value<DateTime> createdAt;
  final Value<DateTime> updatedAt;
  final Value<int> rowid;
  const OrderDraftsCompanion({
    this.userId = const Value.absent(),
    this.outletId = const Value.absent(),
    this.id = const Value.absent(),
    this.projectId = const Value.absent(),
    this.visitId = const Value.absent(),
    this.contractId = const Value.absent(),
    this.warehouseId = const Value.absent(),
    this.priceListId = const Value.absent(),
    this.deliveryDate = const Value.absent(),
    this.deliveryMethod = const Value.absent(),
    this.discount = const Value.absent(),
    this.promoId = const Value.absent(),
    this.promoParticipation = const Value.absent(),
    this.comment = const Value.absent(),
    this.status = const Value.absent(),
    this.rejection = const Value.absent(),
    this.body = const Value.absent(),
    this.sendAttempted = const Value.absent(),
    this.pricesSeen = const Value.absent(),
    this.createdAt = const Value.absent(),
    this.updatedAt = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  OrderDraftsCompanion.insert({
    required String userId,
    required String outletId,
    required String id,
    required String projectId,
    this.visitId = const Value.absent(),
    this.contractId = const Value.absent(),
    this.warehouseId = const Value.absent(),
    this.priceListId = const Value.absent(),
    this.deliveryDate = const Value.absent(),
    this.deliveryMethod = const Value.absent(),
    this.discount = const Value.absent(),
    this.promoId = const Value.absent(),
    this.promoParticipation = const Value.absent(),
    this.comment = const Value.absent(),
    this.status = const Value.absent(),
    this.rejection = const Value.absent(),
    this.body = const Value.absent(),
    this.sendAttempted = const Value.absent(),
    this.pricesSeen = const Value.absent(),
    required DateTime createdAt,
    required DateTime updatedAt,
    this.rowid = const Value.absent(),
  }) : userId = Value(userId),
       outletId = Value(outletId),
       id = Value(id),
       projectId = Value(projectId),
       createdAt = Value(createdAt),
       updatedAt = Value(updatedAt);
  static Insertable<OrderDraftRow> custom({
    Expression<String>? userId,
    Expression<String>? outletId,
    Expression<String>? id,
    Expression<String>? projectId,
    Expression<String>? visitId,
    Expression<String>? contractId,
    Expression<String>? warehouseId,
    Expression<String>? priceListId,
    Expression<String>? deliveryDate,
    Expression<String>? deliveryMethod,
    Expression<String>? discount,
    Expression<String>? promoId,
    Expression<bool>? promoParticipation,
    Expression<String>? comment,
    Expression<String>? status,
    Expression<String>? rejection,
    Expression<String>? body,
    Expression<bool>? sendAttempted,
    Expression<String>? pricesSeen,
    Expression<DateTime>? createdAt,
    Expression<DateTime>? updatedAt,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (userId != null) 'user_id': userId,
      if (outletId != null) 'outlet_id': outletId,
      if (id != null) 'id': id,
      if (projectId != null) 'project_id': projectId,
      if (visitId != null) 'visit_id': visitId,
      if (contractId != null) 'contract_id': contractId,
      if (warehouseId != null) 'warehouse_id': warehouseId,
      if (priceListId != null) 'price_list_id': priceListId,
      if (deliveryDate != null) 'delivery_date': deliveryDate,
      if (deliveryMethod != null) 'delivery_method': deliveryMethod,
      if (discount != null) 'discount': discount,
      if (promoId != null) 'promo_id': promoId,
      if (promoParticipation != null) 'promo_participation': promoParticipation,
      if (comment != null) 'comment': comment,
      if (status != null) 'status': status,
      if (rejection != null) 'rejection': rejection,
      if (body != null) 'body': body,
      if (sendAttempted != null) 'send_attempted': sendAttempted,
      if (pricesSeen != null) 'prices_seen': pricesSeen,
      if (createdAt != null) 'created_at': createdAt,
      if (updatedAt != null) 'updated_at': updatedAt,
      if (rowid != null) 'rowid': rowid,
    });
  }

  OrderDraftsCompanion copyWith({
    Value<String>? userId,
    Value<String>? outletId,
    Value<String>? id,
    Value<String>? projectId,
    Value<String?>? visitId,
    Value<String?>? contractId,
    Value<String?>? warehouseId,
    Value<String?>? priceListId,
    Value<String?>? deliveryDate,
    Value<String?>? deliveryMethod,
    Value<String?>? discount,
    Value<String?>? promoId,
    Value<bool>? promoParticipation,
    Value<String?>? comment,
    Value<OrderDraftStatus>? status,
    Value<String?>? rejection,
    Value<String?>? body,
    Value<bool>? sendAttempted,
    Value<String?>? pricesSeen,
    Value<DateTime>? createdAt,
    Value<DateTime>? updatedAt,
    Value<int>? rowid,
  }) {
    return OrderDraftsCompanion(
      userId: userId ?? this.userId,
      outletId: outletId ?? this.outletId,
      id: id ?? this.id,
      projectId: projectId ?? this.projectId,
      visitId: visitId ?? this.visitId,
      contractId: contractId ?? this.contractId,
      warehouseId: warehouseId ?? this.warehouseId,
      priceListId: priceListId ?? this.priceListId,
      deliveryDate: deliveryDate ?? this.deliveryDate,
      deliveryMethod: deliveryMethod ?? this.deliveryMethod,
      discount: discount ?? this.discount,
      promoId: promoId ?? this.promoId,
      promoParticipation: promoParticipation ?? this.promoParticipation,
      comment: comment ?? this.comment,
      status: status ?? this.status,
      rejection: rejection ?? this.rejection,
      body: body ?? this.body,
      sendAttempted: sendAttempted ?? this.sendAttempted,
      pricesSeen: pricesSeen ?? this.pricesSeen,
      createdAt: createdAt ?? this.createdAt,
      updatedAt: updatedAt ?? this.updatedAt,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (userId.present) {
      map['user_id'] = Variable<String>(userId.value);
    }
    if (outletId.present) {
      map['outlet_id'] = Variable<String>(outletId.value);
    }
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (projectId.present) {
      map['project_id'] = Variable<String>(projectId.value);
    }
    if (visitId.present) {
      map['visit_id'] = Variable<String>(visitId.value);
    }
    if (contractId.present) {
      map['contract_id'] = Variable<String>(contractId.value);
    }
    if (warehouseId.present) {
      map['warehouse_id'] = Variable<String>(warehouseId.value);
    }
    if (priceListId.present) {
      map['price_list_id'] = Variable<String>(priceListId.value);
    }
    if (deliveryDate.present) {
      map['delivery_date'] = Variable<String>(deliveryDate.value);
    }
    if (deliveryMethod.present) {
      map['delivery_method'] = Variable<String>(deliveryMethod.value);
    }
    if (discount.present) {
      map['discount'] = Variable<String>(discount.value);
    }
    if (promoId.present) {
      map['promo_id'] = Variable<String>(promoId.value);
    }
    if (promoParticipation.present) {
      map['promo_participation'] = Variable<bool>(promoParticipation.value);
    }
    if (comment.present) {
      map['comment'] = Variable<String>(comment.value);
    }
    if (status.present) {
      map['status'] = Variable<String>(
        $OrderDraftsTable.$converterstatus.toSql(status.value),
      );
    }
    if (rejection.present) {
      map['rejection'] = Variable<String>(rejection.value);
    }
    if (body.present) {
      map['body'] = Variable<String>(body.value);
    }
    if (sendAttempted.present) {
      map['send_attempted'] = Variable<bool>(sendAttempted.value);
    }
    if (pricesSeen.present) {
      map['prices_seen'] = Variable<String>(pricesSeen.value);
    }
    if (createdAt.present) {
      map['created_at'] = Variable<DateTime>(createdAt.value);
    }
    if (updatedAt.present) {
      map['updated_at'] = Variable<DateTime>(updatedAt.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('OrderDraftsCompanion(')
          ..write('userId: $userId, ')
          ..write('outletId: $outletId, ')
          ..write('id: $id, ')
          ..write('projectId: $projectId, ')
          ..write('visitId: $visitId, ')
          ..write('contractId: $contractId, ')
          ..write('warehouseId: $warehouseId, ')
          ..write('priceListId: $priceListId, ')
          ..write('deliveryDate: $deliveryDate, ')
          ..write('deliveryMethod: $deliveryMethod, ')
          ..write('discount: $discount, ')
          ..write('promoId: $promoId, ')
          ..write('promoParticipation: $promoParticipation, ')
          ..write('comment: $comment, ')
          ..write('status: $status, ')
          ..write('rejection: $rejection, ')
          ..write('body: $body, ')
          ..write('sendAttempted: $sendAttempted, ')
          ..write('pricesSeen: $pricesSeen, ')
          ..write('createdAt: $createdAt, ')
          ..write('updatedAt: $updatedAt, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $OrderDraftLinesTable extends OrderDraftLines
    with TableInfo<$OrderDraftLinesTable, OrderDraftLineRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $OrderDraftLinesTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _userIdMeta = const VerificationMeta('userId');
  @override
  late final GeneratedColumn<String> userId = GeneratedColumn<String>(
    'user_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _outletIdMeta = const VerificationMeta(
    'outletId',
  );
  @override
  late final GeneratedColumn<String> outletId = GeneratedColumn<String>(
    'outlet_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _productIdMeta = const VerificationMeta(
    'productId',
  );
  @override
  late final GeneratedColumn<String> productId = GeneratedColumn<String>(
    'product_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _quantityMeta = const VerificationMeta(
    'quantity',
  );
  @override
  late final GeneratedColumn<int> quantity = GeneratedColumn<int>(
    'quantity',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _priceListIdMeta = const VerificationMeta(
    'priceListId',
  );
  @override
  late final GeneratedColumn<String> priceListId = GeneratedColumn<String>(
    'price_list_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _discountMeta = const VerificationMeta(
    'discount',
  );
  @override
  late final GeneratedColumn<String> discount = GeneratedColumn<String>(
    'discount',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _positionMeta = const VerificationMeta(
    'position',
  );
  @override
  late final GeneratedColumn<int> position = GeneratedColumn<int>(
    'position',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [
    userId,
    outletId,
    productId,
    quantity,
    priceListId,
    discount,
    position,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'order_draft_lines';
  @override
  VerificationContext validateIntegrity(
    Insertable<OrderDraftLineRow> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('user_id')) {
      context.handle(
        _userIdMeta,
        userId.isAcceptableOrUnknown(data['user_id']!, _userIdMeta),
      );
    } else if (isInserting) {
      context.missing(_userIdMeta);
    }
    if (data.containsKey('outlet_id')) {
      context.handle(
        _outletIdMeta,
        outletId.isAcceptableOrUnknown(data['outlet_id']!, _outletIdMeta),
      );
    } else if (isInserting) {
      context.missing(_outletIdMeta);
    }
    if (data.containsKey('product_id')) {
      context.handle(
        _productIdMeta,
        productId.isAcceptableOrUnknown(data['product_id']!, _productIdMeta),
      );
    } else if (isInserting) {
      context.missing(_productIdMeta);
    }
    if (data.containsKey('quantity')) {
      context.handle(
        _quantityMeta,
        quantity.isAcceptableOrUnknown(data['quantity']!, _quantityMeta),
      );
    } else if (isInserting) {
      context.missing(_quantityMeta);
    }
    if (data.containsKey('price_list_id')) {
      context.handle(
        _priceListIdMeta,
        priceListId.isAcceptableOrUnknown(
          data['price_list_id']!,
          _priceListIdMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_priceListIdMeta);
    }
    if (data.containsKey('discount')) {
      context.handle(
        _discountMeta,
        discount.isAcceptableOrUnknown(data['discount']!, _discountMeta),
      );
    }
    if (data.containsKey('position')) {
      context.handle(
        _positionMeta,
        position.isAcceptableOrUnknown(data['position']!, _positionMeta),
      );
    } else if (isInserting) {
      context.missing(_positionMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {userId, outletId, productId};
  @override
  OrderDraftLineRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return OrderDraftLineRow(
      userId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}user_id'],
      )!,
      outletId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}outlet_id'],
      )!,
      productId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}product_id'],
      )!,
      quantity: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}quantity'],
      )!,
      priceListId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}price_list_id'],
      )!,
      discount: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}discount'],
      ),
      position: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}position'],
      )!,
    );
  }

  @override
  $OrderDraftLinesTable createAlias(String alias) {
    return $OrderDraftLinesTable(attachedDatabase, alias);
  }
}

class OrderDraftLineRow extends DataClass
    implements Insertable<OrderDraftLineRow> {
  final String userId;
  final String outletId;
  final String productId;

  /// Whole number of units, > 0.
  final int quantity;
  final String priceListId;

  /// Canonical discount on the line, %; null — none.
  final String? discount;

  /// Order of adding.
  final int position;
  const OrderDraftLineRow({
    required this.userId,
    required this.outletId,
    required this.productId,
    required this.quantity,
    required this.priceListId,
    this.discount,
    required this.position,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['user_id'] = Variable<String>(userId);
    map['outlet_id'] = Variable<String>(outletId);
    map['product_id'] = Variable<String>(productId);
    map['quantity'] = Variable<int>(quantity);
    map['price_list_id'] = Variable<String>(priceListId);
    if (!nullToAbsent || discount != null) {
      map['discount'] = Variable<String>(discount);
    }
    map['position'] = Variable<int>(position);
    return map;
  }

  OrderDraftLinesCompanion toCompanion(bool nullToAbsent) {
    return OrderDraftLinesCompanion(
      userId: Value(userId),
      outletId: Value(outletId),
      productId: Value(productId),
      quantity: Value(quantity),
      priceListId: Value(priceListId),
      discount: discount == null && nullToAbsent
          ? const Value.absent()
          : Value(discount),
      position: Value(position),
    );
  }

  factory OrderDraftLineRow.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return OrderDraftLineRow(
      userId: serializer.fromJson<String>(json['userId']),
      outletId: serializer.fromJson<String>(json['outletId']),
      productId: serializer.fromJson<String>(json['productId']),
      quantity: serializer.fromJson<int>(json['quantity']),
      priceListId: serializer.fromJson<String>(json['priceListId']),
      discount: serializer.fromJson<String?>(json['discount']),
      position: serializer.fromJson<int>(json['position']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'userId': serializer.toJson<String>(userId),
      'outletId': serializer.toJson<String>(outletId),
      'productId': serializer.toJson<String>(productId),
      'quantity': serializer.toJson<int>(quantity),
      'priceListId': serializer.toJson<String>(priceListId),
      'discount': serializer.toJson<String?>(discount),
      'position': serializer.toJson<int>(position),
    };
  }

  OrderDraftLineRow copyWith({
    String? userId,
    String? outletId,
    String? productId,
    int? quantity,
    String? priceListId,
    Value<String?> discount = const Value.absent(),
    int? position,
  }) => OrderDraftLineRow(
    userId: userId ?? this.userId,
    outletId: outletId ?? this.outletId,
    productId: productId ?? this.productId,
    quantity: quantity ?? this.quantity,
    priceListId: priceListId ?? this.priceListId,
    discount: discount.present ? discount.value : this.discount,
    position: position ?? this.position,
  );
  OrderDraftLineRow copyWithCompanion(OrderDraftLinesCompanion data) {
    return OrderDraftLineRow(
      userId: data.userId.present ? data.userId.value : this.userId,
      outletId: data.outletId.present ? data.outletId.value : this.outletId,
      productId: data.productId.present ? data.productId.value : this.productId,
      quantity: data.quantity.present ? data.quantity.value : this.quantity,
      priceListId: data.priceListId.present
          ? data.priceListId.value
          : this.priceListId,
      discount: data.discount.present ? data.discount.value : this.discount,
      position: data.position.present ? data.position.value : this.position,
    );
  }

  @override
  String toString() {
    return (StringBuffer('OrderDraftLineRow(')
          ..write('userId: $userId, ')
          ..write('outletId: $outletId, ')
          ..write('productId: $productId, ')
          ..write('quantity: $quantity, ')
          ..write('priceListId: $priceListId, ')
          ..write('discount: $discount, ')
          ..write('position: $position')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    userId,
    outletId,
    productId,
    quantity,
    priceListId,
    discount,
    position,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is OrderDraftLineRow &&
          other.userId == this.userId &&
          other.outletId == this.outletId &&
          other.productId == this.productId &&
          other.quantity == this.quantity &&
          other.priceListId == this.priceListId &&
          other.discount == this.discount &&
          other.position == this.position);
}

class OrderDraftLinesCompanion extends UpdateCompanion<OrderDraftLineRow> {
  final Value<String> userId;
  final Value<String> outletId;
  final Value<String> productId;
  final Value<int> quantity;
  final Value<String> priceListId;
  final Value<String?> discount;
  final Value<int> position;
  final Value<int> rowid;
  const OrderDraftLinesCompanion({
    this.userId = const Value.absent(),
    this.outletId = const Value.absent(),
    this.productId = const Value.absent(),
    this.quantity = const Value.absent(),
    this.priceListId = const Value.absent(),
    this.discount = const Value.absent(),
    this.position = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  OrderDraftLinesCompanion.insert({
    required String userId,
    required String outletId,
    required String productId,
    required int quantity,
    required String priceListId,
    this.discount = const Value.absent(),
    required int position,
    this.rowid = const Value.absent(),
  }) : userId = Value(userId),
       outletId = Value(outletId),
       productId = Value(productId),
       quantity = Value(quantity),
       priceListId = Value(priceListId),
       position = Value(position);
  static Insertable<OrderDraftLineRow> custom({
    Expression<String>? userId,
    Expression<String>? outletId,
    Expression<String>? productId,
    Expression<int>? quantity,
    Expression<String>? priceListId,
    Expression<String>? discount,
    Expression<int>? position,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (userId != null) 'user_id': userId,
      if (outletId != null) 'outlet_id': outletId,
      if (productId != null) 'product_id': productId,
      if (quantity != null) 'quantity': quantity,
      if (priceListId != null) 'price_list_id': priceListId,
      if (discount != null) 'discount': discount,
      if (position != null) 'position': position,
      if (rowid != null) 'rowid': rowid,
    });
  }

  OrderDraftLinesCompanion copyWith({
    Value<String>? userId,
    Value<String>? outletId,
    Value<String>? productId,
    Value<int>? quantity,
    Value<String>? priceListId,
    Value<String?>? discount,
    Value<int>? position,
    Value<int>? rowid,
  }) {
    return OrderDraftLinesCompanion(
      userId: userId ?? this.userId,
      outletId: outletId ?? this.outletId,
      productId: productId ?? this.productId,
      quantity: quantity ?? this.quantity,
      priceListId: priceListId ?? this.priceListId,
      discount: discount ?? this.discount,
      position: position ?? this.position,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (userId.present) {
      map['user_id'] = Variable<String>(userId.value);
    }
    if (outletId.present) {
      map['outlet_id'] = Variable<String>(outletId.value);
    }
    if (productId.present) {
      map['product_id'] = Variable<String>(productId.value);
    }
    if (quantity.present) {
      map['quantity'] = Variable<int>(quantity.value);
    }
    if (priceListId.present) {
      map['price_list_id'] = Variable<String>(priceListId.value);
    }
    if (discount.present) {
      map['discount'] = Variable<String>(discount.value);
    }
    if (position.present) {
      map['position'] = Variable<int>(position.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('OrderDraftLinesCompanion(')
          ..write('userId: $userId, ')
          ..write('outletId: $outletId, ')
          ..write('productId: $productId, ')
          ..write('quantity: $quantity, ')
          ..write('priceListId: $priceListId, ')
          ..write('discount: $discount, ')
          ..write('position: $position, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

abstract class _$AppDatabase extends GeneratedDatabase {
  _$AppDatabase(QueryExecutor e) : super(e);
  $AppDatabaseManager get managers => $AppDatabaseManager(this);
  late final $UsersTable users = $UsersTable(this);
  late final $ProjectsTable projects = $ProjectsTable(this);
  late final $ConfigVersionsTable configVersions = $ConfigVersionsTable(this);
  late final $OutletsTable outlets = $OutletsTable(this);
  late final $ProductsTable products = $ProductsTable(this);
  late final $ProductListsTable productLists = $ProductListsTable(this);
  late final $OutletAssortmentTable outletAssortment = $OutletAssortmentTable(
    this,
  );
  late final $VisitPlansTable visitPlans = $VisitPlansTable(this);
  late final $LastPricesTable lastPrices = $LastPricesTable(this);
  late final $VisitTasksTable visitTasks = $VisitTasksTable(this);
  late final $TeamMembersTable teamMembers = $TeamMembersTable(this);
  late final $TaskUploadsTable taskUploads = $TaskUploadsTable(this);
  late final $TaskChangesTable taskChanges = $TaskChangesTable(this);
  late final $VisitsTable visits = $VisitsTable(this);
  late final $VisitProductsTable visitProducts = $VisitProductsTable(this);
  late final $AnswersTable answers = $AnswersTable(this);
  late final $TaskResultsTable taskResults = $TaskResultsTable(this);
  late final $PhotosTable photos = $PhotosTable(this);
  late final $OutboxTable outbox = $OutboxTable(this);
  late final $SyncStateTable syncState = $SyncStateTable(this);
  late final $LocationPointsTable locationPoints = $LocationPointsTable(this);
  late final $ProductGroupsTable productGroups = $ProductGroupsTable(this);
  late final $PriceListsTable priceLists = $PriceListsTable(this);
  late final $PricesTable prices = $PricesTable(this);
  late final $WarehousesTable warehouses = $WarehousesTable(this);
  late final $StockTable stock = $StockTable(this);
  late final $OutletOrderDataTable outletOrderData = $OutletOrderDataTable(
    this,
  );
  late final $OrdersTable orders = $OrdersTable(this);
  late final $OrderDraftsTable orderDrafts = $OrderDraftsTable(this);
  late final $OrderDraftLinesTable orderDraftLines = $OrderDraftLinesTable(
    this,
  );
  late final Index outletAssortmentListOutlet = Index(
    'outlet_assortment_list_outlet',
    'CREATE INDEX outlet_assortment_list_outlet ON outlet_assortment (list_id, outlet_id)',
  );
  late final Index visitPlansDate = Index(
    'visit_plans_date',
    'CREATE INDEX visit_plans_date ON visit_plans (date)',
  );
  late final Index pricesProduct = Index(
    'prices_product',
    'CREATE INDEX prices_product ON prices (product_id)',
  );
  late final Index stockWarehouse = Index(
    'stock_warehouse',
    'CREATE INDEX stock_warehouse ON stock (warehouse_id)',
  );
  late final Index ordersVisit = Index(
    'orders_visit',
    'CREATE INDEX orders_visit ON orders (visit_id)',
  );
  @override
  Iterable<TableInfo<Table, Object?>> get allTables =>
      allSchemaEntities.whereType<TableInfo<Table, Object?>>();
  @override
  List<DatabaseSchemaEntity> get allSchemaEntities => [
    users,
    projects,
    configVersions,
    outlets,
    products,
    productLists,
    outletAssortment,
    visitPlans,
    lastPrices,
    visitTasks,
    teamMembers,
    taskUploads,
    taskChanges,
    visits,
    visitProducts,
    answers,
    taskResults,
    photos,
    outbox,
    syncState,
    locationPoints,
    productGroups,
    priceLists,
    prices,
    warehouses,
    stock,
    outletOrderData,
    orders,
    orderDrafts,
    orderDraftLines,
    outletAssortmentListOutlet,
    visitPlansDate,
    pricesProduct,
    stockWarehouse,
    ordersVisit,
  ];
  @override
  StreamQueryUpdateRules get streamUpdateRules => const StreamQueryUpdateRules([
    WritePropagation(
      on: TableUpdateQuery.onTableName(
        'visits',
        limitUpdateKind: UpdateKind.delete,
      ),
      result: [TableUpdate('visit_products', kind: UpdateKind.delete)],
    ),
    WritePropagation(
      on: TableUpdateQuery.onTableName(
        'visits',
        limitUpdateKind: UpdateKind.delete,
      ),
      result: [TableUpdate('answers', kind: UpdateKind.delete)],
    ),
    WritePropagation(
      on: TableUpdateQuery.onTableName(
        'visits',
        limitUpdateKind: UpdateKind.delete,
      ),
      result: [TableUpdate('task_results', kind: UpdateKind.delete)],
    ),
    WritePropagation(
      on: TableUpdateQuery.onTableName(
        'visits',
        limitUpdateKind: UpdateKind.delete,
      ),
      result: [TableUpdate('photos', kind: UpdateKind.delete)],
    ),
  ]);
}

typedef $$UsersTableCreateCompanionBuilder = UsersCompanion Function({
  required String id,
  required String name,
  required String email,
  Value<int> rowid,
});
typedef $$UsersTableUpdateCompanionBuilder = UsersCompanion Function({
  Value<String> id,
  Value<String> name,
  Value<String> email,
  Value<int> rowid,
});

class $$UsersTableFilterComposer extends Composer<_$AppDatabase, $UsersTable> {
  $$UsersTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get name => $composableBuilder(
    column: $table.name,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get email => $composableBuilder(
    column: $table.email,
    builder: (column) => ColumnFilters(column),
  );
}

class $$UsersTableOrderingComposer
    extends Composer<_$AppDatabase, $UsersTable> {
  $$UsersTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get name => $composableBuilder(
    column: $table.name,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get email => $composableBuilder(
    column: $table.email,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$UsersTableAnnotationComposer
    extends Composer<_$AppDatabase, $UsersTable> {
  $$UsersTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get id =>
      $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get name =>
      $composableBuilder(column: $table.name, builder: (column) => column);

  GeneratedColumn<String> get email =>
      $composableBuilder(column: $table.email, builder: (column) => column);
}

class $$UsersTableTableManager
    extends
        RootTableManager<
          _$AppDatabase,
          $UsersTable,
          UserRow,
          $$UsersTableFilterComposer,
          $$UsersTableOrderingComposer,
          $$UsersTableAnnotationComposer,
          $$UsersTableCreateCompanionBuilder,
          $$UsersTableUpdateCompanionBuilder,
          (UserRow, BaseReferences<_$AppDatabase, $UsersTable, UserRow>),
          UserRow,
          PrefetchHooks Function()
        > {
  $$UsersTableTableManager(_$AppDatabase db, $UsersTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$UsersTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$UsersTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$UsersTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback: ({
            Value<String> id = const Value.absent(),
            Value<String> name = const Value.absent(),
            Value<String> email = const Value.absent(),
            Value<int> rowid = const Value.absent(),
          }) => UsersCompanion(id: id, name: name, email: email, rowid: rowid),
          createCompanionCallback:
              ({
                required String id,
                required String name,
                required String email,
                Value<int> rowid = const Value.absent(),
              }) => UsersCompanion.insert(
                id: id,
                name: name,
                email: email,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$UsersTable, UserRow>(table),
                  BaseReferences<_$AppDatabase, $UsersTable, UserRow>(
                    db,
                    table,
                    e,
                  ),
                ),
              )
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$UsersTableProcessedTableManager =
    ProcessedTableManager<
      _$AppDatabase,
      $UsersTable,
      UserRow,
      $$UsersTableFilterComposer,
      $$UsersTableOrderingComposer,
      $$UsersTableAnnotationComposer,
      $$UsersTableCreateCompanionBuilder,
      $$UsersTableUpdateCompanionBuilder,
      (UserRow, BaseReferences<_$AppDatabase, $UsersTable, UserRow>),
      UserRow,
      PrefetchHooks Function()
    >;
typedef $$ProjectsTableCreateCompanionBuilder = ProjectsCompanion Function({
  required String id,
  required String name,
  Value<int> rowid,
});
typedef $$ProjectsTableUpdateCompanionBuilder = ProjectsCompanion Function({
  Value<String> id,
  Value<String> name,
  Value<int> rowid,
});

class $$ProjectsTableFilterComposer
    extends Composer<_$AppDatabase, $ProjectsTable> {
  $$ProjectsTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get name => $composableBuilder(
    column: $table.name,
    builder: (column) => ColumnFilters(column),
  );
}

class $$ProjectsTableOrderingComposer
    extends Composer<_$AppDatabase, $ProjectsTable> {
  $$ProjectsTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get name => $composableBuilder(
    column: $table.name,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$ProjectsTableAnnotationComposer
    extends Composer<_$AppDatabase, $ProjectsTable> {
  $$ProjectsTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get id =>
      $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get name =>
      $composableBuilder(column: $table.name, builder: (column) => column);
}

class $$ProjectsTableTableManager
    extends
        RootTableManager<
          _$AppDatabase,
          $ProjectsTable,
          ProjectRow,
          $$ProjectsTableFilterComposer,
          $$ProjectsTableOrderingComposer,
          $$ProjectsTableAnnotationComposer,
          $$ProjectsTableCreateCompanionBuilder,
          $$ProjectsTableUpdateCompanionBuilder,
          (
            ProjectRow,
            BaseReferences<_$AppDatabase, $ProjectsTable, ProjectRow>,
          ),
          ProjectRow,
          PrefetchHooks Function()
        > {
  $$ProjectsTableTableManager(_$AppDatabase db, $ProjectsTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$ProjectsTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$ProjectsTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$ProjectsTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback: ({
            Value<String> id = const Value.absent(),
            Value<String> name = const Value.absent(),
            Value<int> rowid = const Value.absent(),
          }) => ProjectsCompanion(id: id, name: name, rowid: rowid),
          createCompanionCallback: ({
            required String id,
            required String name,
            Value<int> rowid = const Value.absent(),
          }) => ProjectsCompanion.insert(id: id, name: name, rowid: rowid),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$ProjectsTable, ProjectRow>(table),
                  BaseReferences<_$AppDatabase, $ProjectsTable, ProjectRow>(
                    db,
                    table,
                    e,
                  ),
                ),
              )
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$ProjectsTableProcessedTableManager =
    ProcessedTableManager<
      _$AppDatabase,
      $ProjectsTable,
      ProjectRow,
      $$ProjectsTableFilterComposer,
      $$ProjectsTableOrderingComposer,
      $$ProjectsTableAnnotationComposer,
      $$ProjectsTableCreateCompanionBuilder,
      $$ProjectsTableUpdateCompanionBuilder,
      (ProjectRow, BaseReferences<_$AppDatabase, $ProjectsTable, ProjectRow>),
      ProjectRow,
      PrefetchHooks Function()
    >;
typedef $$ConfigVersionsTableCreateCompanionBuilder =
    ConfigVersionsCompanion Function({
      required String projectId,
      required int version,
      required String document,
      Value<String?> etag,
      Value<int> rowid,
    });
typedef $$ConfigVersionsTableUpdateCompanionBuilder =
    ConfigVersionsCompanion Function({
      Value<String> projectId,
      Value<int> version,
      Value<String> document,
      Value<String?> etag,
      Value<int> rowid,
    });

class $$ConfigVersionsTableFilterComposer
    extends Composer<_$AppDatabase, $ConfigVersionsTable> {
  $$ConfigVersionsTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get projectId => $composableBuilder(
    column: $table.projectId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get version => $composableBuilder(
    column: $table.version,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get document => $composableBuilder(
    column: $table.document,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get etag => $composableBuilder(
    column: $table.etag,
    builder: (column) => ColumnFilters(column),
  );
}

class $$ConfigVersionsTableOrderingComposer
    extends Composer<_$AppDatabase, $ConfigVersionsTable> {
  $$ConfigVersionsTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get projectId => $composableBuilder(
    column: $table.projectId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get version => $composableBuilder(
    column: $table.version,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get document => $composableBuilder(
    column: $table.document,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get etag => $composableBuilder(
    column: $table.etag,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$ConfigVersionsTableAnnotationComposer
    extends Composer<_$AppDatabase, $ConfigVersionsTable> {
  $$ConfigVersionsTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get projectId =>
      $composableBuilder(column: $table.projectId, builder: (column) => column);

  GeneratedColumn<int> get version =>
      $composableBuilder(column: $table.version, builder: (column) => column);

  GeneratedColumn<String> get document =>
      $composableBuilder(column: $table.document, builder: (column) => column);

  GeneratedColumn<String> get etag =>
      $composableBuilder(column: $table.etag, builder: (column) => column);
}

class $$ConfigVersionsTableTableManager
    extends
        RootTableManager<
          _$AppDatabase,
          $ConfigVersionsTable,
          ConfigVersionRow,
          $$ConfigVersionsTableFilterComposer,
          $$ConfigVersionsTableOrderingComposer,
          $$ConfigVersionsTableAnnotationComposer,
          $$ConfigVersionsTableCreateCompanionBuilder,
          $$ConfigVersionsTableUpdateCompanionBuilder,
          (
            ConfigVersionRow,
            BaseReferences<
              _$AppDatabase,
              $ConfigVersionsTable,
              ConfigVersionRow
            >,
          ),
          ConfigVersionRow,
          PrefetchHooks Function()
        > {
  $$ConfigVersionsTableTableManager(
    _$AppDatabase db,
    $ConfigVersionsTable table,
  ) : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$ConfigVersionsTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$ConfigVersionsTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$ConfigVersionsTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> projectId = const Value.absent(),
                Value<int> version = const Value.absent(),
                Value<String> document = const Value.absent(),
                Value<String?> etag = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => ConfigVersionsCompanion(
                projectId: projectId,
                version: version,
                document: document,
                etag: etag,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String projectId,
                required int version,
                required String document,
                Value<String?> etag = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => ConfigVersionsCompanion.insert(
                projectId: projectId,
                version: version,
                document: document,
                etag: etag,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$ConfigVersionsTable, ConfigVersionRow>(table),
                  BaseReferences<
                    _$AppDatabase,
                    $ConfigVersionsTable,
                    ConfigVersionRow
                  >(db, table, e),
                ),
              )
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$ConfigVersionsTableProcessedTableManager =
    ProcessedTableManager<
      _$AppDatabase,
      $ConfigVersionsTable,
      ConfigVersionRow,
      $$ConfigVersionsTableFilterComposer,
      $$ConfigVersionsTableOrderingComposer,
      $$ConfigVersionsTableAnnotationComposer,
      $$ConfigVersionsTableCreateCompanionBuilder,
      $$ConfigVersionsTableUpdateCompanionBuilder,
      (
        ConfigVersionRow,
        BaseReferences<_$AppDatabase, $ConfigVersionsTable, ConfigVersionRow>,
      ),
      ConfigVersionRow,
      PrefetchHooks Function()
    >;
typedef $$OutletsTableCreateCompanionBuilder = OutletsCompanion Function({
  required String id,
  required String externalCode,
  required String name,
  Value<String?> publicName,
  Value<String?> address,
  Value<String?> city,
  Value<String?> region,
  Value<String?> chain,
  Value<String?> channel,
  Value<double?> latitude,
  Value<double?> longitude,
  Value<int?> geofenceRadiusM,
  required String timezone,
  required String attributes,
  required bool active,
  Value<bool> own,
  Value<int?> fetchGeneration,
  Value<int> rowid,
});
typedef $$OutletsTableUpdateCompanionBuilder = OutletsCompanion Function({
  Value<String> id,
  Value<String> externalCode,
  Value<String> name,
  Value<String?> publicName,
  Value<String?> address,
  Value<String?> city,
  Value<String?> region,
  Value<String?> chain,
  Value<String?> channel,
  Value<double?> latitude,
  Value<double?> longitude,
  Value<int?> geofenceRadiusM,
  Value<String> timezone,
  Value<String> attributes,
  Value<bool> active,
  Value<bool> own,
  Value<int?> fetchGeneration,
  Value<int> rowid,
});

class $$OutletsTableFilterComposer
    extends Composer<_$AppDatabase, $OutletsTable> {
  $$OutletsTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get externalCode => $composableBuilder(
    column: $table.externalCode,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get name => $composableBuilder(
    column: $table.name,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get publicName => $composableBuilder(
    column: $table.publicName,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get address => $composableBuilder(
    column: $table.address,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get city => $composableBuilder(
    column: $table.city,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get region => $composableBuilder(
    column: $table.region,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get chain => $composableBuilder(
    column: $table.chain,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get channel => $composableBuilder(
    column: $table.channel,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<double> get latitude => $composableBuilder(
    column: $table.latitude,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<double> get longitude => $composableBuilder(
    column: $table.longitude,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get geofenceRadiusM => $composableBuilder(
    column: $table.geofenceRadiusM,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get timezone => $composableBuilder(
    column: $table.timezone,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get attributes => $composableBuilder(
    column: $table.attributes,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<bool> get active => $composableBuilder(
    column: $table.active,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<bool> get own => $composableBuilder(
    column: $table.own,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => ColumnFilters(column),
  );
}

class $$OutletsTableOrderingComposer
    extends Composer<_$AppDatabase, $OutletsTable> {
  $$OutletsTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get externalCode => $composableBuilder(
    column: $table.externalCode,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get name => $composableBuilder(
    column: $table.name,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get publicName => $composableBuilder(
    column: $table.publicName,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get address => $composableBuilder(
    column: $table.address,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get city => $composableBuilder(
    column: $table.city,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get region => $composableBuilder(
    column: $table.region,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get chain => $composableBuilder(
    column: $table.chain,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get channel => $composableBuilder(
    column: $table.channel,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<double> get latitude => $composableBuilder(
    column: $table.latitude,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<double> get longitude => $composableBuilder(
    column: $table.longitude,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get geofenceRadiusM => $composableBuilder(
    column: $table.geofenceRadiusM,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get timezone => $composableBuilder(
    column: $table.timezone,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get attributes => $composableBuilder(
    column: $table.attributes,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<bool> get active => $composableBuilder(
    column: $table.active,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<bool> get own => $composableBuilder(
    column: $table.own,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$OutletsTableAnnotationComposer
    extends Composer<_$AppDatabase, $OutletsTable> {
  $$OutletsTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get id =>
      $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get externalCode => $composableBuilder(
    column: $table.externalCode,
    builder: (column) => column,
  );

  GeneratedColumn<String> get name =>
      $composableBuilder(column: $table.name, builder: (column) => column);

  GeneratedColumn<String> get publicName => $composableBuilder(
    column: $table.publicName,
    builder: (column) => column,
  );

  GeneratedColumn<String> get address =>
      $composableBuilder(column: $table.address, builder: (column) => column);

  GeneratedColumn<String> get city =>
      $composableBuilder(column: $table.city, builder: (column) => column);

  GeneratedColumn<String> get region =>
      $composableBuilder(column: $table.region, builder: (column) => column);

  GeneratedColumn<String> get chain =>
      $composableBuilder(column: $table.chain, builder: (column) => column);

  GeneratedColumn<String> get channel =>
      $composableBuilder(column: $table.channel, builder: (column) => column);

  GeneratedColumn<double> get latitude =>
      $composableBuilder(column: $table.latitude, builder: (column) => column);

  GeneratedColumn<double> get longitude =>
      $composableBuilder(column: $table.longitude, builder: (column) => column);

  GeneratedColumn<int> get geofenceRadiusM => $composableBuilder(
    column: $table.geofenceRadiusM,
    builder: (column) => column,
  );

  GeneratedColumn<String> get timezone =>
      $composableBuilder(column: $table.timezone, builder: (column) => column);

  GeneratedColumn<String> get attributes => $composableBuilder(
    column: $table.attributes,
    builder: (column) => column,
  );

  GeneratedColumn<bool> get active =>
      $composableBuilder(column: $table.active, builder: (column) => column);

  GeneratedColumn<bool> get own =>
      $composableBuilder(column: $table.own, builder: (column) => column);

  GeneratedColumn<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => column,
  );
}

class $$OutletsTableTableManager
    extends
        RootTableManager<
          _$AppDatabase,
          $OutletsTable,
          OutletRow,
          $$OutletsTableFilterComposer,
          $$OutletsTableOrderingComposer,
          $$OutletsTableAnnotationComposer,
          $$OutletsTableCreateCompanionBuilder,
          $$OutletsTableUpdateCompanionBuilder,
          (OutletRow, BaseReferences<_$AppDatabase, $OutletsTable, OutletRow>),
          OutletRow,
          PrefetchHooks Function()
        > {
  $$OutletsTableTableManager(_$AppDatabase db, $OutletsTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$OutletsTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$OutletsTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$OutletsTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> id = const Value.absent(),
                Value<String> externalCode = const Value.absent(),
                Value<String> name = const Value.absent(),
                Value<String?> publicName = const Value.absent(),
                Value<String?> address = const Value.absent(),
                Value<String?> city = const Value.absent(),
                Value<String?> region = const Value.absent(),
                Value<String?> chain = const Value.absent(),
                Value<String?> channel = const Value.absent(),
                Value<double?> latitude = const Value.absent(),
                Value<double?> longitude = const Value.absent(),
                Value<int?> geofenceRadiusM = const Value.absent(),
                Value<String> timezone = const Value.absent(),
                Value<String> attributes = const Value.absent(),
                Value<bool> active = const Value.absent(),
                Value<bool> own = const Value.absent(),
                Value<int?> fetchGeneration = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => OutletsCompanion(
                id: id,
                externalCode: externalCode,
                name: name,
                publicName: publicName,
                address: address,
                city: city,
                region: region,
                chain: chain,
                channel: channel,
                latitude: latitude,
                longitude: longitude,
                geofenceRadiusM: geofenceRadiusM,
                timezone: timezone,
                attributes: attributes,
                active: active,
                own: own,
                fetchGeneration: fetchGeneration,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String id,
                required String externalCode,
                required String name,
                Value<String?> publicName = const Value.absent(),
                Value<String?> address = const Value.absent(),
                Value<String?> city = const Value.absent(),
                Value<String?> region = const Value.absent(),
                Value<String?> chain = const Value.absent(),
                Value<String?> channel = const Value.absent(),
                Value<double?> latitude = const Value.absent(),
                Value<double?> longitude = const Value.absent(),
                Value<int?> geofenceRadiusM = const Value.absent(),
                required String timezone,
                required String attributes,
                required bool active,
                Value<bool> own = const Value.absent(),
                Value<int?> fetchGeneration = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => OutletsCompanion.insert(
                id: id,
                externalCode: externalCode,
                name: name,
                publicName: publicName,
                address: address,
                city: city,
                region: region,
                chain: chain,
                channel: channel,
                latitude: latitude,
                longitude: longitude,
                geofenceRadiusM: geofenceRadiusM,
                timezone: timezone,
                attributes: attributes,
                active: active,
                own: own,
                fetchGeneration: fetchGeneration,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$OutletsTable, OutletRow>(table),
                  BaseReferences<_$AppDatabase, $OutletsTable, OutletRow>(
                    db,
                    table,
                    e,
                  ),
                ),
              )
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$OutletsTableProcessedTableManager =
    ProcessedTableManager<
      _$AppDatabase,
      $OutletsTable,
      OutletRow,
      $$OutletsTableFilterComposer,
      $$OutletsTableOrderingComposer,
      $$OutletsTableAnnotationComposer,
      $$OutletsTableCreateCompanionBuilder,
      $$OutletsTableUpdateCompanionBuilder,
      (OutletRow, BaseReferences<_$AppDatabase, $OutletsTable, OutletRow>),
      OutletRow,
      PrefetchHooks Function()
    >;
typedef $$ProductsTableCreateCompanionBuilder = ProductsCompanion Function({
  required String id,
  required String externalCode,
  required String name,
  Value<String?> brand,
  Value<String?> category,
  required String attributes,
  Value<String> weightKg,
  Value<String?> vatRate,
  required bool active,
  Value<int?> fetchGeneration,
  Value<int> rowid,
});
typedef $$ProductsTableUpdateCompanionBuilder = ProductsCompanion Function({
  Value<String> id,
  Value<String> externalCode,
  Value<String> name,
  Value<String?> brand,
  Value<String?> category,
  Value<String> attributes,
  Value<String> weightKg,
  Value<String?> vatRate,
  Value<bool> active,
  Value<int?> fetchGeneration,
  Value<int> rowid,
});

class $$ProductsTableFilterComposer
    extends Composer<_$AppDatabase, $ProductsTable> {
  $$ProductsTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get externalCode => $composableBuilder(
    column: $table.externalCode,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get name => $composableBuilder(
    column: $table.name,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get brand => $composableBuilder(
    column: $table.brand,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get category => $composableBuilder(
    column: $table.category,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get attributes => $composableBuilder(
    column: $table.attributes,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get weightKg => $composableBuilder(
    column: $table.weightKg,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get vatRate => $composableBuilder(
    column: $table.vatRate,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<bool> get active => $composableBuilder(
    column: $table.active,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => ColumnFilters(column),
  );
}

class $$ProductsTableOrderingComposer
    extends Composer<_$AppDatabase, $ProductsTable> {
  $$ProductsTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get externalCode => $composableBuilder(
    column: $table.externalCode,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get name => $composableBuilder(
    column: $table.name,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get brand => $composableBuilder(
    column: $table.brand,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get category => $composableBuilder(
    column: $table.category,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get attributes => $composableBuilder(
    column: $table.attributes,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get weightKg => $composableBuilder(
    column: $table.weightKg,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get vatRate => $composableBuilder(
    column: $table.vatRate,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<bool> get active => $composableBuilder(
    column: $table.active,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$ProductsTableAnnotationComposer
    extends Composer<_$AppDatabase, $ProductsTable> {
  $$ProductsTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get id =>
      $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get externalCode => $composableBuilder(
    column: $table.externalCode,
    builder: (column) => column,
  );

  GeneratedColumn<String> get name =>
      $composableBuilder(column: $table.name, builder: (column) => column);

  GeneratedColumn<String> get brand =>
      $composableBuilder(column: $table.brand, builder: (column) => column);

  GeneratedColumn<String> get category =>
      $composableBuilder(column: $table.category, builder: (column) => column);

  GeneratedColumn<String> get attributes => $composableBuilder(
    column: $table.attributes,
    builder: (column) => column,
  );

  GeneratedColumn<String> get weightKg =>
      $composableBuilder(column: $table.weightKg, builder: (column) => column);

  GeneratedColumn<String> get vatRate =>
      $composableBuilder(column: $table.vatRate, builder: (column) => column);

  GeneratedColumn<bool> get active =>
      $composableBuilder(column: $table.active, builder: (column) => column);

  GeneratedColumn<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => column,
  );
}

class $$ProductsTableTableManager
    extends
        RootTableManager<
          _$AppDatabase,
          $ProductsTable,
          ProductRow,
          $$ProductsTableFilterComposer,
          $$ProductsTableOrderingComposer,
          $$ProductsTableAnnotationComposer,
          $$ProductsTableCreateCompanionBuilder,
          $$ProductsTableUpdateCompanionBuilder,
          (
            ProductRow,
            BaseReferences<_$AppDatabase, $ProductsTable, ProductRow>,
          ),
          ProductRow,
          PrefetchHooks Function()
        > {
  $$ProductsTableTableManager(_$AppDatabase db, $ProductsTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$ProductsTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$ProductsTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$ProductsTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> id = const Value.absent(),
                Value<String> externalCode = const Value.absent(),
                Value<String> name = const Value.absent(),
                Value<String?> brand = const Value.absent(),
                Value<String?> category = const Value.absent(),
                Value<String> attributes = const Value.absent(),
                Value<String> weightKg = const Value.absent(),
                Value<String?> vatRate = const Value.absent(),
                Value<bool> active = const Value.absent(),
                Value<int?> fetchGeneration = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => ProductsCompanion(
                id: id,
                externalCode: externalCode,
                name: name,
                brand: brand,
                category: category,
                attributes: attributes,
                weightKg: weightKg,
                vatRate: vatRate,
                active: active,
                fetchGeneration: fetchGeneration,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String id,
                required String externalCode,
                required String name,
                Value<String?> brand = const Value.absent(),
                Value<String?> category = const Value.absent(),
                required String attributes,
                Value<String> weightKg = const Value.absent(),
                Value<String?> vatRate = const Value.absent(),
                required bool active,
                Value<int?> fetchGeneration = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => ProductsCompanion.insert(
                id: id,
                externalCode: externalCode,
                name: name,
                brand: brand,
                category: category,
                attributes: attributes,
                weightKg: weightKg,
                vatRate: vatRate,
                active: active,
                fetchGeneration: fetchGeneration,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$ProductsTable, ProductRow>(table),
                  BaseReferences<_$AppDatabase, $ProductsTable, ProductRow>(
                    db,
                    table,
                    e,
                  ),
                ),
              )
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$ProductsTableProcessedTableManager =
    ProcessedTableManager<
      _$AppDatabase,
      $ProductsTable,
      ProductRow,
      $$ProductsTableFilterComposer,
      $$ProductsTableOrderingComposer,
      $$ProductsTableAnnotationComposer,
      $$ProductsTableCreateCompanionBuilder,
      $$ProductsTableUpdateCompanionBuilder,
      (ProductRow, BaseReferences<_$AppDatabase, $ProductsTable, ProductRow>),
      ProductRow,
      PrefetchHooks Function()
    >;
typedef $$ProductListsTableCreateCompanionBuilder =
    ProductListsCompanion Function({
      required String id,
      required String key,
      required String name,
      required String kind,
      required bool active,
      required String productIds,
      Value<int?> fetchGeneration,
      Value<int> rowid,
    });
typedef $$ProductListsTableUpdateCompanionBuilder =
    ProductListsCompanion Function({
      Value<String> id,
      Value<String> key,
      Value<String> name,
      Value<String> kind,
      Value<bool> active,
      Value<String> productIds,
      Value<int?> fetchGeneration,
      Value<int> rowid,
    });

class $$ProductListsTableFilterComposer
    extends Composer<_$AppDatabase, $ProductListsTable> {
  $$ProductListsTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get key => $composableBuilder(
    column: $table.key,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get name => $composableBuilder(
    column: $table.name,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get kind => $composableBuilder(
    column: $table.kind,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<bool> get active => $composableBuilder(
    column: $table.active,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get productIds => $composableBuilder(
    column: $table.productIds,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => ColumnFilters(column),
  );
}

class $$ProductListsTableOrderingComposer
    extends Composer<_$AppDatabase, $ProductListsTable> {
  $$ProductListsTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get key => $composableBuilder(
    column: $table.key,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get name => $composableBuilder(
    column: $table.name,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get kind => $composableBuilder(
    column: $table.kind,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<bool> get active => $composableBuilder(
    column: $table.active,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get productIds => $composableBuilder(
    column: $table.productIds,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$ProductListsTableAnnotationComposer
    extends Composer<_$AppDatabase, $ProductListsTable> {
  $$ProductListsTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get id =>
      $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get key =>
      $composableBuilder(column: $table.key, builder: (column) => column);

  GeneratedColumn<String> get name =>
      $composableBuilder(column: $table.name, builder: (column) => column);

  GeneratedColumn<String> get kind =>
      $composableBuilder(column: $table.kind, builder: (column) => column);

  GeneratedColumn<bool> get active =>
      $composableBuilder(column: $table.active, builder: (column) => column);

  GeneratedColumn<String> get productIds => $composableBuilder(
    column: $table.productIds,
    builder: (column) => column,
  );

  GeneratedColumn<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => column,
  );
}

class $$ProductListsTableTableManager
    extends
        RootTableManager<
          _$AppDatabase,
          $ProductListsTable,
          ProductListRow,
          $$ProductListsTableFilterComposer,
          $$ProductListsTableOrderingComposer,
          $$ProductListsTableAnnotationComposer,
          $$ProductListsTableCreateCompanionBuilder,
          $$ProductListsTableUpdateCompanionBuilder,
          (
            ProductListRow,
            BaseReferences<_$AppDatabase, $ProductListsTable, ProductListRow>,
          ),
          ProductListRow,
          PrefetchHooks Function()
        > {
  $$ProductListsTableTableManager(_$AppDatabase db, $ProductListsTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$ProductListsTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$ProductListsTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$ProductListsTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> id = const Value.absent(),
                Value<String> key = const Value.absent(),
                Value<String> name = const Value.absent(),
                Value<String> kind = const Value.absent(),
                Value<bool> active = const Value.absent(),
                Value<String> productIds = const Value.absent(),
                Value<int?> fetchGeneration = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => ProductListsCompanion(
                id: id,
                key: key,
                name: name,
                kind: kind,
                active: active,
                productIds: productIds,
                fetchGeneration: fetchGeneration,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String id,
                required String key,
                required String name,
                required String kind,
                required bool active,
                required String productIds,
                Value<int?> fetchGeneration = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => ProductListsCompanion.insert(
                id: id,
                key: key,
                name: name,
                kind: kind,
                active: active,
                productIds: productIds,
                fetchGeneration: fetchGeneration,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$ProductListsTable, ProductListRow>(table),
                  BaseReferences<
                    _$AppDatabase,
                    $ProductListsTable,
                    ProductListRow
                  >(db, table, e),
                ),
              )
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$ProductListsTableProcessedTableManager =
    ProcessedTableManager<
      _$AppDatabase,
      $ProductListsTable,
      ProductListRow,
      $$ProductListsTableFilterComposer,
      $$ProductListsTableOrderingComposer,
      $$ProductListsTableAnnotationComposer,
      $$ProductListsTableCreateCompanionBuilder,
      $$ProductListsTableUpdateCompanionBuilder,
      (
        ProductListRow,
        BaseReferences<_$AppDatabase, $ProductListsTable, ProductListRow>,
      ),
      ProductListRow,
      PrefetchHooks Function()
    >;
typedef $$OutletAssortmentTableCreateCompanionBuilder =
    OutletAssortmentCompanion Function({
      required String id,
      required String listId,
      required String outletId,
      required String productId,
      Value<int?> fetchGeneration,
      Value<int> rowid,
    });
typedef $$OutletAssortmentTableUpdateCompanionBuilder =
    OutletAssortmentCompanion Function({
      Value<String> id,
      Value<String> listId,
      Value<String> outletId,
      Value<String> productId,
      Value<int?> fetchGeneration,
      Value<int> rowid,
    });

class $$OutletAssortmentTableFilterComposer
    extends Composer<_$AppDatabase, $OutletAssortmentTable> {
  $$OutletAssortmentTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get listId => $composableBuilder(
    column: $table.listId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get outletId => $composableBuilder(
    column: $table.outletId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get productId => $composableBuilder(
    column: $table.productId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => ColumnFilters(column),
  );
}

class $$OutletAssortmentTableOrderingComposer
    extends Composer<_$AppDatabase, $OutletAssortmentTable> {
  $$OutletAssortmentTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get listId => $composableBuilder(
    column: $table.listId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get outletId => $composableBuilder(
    column: $table.outletId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get productId => $composableBuilder(
    column: $table.productId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$OutletAssortmentTableAnnotationComposer
    extends Composer<_$AppDatabase, $OutletAssortmentTable> {
  $$OutletAssortmentTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get id =>
      $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get listId =>
      $composableBuilder(column: $table.listId, builder: (column) => column);

  GeneratedColumn<String> get outletId =>
      $composableBuilder(column: $table.outletId, builder: (column) => column);

  GeneratedColumn<String> get productId =>
      $composableBuilder(column: $table.productId, builder: (column) => column);

  GeneratedColumn<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => column,
  );
}

class $$OutletAssortmentTableTableManager
    extends
        RootTableManager<
          _$AppDatabase,
          $OutletAssortmentTable,
          AssortmentRow,
          $$OutletAssortmentTableFilterComposer,
          $$OutletAssortmentTableOrderingComposer,
          $$OutletAssortmentTableAnnotationComposer,
          $$OutletAssortmentTableCreateCompanionBuilder,
          $$OutletAssortmentTableUpdateCompanionBuilder,
          (
            AssortmentRow,
            BaseReferences<
              _$AppDatabase,
              $OutletAssortmentTable,
              AssortmentRow
            >,
          ),
          AssortmentRow,
          PrefetchHooks Function()
        > {
  $$OutletAssortmentTableTableManager(
    _$AppDatabase db,
    $OutletAssortmentTable table,
  ) : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$OutletAssortmentTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$OutletAssortmentTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$OutletAssortmentTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> id = const Value.absent(),
                Value<String> listId = const Value.absent(),
                Value<String> outletId = const Value.absent(),
                Value<String> productId = const Value.absent(),
                Value<int?> fetchGeneration = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => OutletAssortmentCompanion(
                id: id,
                listId: listId,
                outletId: outletId,
                productId: productId,
                fetchGeneration: fetchGeneration,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String id,
                required String listId,
                required String outletId,
                required String productId,
                Value<int?> fetchGeneration = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => OutletAssortmentCompanion.insert(
                id: id,
                listId: listId,
                outletId: outletId,
                productId: productId,
                fetchGeneration: fetchGeneration,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$OutletAssortmentTable, AssortmentRow>(table),
                  BaseReferences<
                    _$AppDatabase,
                    $OutletAssortmentTable,
                    AssortmentRow
                  >(db, table, e),
                ),
              )
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$OutletAssortmentTableProcessedTableManager =
    ProcessedTableManager<
      _$AppDatabase,
      $OutletAssortmentTable,
      AssortmentRow,
      $$OutletAssortmentTableFilterComposer,
      $$OutletAssortmentTableOrderingComposer,
      $$OutletAssortmentTableAnnotationComposer,
      $$OutletAssortmentTableCreateCompanionBuilder,
      $$OutletAssortmentTableUpdateCompanionBuilder,
      (
        AssortmentRow,
        BaseReferences<_$AppDatabase, $OutletAssortmentTable, AssortmentRow>,
      ),
      AssortmentRow,
      PrefetchHooks Function()
    >;
typedef $$VisitPlansTableCreateCompanionBuilder = VisitPlansCompanion Function({
  required String id,
  Value<String?> userId,
  required String outletId,
  required String date,
  Value<String?> templateKey,
  Value<int?> position,
  Value<int?> fetchGeneration,
  Value<int> rowid,
});
typedef $$VisitPlansTableUpdateCompanionBuilder = VisitPlansCompanion Function({
  Value<String> id,
  Value<String?> userId,
  Value<String> outletId,
  Value<String> date,
  Value<String?> templateKey,
  Value<int?> position,
  Value<int?> fetchGeneration,
  Value<int> rowid,
});

class $$VisitPlansTableFilterComposer
    extends Composer<_$AppDatabase, $VisitPlansTable> {
  $$VisitPlansTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get userId => $composableBuilder(
    column: $table.userId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get outletId => $composableBuilder(
    column: $table.outletId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get date => $composableBuilder(
    column: $table.date,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get templateKey => $composableBuilder(
    column: $table.templateKey,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get position => $composableBuilder(
    column: $table.position,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => ColumnFilters(column),
  );
}

class $$VisitPlansTableOrderingComposer
    extends Composer<_$AppDatabase, $VisitPlansTable> {
  $$VisitPlansTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get userId => $composableBuilder(
    column: $table.userId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get outletId => $composableBuilder(
    column: $table.outletId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get date => $composableBuilder(
    column: $table.date,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get templateKey => $composableBuilder(
    column: $table.templateKey,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get position => $composableBuilder(
    column: $table.position,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$VisitPlansTableAnnotationComposer
    extends Composer<_$AppDatabase, $VisitPlansTable> {
  $$VisitPlansTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get id =>
      $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get userId =>
      $composableBuilder(column: $table.userId, builder: (column) => column);

  GeneratedColumn<String> get outletId =>
      $composableBuilder(column: $table.outletId, builder: (column) => column);

  GeneratedColumn<String> get date =>
      $composableBuilder(column: $table.date, builder: (column) => column);

  GeneratedColumn<String> get templateKey => $composableBuilder(
    column: $table.templateKey,
    builder: (column) => column,
  );

  GeneratedColumn<int> get position =>
      $composableBuilder(column: $table.position, builder: (column) => column);

  GeneratedColumn<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => column,
  );
}

class $$VisitPlansTableTableManager
    extends
        RootTableManager<
          _$AppDatabase,
          $VisitPlansTable,
          PlannedVisitRow,
          $$VisitPlansTableFilterComposer,
          $$VisitPlansTableOrderingComposer,
          $$VisitPlansTableAnnotationComposer,
          $$VisitPlansTableCreateCompanionBuilder,
          $$VisitPlansTableUpdateCompanionBuilder,
          (
            PlannedVisitRow,
            BaseReferences<_$AppDatabase, $VisitPlansTable, PlannedVisitRow>,
          ),
          PlannedVisitRow,
          PrefetchHooks Function()
        > {
  $$VisitPlansTableTableManager(_$AppDatabase db, $VisitPlansTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$VisitPlansTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$VisitPlansTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$VisitPlansTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> id = const Value.absent(),
                Value<String?> userId = const Value.absent(),
                Value<String> outletId = const Value.absent(),
                Value<String> date = const Value.absent(),
                Value<String?> templateKey = const Value.absent(),
                Value<int?> position = const Value.absent(),
                Value<int?> fetchGeneration = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => VisitPlansCompanion(
                id: id,
                userId: userId,
                outletId: outletId,
                date: date,
                templateKey: templateKey,
                position: position,
                fetchGeneration: fetchGeneration,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String id,
                Value<String?> userId = const Value.absent(),
                required String outletId,
                required String date,
                Value<String?> templateKey = const Value.absent(),
                Value<int?> position = const Value.absent(),
                Value<int?> fetchGeneration = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => VisitPlansCompanion.insert(
                id: id,
                userId: userId,
                outletId: outletId,
                date: date,
                templateKey: templateKey,
                position: position,
                fetchGeneration: fetchGeneration,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$VisitPlansTable, PlannedVisitRow>(table),
                  BaseReferences<
                    _$AppDatabase,
                    $VisitPlansTable,
                    PlannedVisitRow
                  >(db, table, e),
                ),
              )
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$VisitPlansTableProcessedTableManager =
    ProcessedTableManager<
      _$AppDatabase,
      $VisitPlansTable,
      PlannedVisitRow,
      $$VisitPlansTableFilterComposer,
      $$VisitPlansTableOrderingComposer,
      $$VisitPlansTableAnnotationComposer,
      $$VisitPlansTableCreateCompanionBuilder,
      $$VisitPlansTableUpdateCompanionBuilder,
      (
        PlannedVisitRow,
        BaseReferences<_$AppDatabase, $VisitPlansTable, PlannedVisitRow>,
      ),
      PlannedVisitRow,
      PrefetchHooks Function()
    >;
typedef $$LastPricesTableCreateCompanionBuilder = LastPricesCompanion Function({
  required String outletId,
  required String productId,
  required String questionKey,
  required String value,
  required String date,
  Value<int?> fetchGeneration,
  Value<int> rowid,
});
typedef $$LastPricesTableUpdateCompanionBuilder = LastPricesCompanion Function({
  Value<String> outletId,
  Value<String> productId,
  Value<String> questionKey,
  Value<String> value,
  Value<String> date,
  Value<int?> fetchGeneration,
  Value<int> rowid,
});

class $$LastPricesTableFilterComposer
    extends Composer<_$AppDatabase, $LastPricesTable> {
  $$LastPricesTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get outletId => $composableBuilder(
    column: $table.outletId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get productId => $composableBuilder(
    column: $table.productId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get questionKey => $composableBuilder(
    column: $table.questionKey,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get value => $composableBuilder(
    column: $table.value,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get date => $composableBuilder(
    column: $table.date,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => ColumnFilters(column),
  );
}

class $$LastPricesTableOrderingComposer
    extends Composer<_$AppDatabase, $LastPricesTable> {
  $$LastPricesTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get outletId => $composableBuilder(
    column: $table.outletId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get productId => $composableBuilder(
    column: $table.productId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get questionKey => $composableBuilder(
    column: $table.questionKey,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get value => $composableBuilder(
    column: $table.value,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get date => $composableBuilder(
    column: $table.date,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$LastPricesTableAnnotationComposer
    extends Composer<_$AppDatabase, $LastPricesTable> {
  $$LastPricesTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get outletId =>
      $composableBuilder(column: $table.outletId, builder: (column) => column);

  GeneratedColumn<String> get productId =>
      $composableBuilder(column: $table.productId, builder: (column) => column);

  GeneratedColumn<String> get questionKey => $composableBuilder(
    column: $table.questionKey,
    builder: (column) => column,
  );

  GeneratedColumn<String> get value =>
      $composableBuilder(column: $table.value, builder: (column) => column);

  GeneratedColumn<String> get date =>
      $composableBuilder(column: $table.date, builder: (column) => column);

  GeneratedColumn<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => column,
  );
}

class $$LastPricesTableTableManager
    extends
        RootTableManager<
          _$AppDatabase,
          $LastPricesTable,
          LastPriceRow,
          $$LastPricesTableFilterComposer,
          $$LastPricesTableOrderingComposer,
          $$LastPricesTableAnnotationComposer,
          $$LastPricesTableCreateCompanionBuilder,
          $$LastPricesTableUpdateCompanionBuilder,
          (
            LastPriceRow,
            BaseReferences<_$AppDatabase, $LastPricesTable, LastPriceRow>,
          ),
          LastPriceRow,
          PrefetchHooks Function()
        > {
  $$LastPricesTableTableManager(_$AppDatabase db, $LastPricesTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$LastPricesTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$LastPricesTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$LastPricesTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> outletId = const Value.absent(),
                Value<String> productId = const Value.absent(),
                Value<String> questionKey = const Value.absent(),
                Value<String> value = const Value.absent(),
                Value<String> date = const Value.absent(),
                Value<int?> fetchGeneration = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => LastPricesCompanion(
                outletId: outletId,
                productId: productId,
                questionKey: questionKey,
                value: value,
                date: date,
                fetchGeneration: fetchGeneration,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String outletId,
                required String productId,
                required String questionKey,
                required String value,
                required String date,
                Value<int?> fetchGeneration = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => LastPricesCompanion.insert(
                outletId: outletId,
                productId: productId,
                questionKey: questionKey,
                value: value,
                date: date,
                fetchGeneration: fetchGeneration,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$LastPricesTable, LastPriceRow>(table),
                  BaseReferences<_$AppDatabase, $LastPricesTable, LastPriceRow>(
                    db,
                    table,
                    e,
                  ),
                ),
              )
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$LastPricesTableProcessedTableManager =
    ProcessedTableManager<
      _$AppDatabase,
      $LastPricesTable,
      LastPriceRow,
      $$LastPricesTableFilterComposer,
      $$LastPricesTableOrderingComposer,
      $$LastPricesTableAnnotationComposer,
      $$LastPricesTableCreateCompanionBuilder,
      $$LastPricesTableUpdateCompanionBuilder,
      (
        LastPriceRow,
        BaseReferences<_$AppDatabase, $LastPricesTable, LastPriceRow>,
      ),
      LastPriceRow,
      PrefetchHooks Function()
    >;
typedef $$VisitTasksTableCreateCompanionBuilder = VisitTasksCompanion Function({
  required String id,
  required String assigneeId,
  required String authorId,
  required String outletId,
  required String dueDate,
  required DateTime expiresAt,
  required String description,
  required bool photoRequired,
  required TaskStatus status,
  Value<DateTime?> doneAt,
  Value<String?> examplePhotoId,
  required bool examplePhotoUploaded,
  Value<String?> examplePath,
  Value<int?> fetchGeneration,
  Value<int> rowid,
});
typedef $$VisitTasksTableUpdateCompanionBuilder = VisitTasksCompanion Function({
  Value<String> id,
  Value<String> assigneeId,
  Value<String> authorId,
  Value<String> outletId,
  Value<String> dueDate,
  Value<DateTime> expiresAt,
  Value<String> description,
  Value<bool> photoRequired,
  Value<TaskStatus> status,
  Value<DateTime?> doneAt,
  Value<String?> examplePhotoId,
  Value<bool> examplePhotoUploaded,
  Value<String?> examplePath,
  Value<int?> fetchGeneration,
  Value<int> rowid,
});

class $$VisitTasksTableFilterComposer
    extends Composer<_$AppDatabase, $VisitTasksTable> {
  $$VisitTasksTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get assigneeId => $composableBuilder(
    column: $table.assigneeId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get authorId => $composableBuilder(
    column: $table.authorId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get outletId => $composableBuilder(
    column: $table.outletId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get dueDate => $composableBuilder(
    column: $table.dueDate,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<DateTime> get expiresAt => $composableBuilder(
    column: $table.expiresAt,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get description => $composableBuilder(
    column: $table.description,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<bool> get photoRequired => $composableBuilder(
    column: $table.photoRequired,
    builder: (column) => ColumnFilters(column),
  );

  ColumnWithTypeConverterFilters<TaskStatus, TaskStatus, String> get status =>
      $composableBuilder(
        column: $table.status,
        builder: (column) => ColumnWithTypeConverterFilters(column),
      );

  ColumnFilters<DateTime> get doneAt => $composableBuilder(
    column: $table.doneAt,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get examplePhotoId => $composableBuilder(
    column: $table.examplePhotoId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<bool> get examplePhotoUploaded => $composableBuilder(
    column: $table.examplePhotoUploaded,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get examplePath => $composableBuilder(
    column: $table.examplePath,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => ColumnFilters(column),
  );
}

class $$VisitTasksTableOrderingComposer
    extends Composer<_$AppDatabase, $VisitTasksTable> {
  $$VisitTasksTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get assigneeId => $composableBuilder(
    column: $table.assigneeId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get authorId => $composableBuilder(
    column: $table.authorId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get outletId => $composableBuilder(
    column: $table.outletId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get dueDate => $composableBuilder(
    column: $table.dueDate,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<DateTime> get expiresAt => $composableBuilder(
    column: $table.expiresAt,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get description => $composableBuilder(
    column: $table.description,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<bool> get photoRequired => $composableBuilder(
    column: $table.photoRequired,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get status => $composableBuilder(
    column: $table.status,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<DateTime> get doneAt => $composableBuilder(
    column: $table.doneAt,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get examplePhotoId => $composableBuilder(
    column: $table.examplePhotoId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<bool> get examplePhotoUploaded => $composableBuilder(
    column: $table.examplePhotoUploaded,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get examplePath => $composableBuilder(
    column: $table.examplePath,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$VisitTasksTableAnnotationComposer
    extends Composer<_$AppDatabase, $VisitTasksTable> {
  $$VisitTasksTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get id =>
      $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get assigneeId => $composableBuilder(
    column: $table.assigneeId,
    builder: (column) => column,
  );

  GeneratedColumn<String> get authorId =>
      $composableBuilder(column: $table.authorId, builder: (column) => column);

  GeneratedColumn<String> get outletId =>
      $composableBuilder(column: $table.outletId, builder: (column) => column);

  GeneratedColumn<String> get dueDate =>
      $composableBuilder(column: $table.dueDate, builder: (column) => column);

  GeneratedColumn<DateTime> get expiresAt =>
      $composableBuilder(column: $table.expiresAt, builder: (column) => column);

  GeneratedColumn<String> get description => $composableBuilder(
    column: $table.description,
    builder: (column) => column,
  );

  GeneratedColumn<bool> get photoRequired => $composableBuilder(
    column: $table.photoRequired,
    builder: (column) => column,
  );

  GeneratedColumnWithTypeConverter<TaskStatus, String> get status =>
      $composableBuilder(column: $table.status, builder: (column) => column);

  GeneratedColumn<DateTime> get doneAt =>
      $composableBuilder(column: $table.doneAt, builder: (column) => column);

  GeneratedColumn<String> get examplePhotoId => $composableBuilder(
    column: $table.examplePhotoId,
    builder: (column) => column,
  );

  GeneratedColumn<bool> get examplePhotoUploaded => $composableBuilder(
    column: $table.examplePhotoUploaded,
    builder: (column) => column,
  );

  GeneratedColumn<String> get examplePath => $composableBuilder(
    column: $table.examplePath,
    builder: (column) => column,
  );

  GeneratedColumn<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => column,
  );
}

class $$VisitTasksTableTableManager
    extends
        RootTableManager<
          _$AppDatabase,
          $VisitTasksTable,
          TaskRow,
          $$VisitTasksTableFilterComposer,
          $$VisitTasksTableOrderingComposer,
          $$VisitTasksTableAnnotationComposer,
          $$VisitTasksTableCreateCompanionBuilder,
          $$VisitTasksTableUpdateCompanionBuilder,
          (TaskRow, BaseReferences<_$AppDatabase, $VisitTasksTable, TaskRow>),
          TaskRow,
          PrefetchHooks Function()
        > {
  $$VisitTasksTableTableManager(_$AppDatabase db, $VisitTasksTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$VisitTasksTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$VisitTasksTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$VisitTasksTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> id = const Value.absent(),
                Value<String> assigneeId = const Value.absent(),
                Value<String> authorId = const Value.absent(),
                Value<String> outletId = const Value.absent(),
                Value<String> dueDate = const Value.absent(),
                Value<DateTime> expiresAt = const Value.absent(),
                Value<String> description = const Value.absent(),
                Value<bool> photoRequired = const Value.absent(),
                Value<TaskStatus> status = const Value.absent(),
                Value<DateTime?> doneAt = const Value.absent(),
                Value<String?> examplePhotoId = const Value.absent(),
                Value<bool> examplePhotoUploaded = const Value.absent(),
                Value<String?> examplePath = const Value.absent(),
                Value<int?> fetchGeneration = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => VisitTasksCompanion(
                id: id,
                assigneeId: assigneeId,
                authorId: authorId,
                outletId: outletId,
                dueDate: dueDate,
                expiresAt: expiresAt,
                description: description,
                photoRequired: photoRequired,
                status: status,
                doneAt: doneAt,
                examplePhotoId: examplePhotoId,
                examplePhotoUploaded: examplePhotoUploaded,
                examplePath: examplePath,
                fetchGeneration: fetchGeneration,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String id,
                required String assigneeId,
                required String authorId,
                required String outletId,
                required String dueDate,
                required DateTime expiresAt,
                required String description,
                required bool photoRequired,
                required TaskStatus status,
                Value<DateTime?> doneAt = const Value.absent(),
                Value<String?> examplePhotoId = const Value.absent(),
                required bool examplePhotoUploaded,
                Value<String?> examplePath = const Value.absent(),
                Value<int?> fetchGeneration = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => VisitTasksCompanion.insert(
                id: id,
                assigneeId: assigneeId,
                authorId: authorId,
                outletId: outletId,
                dueDate: dueDate,
                expiresAt: expiresAt,
                description: description,
                photoRequired: photoRequired,
                status: status,
                doneAt: doneAt,
                examplePhotoId: examplePhotoId,
                examplePhotoUploaded: examplePhotoUploaded,
                examplePath: examplePath,
                fetchGeneration: fetchGeneration,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$VisitTasksTable, TaskRow>(table),
                  BaseReferences<_$AppDatabase, $VisitTasksTable, TaskRow>(
                    db,
                    table,
                    e,
                  ),
                ),
              )
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$VisitTasksTableProcessedTableManager =
    ProcessedTableManager<
      _$AppDatabase,
      $VisitTasksTable,
      TaskRow,
      $$VisitTasksTableFilterComposer,
      $$VisitTasksTableOrderingComposer,
      $$VisitTasksTableAnnotationComposer,
      $$VisitTasksTableCreateCompanionBuilder,
      $$VisitTasksTableUpdateCompanionBuilder,
      (TaskRow, BaseReferences<_$AppDatabase, $VisitTasksTable, TaskRow>),
      TaskRow,
      PrefetchHooks Function()
    >;
typedef $$TeamMembersTableCreateCompanionBuilder =
    TeamMembersCompanion Function({
      required String id,
      required String name,
      required TeamRole role,
      Value<String?> supervisorId,
      Value<int?> fetchGeneration,
      Value<int> rowid,
    });
typedef $$TeamMembersTableUpdateCompanionBuilder =
    TeamMembersCompanion Function({
      Value<String> id,
      Value<String> name,
      Value<TeamRole> role,
      Value<String?> supervisorId,
      Value<int?> fetchGeneration,
      Value<int> rowid,
    });

class $$TeamMembersTableFilterComposer
    extends Composer<_$AppDatabase, $TeamMembersTable> {
  $$TeamMembersTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get name => $composableBuilder(
    column: $table.name,
    builder: (column) => ColumnFilters(column),
  );

  ColumnWithTypeConverterFilters<TeamRole, TeamRole, String> get role =>
      $composableBuilder(
        column: $table.role,
        builder: (column) => ColumnWithTypeConverterFilters(column),
      );

  ColumnFilters<String> get supervisorId => $composableBuilder(
    column: $table.supervisorId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => ColumnFilters(column),
  );
}

class $$TeamMembersTableOrderingComposer
    extends Composer<_$AppDatabase, $TeamMembersTable> {
  $$TeamMembersTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get name => $composableBuilder(
    column: $table.name,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get role => $composableBuilder(
    column: $table.role,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get supervisorId => $composableBuilder(
    column: $table.supervisorId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$TeamMembersTableAnnotationComposer
    extends Composer<_$AppDatabase, $TeamMembersTable> {
  $$TeamMembersTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get id =>
      $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get name =>
      $composableBuilder(column: $table.name, builder: (column) => column);

  GeneratedColumnWithTypeConverter<TeamRole, String> get role =>
      $composableBuilder(column: $table.role, builder: (column) => column);

  GeneratedColumn<String> get supervisorId => $composableBuilder(
    column: $table.supervisorId,
    builder: (column) => column,
  );

  GeneratedColumn<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => column,
  );
}

class $$TeamMembersTableTableManager
    extends
        RootTableManager<
          _$AppDatabase,
          $TeamMembersTable,
          TeamMemberRow,
          $$TeamMembersTableFilterComposer,
          $$TeamMembersTableOrderingComposer,
          $$TeamMembersTableAnnotationComposer,
          $$TeamMembersTableCreateCompanionBuilder,
          $$TeamMembersTableUpdateCompanionBuilder,
          (
            TeamMemberRow,
            BaseReferences<_$AppDatabase, $TeamMembersTable, TeamMemberRow>,
          ),
          TeamMemberRow,
          PrefetchHooks Function()
        > {
  $$TeamMembersTableTableManager(_$AppDatabase db, $TeamMembersTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$TeamMembersTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$TeamMembersTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$TeamMembersTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> id = const Value.absent(),
                Value<String> name = const Value.absent(),
                Value<TeamRole> role = const Value.absent(),
                Value<String?> supervisorId = const Value.absent(),
                Value<int?> fetchGeneration = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => TeamMembersCompanion(
                id: id,
                name: name,
                role: role,
                supervisorId: supervisorId,
                fetchGeneration: fetchGeneration,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String id,
                required String name,
                required TeamRole role,
                Value<String?> supervisorId = const Value.absent(),
                Value<int?> fetchGeneration = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => TeamMembersCompanion.insert(
                id: id,
                name: name,
                role: role,
                supervisorId: supervisorId,
                fetchGeneration: fetchGeneration,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$TeamMembersTable, TeamMemberRow>(table),
                  BaseReferences<
                    _$AppDatabase,
                    $TeamMembersTable,
                    TeamMemberRow
                  >(db, table, e),
                ),
              )
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$TeamMembersTableProcessedTableManager =
    ProcessedTableManager<
      _$AppDatabase,
      $TeamMembersTable,
      TeamMemberRow,
      $$TeamMembersTableFilterComposer,
      $$TeamMembersTableOrderingComposer,
      $$TeamMembersTableAnnotationComposer,
      $$TeamMembersTableCreateCompanionBuilder,
      $$TeamMembersTableUpdateCompanionBuilder,
      (
        TeamMemberRow,
        BaseReferences<_$AppDatabase, $TeamMembersTable, TeamMemberRow>,
      ),
      TeamMemberRow,
      PrefetchHooks Function()
    >;
typedef $$TaskUploadsTableCreateCompanionBuilder =
    TaskUploadsCompanion Function({
      required String id,
      required String userId,
      required String projectId,
      required String assigneeId,
      required String outletId,
      required String dueDate,
      required String description,
      required bool photoRequired,
      Value<String?> examplePhotoId,
      Value<String?> examplePath,
      Value<int?> exampleSizeBytes,
      Value<String?> exampleSha256,
      required TaskUploadStatus status,
      Value<String?> rejection,
      Value<DateTime?> rejectedAt,
      required DateTime createdAt,
      Value<int> rowid,
    });
typedef $$TaskUploadsTableUpdateCompanionBuilder =
    TaskUploadsCompanion Function({
      Value<String> id,
      Value<String> userId,
      Value<String> projectId,
      Value<String> assigneeId,
      Value<String> outletId,
      Value<String> dueDate,
      Value<String> description,
      Value<bool> photoRequired,
      Value<String?> examplePhotoId,
      Value<String?> examplePath,
      Value<int?> exampleSizeBytes,
      Value<String?> exampleSha256,
      Value<TaskUploadStatus> status,
      Value<String?> rejection,
      Value<DateTime?> rejectedAt,
      Value<DateTime> createdAt,
      Value<int> rowid,
    });

class $$TaskUploadsTableFilterComposer
    extends Composer<_$AppDatabase, $TaskUploadsTable> {
  $$TaskUploadsTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get userId => $composableBuilder(
    column: $table.userId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get projectId => $composableBuilder(
    column: $table.projectId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get assigneeId => $composableBuilder(
    column: $table.assigneeId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get outletId => $composableBuilder(
    column: $table.outletId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get dueDate => $composableBuilder(
    column: $table.dueDate,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get description => $composableBuilder(
    column: $table.description,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<bool> get photoRequired => $composableBuilder(
    column: $table.photoRequired,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get examplePhotoId => $composableBuilder(
    column: $table.examplePhotoId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get examplePath => $composableBuilder(
    column: $table.examplePath,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get exampleSizeBytes => $composableBuilder(
    column: $table.exampleSizeBytes,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get exampleSha256 => $composableBuilder(
    column: $table.exampleSha256,
    builder: (column) => ColumnFilters(column),
  );

  ColumnWithTypeConverterFilters<TaskUploadStatus, TaskUploadStatus, String>
  get status => $composableBuilder(
    column: $table.status,
    builder: (column) => ColumnWithTypeConverterFilters(column),
  );

  ColumnFilters<String> get rejection => $composableBuilder(
    column: $table.rejection,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<DateTime> get rejectedAt => $composableBuilder(
    column: $table.rejectedAt,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<DateTime> get createdAt => $composableBuilder(
    column: $table.createdAt,
    builder: (column) => ColumnFilters(column),
  );
}

class $$TaskUploadsTableOrderingComposer
    extends Composer<_$AppDatabase, $TaskUploadsTable> {
  $$TaskUploadsTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get userId => $composableBuilder(
    column: $table.userId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get projectId => $composableBuilder(
    column: $table.projectId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get assigneeId => $composableBuilder(
    column: $table.assigneeId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get outletId => $composableBuilder(
    column: $table.outletId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get dueDate => $composableBuilder(
    column: $table.dueDate,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get description => $composableBuilder(
    column: $table.description,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<bool> get photoRequired => $composableBuilder(
    column: $table.photoRequired,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get examplePhotoId => $composableBuilder(
    column: $table.examplePhotoId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get examplePath => $composableBuilder(
    column: $table.examplePath,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get exampleSizeBytes => $composableBuilder(
    column: $table.exampleSizeBytes,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get exampleSha256 => $composableBuilder(
    column: $table.exampleSha256,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get status => $composableBuilder(
    column: $table.status,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get rejection => $composableBuilder(
    column: $table.rejection,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<DateTime> get rejectedAt => $composableBuilder(
    column: $table.rejectedAt,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<DateTime> get createdAt => $composableBuilder(
    column: $table.createdAt,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$TaskUploadsTableAnnotationComposer
    extends Composer<_$AppDatabase, $TaskUploadsTable> {
  $$TaskUploadsTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get id =>
      $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get userId =>
      $composableBuilder(column: $table.userId, builder: (column) => column);

  GeneratedColumn<String> get projectId =>
      $composableBuilder(column: $table.projectId, builder: (column) => column);

  GeneratedColumn<String> get assigneeId => $composableBuilder(
    column: $table.assigneeId,
    builder: (column) => column,
  );

  GeneratedColumn<String> get outletId =>
      $composableBuilder(column: $table.outletId, builder: (column) => column);

  GeneratedColumn<String> get dueDate =>
      $composableBuilder(column: $table.dueDate, builder: (column) => column);

  GeneratedColumn<String> get description => $composableBuilder(
    column: $table.description,
    builder: (column) => column,
  );

  GeneratedColumn<bool> get photoRequired => $composableBuilder(
    column: $table.photoRequired,
    builder: (column) => column,
  );

  GeneratedColumn<String> get examplePhotoId => $composableBuilder(
    column: $table.examplePhotoId,
    builder: (column) => column,
  );

  GeneratedColumn<String> get examplePath => $composableBuilder(
    column: $table.examplePath,
    builder: (column) => column,
  );

  GeneratedColumn<int> get exampleSizeBytes => $composableBuilder(
    column: $table.exampleSizeBytes,
    builder: (column) => column,
  );

  GeneratedColumn<String> get exampleSha256 => $composableBuilder(
    column: $table.exampleSha256,
    builder: (column) => column,
  );

  GeneratedColumnWithTypeConverter<TaskUploadStatus, String> get status =>
      $composableBuilder(column: $table.status, builder: (column) => column);

  GeneratedColumn<String> get rejection =>
      $composableBuilder(column: $table.rejection, builder: (column) => column);

  GeneratedColumn<DateTime> get rejectedAt => $composableBuilder(
    column: $table.rejectedAt,
    builder: (column) => column,
  );

  GeneratedColumn<DateTime> get createdAt =>
      $composableBuilder(column: $table.createdAt, builder: (column) => column);
}

class $$TaskUploadsTableTableManager
    extends
        RootTableManager<
          _$AppDatabase,
          $TaskUploadsTable,
          TaskUploadRow,
          $$TaskUploadsTableFilterComposer,
          $$TaskUploadsTableOrderingComposer,
          $$TaskUploadsTableAnnotationComposer,
          $$TaskUploadsTableCreateCompanionBuilder,
          $$TaskUploadsTableUpdateCompanionBuilder,
          (
            TaskUploadRow,
            BaseReferences<_$AppDatabase, $TaskUploadsTable, TaskUploadRow>,
          ),
          TaskUploadRow,
          PrefetchHooks Function()
        > {
  $$TaskUploadsTableTableManager(_$AppDatabase db, $TaskUploadsTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$TaskUploadsTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$TaskUploadsTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$TaskUploadsTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> id = const Value.absent(),
                Value<String> userId = const Value.absent(),
                Value<String> projectId = const Value.absent(),
                Value<String> assigneeId = const Value.absent(),
                Value<String> outletId = const Value.absent(),
                Value<String> dueDate = const Value.absent(),
                Value<String> description = const Value.absent(),
                Value<bool> photoRequired = const Value.absent(),
                Value<String?> examplePhotoId = const Value.absent(),
                Value<String?> examplePath = const Value.absent(),
                Value<int?> exampleSizeBytes = const Value.absent(),
                Value<String?> exampleSha256 = const Value.absent(),
                Value<TaskUploadStatus> status = const Value.absent(),
                Value<String?> rejection = const Value.absent(),
                Value<DateTime?> rejectedAt = const Value.absent(),
                Value<DateTime> createdAt = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => TaskUploadsCompanion(
                id: id,
                userId: userId,
                projectId: projectId,
                assigneeId: assigneeId,
                outletId: outletId,
                dueDate: dueDate,
                description: description,
                photoRequired: photoRequired,
                examplePhotoId: examplePhotoId,
                examplePath: examplePath,
                exampleSizeBytes: exampleSizeBytes,
                exampleSha256: exampleSha256,
                status: status,
                rejection: rejection,
                rejectedAt: rejectedAt,
                createdAt: createdAt,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String id,
                required String userId,
                required String projectId,
                required String assigneeId,
                required String outletId,
                required String dueDate,
                required String description,
                required bool photoRequired,
                Value<String?> examplePhotoId = const Value.absent(),
                Value<String?> examplePath = const Value.absent(),
                Value<int?> exampleSizeBytes = const Value.absent(),
                Value<String?> exampleSha256 = const Value.absent(),
                required TaskUploadStatus status,
                Value<String?> rejection = const Value.absent(),
                Value<DateTime?> rejectedAt = const Value.absent(),
                required DateTime createdAt,
                Value<int> rowid = const Value.absent(),
              }) => TaskUploadsCompanion.insert(
                id: id,
                userId: userId,
                projectId: projectId,
                assigneeId: assigneeId,
                outletId: outletId,
                dueDate: dueDate,
                description: description,
                photoRequired: photoRequired,
                examplePhotoId: examplePhotoId,
                examplePath: examplePath,
                exampleSizeBytes: exampleSizeBytes,
                exampleSha256: exampleSha256,
                status: status,
                rejection: rejection,
                rejectedAt: rejectedAt,
                createdAt: createdAt,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$TaskUploadsTable, TaskUploadRow>(table),
                  BaseReferences<
                    _$AppDatabase,
                    $TaskUploadsTable,
                    TaskUploadRow
                  >(db, table, e),
                ),
              )
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$TaskUploadsTableProcessedTableManager =
    ProcessedTableManager<
      _$AppDatabase,
      $TaskUploadsTable,
      TaskUploadRow,
      $$TaskUploadsTableFilterComposer,
      $$TaskUploadsTableOrderingComposer,
      $$TaskUploadsTableAnnotationComposer,
      $$TaskUploadsTableCreateCompanionBuilder,
      $$TaskUploadsTableUpdateCompanionBuilder,
      (
        TaskUploadRow,
        BaseReferences<_$AppDatabase, $TaskUploadsTable, TaskUploadRow>,
      ),
      TaskUploadRow,
      PrefetchHooks Function()
    >;
typedef $$TaskChangesTableCreateCompanionBuilder =
    TaskChangesCompanion Function({
      required String taskId,
      required String userId,
      required String projectId,
      Value<String?> description,
      Value<String?> dueDate,
      Value<bool> cancel,
      required DateTime changedAt,
      Value<int> rowid,
    });
typedef $$TaskChangesTableUpdateCompanionBuilder =
    TaskChangesCompanion Function({
      Value<String> taskId,
      Value<String> userId,
      Value<String> projectId,
      Value<String?> description,
      Value<String?> dueDate,
      Value<bool> cancel,
      Value<DateTime> changedAt,
      Value<int> rowid,
    });

class $$TaskChangesTableFilterComposer
    extends Composer<_$AppDatabase, $TaskChangesTable> {
  $$TaskChangesTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get taskId => $composableBuilder(
    column: $table.taskId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get userId => $composableBuilder(
    column: $table.userId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get projectId => $composableBuilder(
    column: $table.projectId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get description => $composableBuilder(
    column: $table.description,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get dueDate => $composableBuilder(
    column: $table.dueDate,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<bool> get cancel => $composableBuilder(
    column: $table.cancel,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<DateTime> get changedAt => $composableBuilder(
    column: $table.changedAt,
    builder: (column) => ColumnFilters(column),
  );
}

class $$TaskChangesTableOrderingComposer
    extends Composer<_$AppDatabase, $TaskChangesTable> {
  $$TaskChangesTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get taskId => $composableBuilder(
    column: $table.taskId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get userId => $composableBuilder(
    column: $table.userId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get projectId => $composableBuilder(
    column: $table.projectId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get description => $composableBuilder(
    column: $table.description,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get dueDate => $composableBuilder(
    column: $table.dueDate,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<bool> get cancel => $composableBuilder(
    column: $table.cancel,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<DateTime> get changedAt => $composableBuilder(
    column: $table.changedAt,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$TaskChangesTableAnnotationComposer
    extends Composer<_$AppDatabase, $TaskChangesTable> {
  $$TaskChangesTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get taskId =>
      $composableBuilder(column: $table.taskId, builder: (column) => column);

  GeneratedColumn<String> get userId =>
      $composableBuilder(column: $table.userId, builder: (column) => column);

  GeneratedColumn<String> get projectId =>
      $composableBuilder(column: $table.projectId, builder: (column) => column);

  GeneratedColumn<String> get description => $composableBuilder(
    column: $table.description,
    builder: (column) => column,
  );

  GeneratedColumn<String> get dueDate =>
      $composableBuilder(column: $table.dueDate, builder: (column) => column);

  GeneratedColumn<bool> get cancel =>
      $composableBuilder(column: $table.cancel, builder: (column) => column);

  GeneratedColumn<DateTime> get changedAt =>
      $composableBuilder(column: $table.changedAt, builder: (column) => column);
}

class $$TaskChangesTableTableManager
    extends
        RootTableManager<
          _$AppDatabase,
          $TaskChangesTable,
          TaskChangeRow,
          $$TaskChangesTableFilterComposer,
          $$TaskChangesTableOrderingComposer,
          $$TaskChangesTableAnnotationComposer,
          $$TaskChangesTableCreateCompanionBuilder,
          $$TaskChangesTableUpdateCompanionBuilder,
          (
            TaskChangeRow,
            BaseReferences<_$AppDatabase, $TaskChangesTable, TaskChangeRow>,
          ),
          TaskChangeRow,
          PrefetchHooks Function()
        > {
  $$TaskChangesTableTableManager(_$AppDatabase db, $TaskChangesTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$TaskChangesTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$TaskChangesTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$TaskChangesTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> taskId = const Value.absent(),
                Value<String> userId = const Value.absent(),
                Value<String> projectId = const Value.absent(),
                Value<String?> description = const Value.absent(),
                Value<String?> dueDate = const Value.absent(),
                Value<bool> cancel = const Value.absent(),
                Value<DateTime> changedAt = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => TaskChangesCompanion(
                taskId: taskId,
                userId: userId,
                projectId: projectId,
                description: description,
                dueDate: dueDate,
                cancel: cancel,
                changedAt: changedAt,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String taskId,
                required String userId,
                required String projectId,
                Value<String?> description = const Value.absent(),
                Value<String?> dueDate = const Value.absent(),
                Value<bool> cancel = const Value.absent(),
                required DateTime changedAt,
                Value<int> rowid = const Value.absent(),
              }) => TaskChangesCompanion.insert(
                taskId: taskId,
                userId: userId,
                projectId: projectId,
                description: description,
                dueDate: dueDate,
                cancel: cancel,
                changedAt: changedAt,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$TaskChangesTable, TaskChangeRow>(table),
                  BaseReferences<
                    _$AppDatabase,
                    $TaskChangesTable,
                    TaskChangeRow
                  >(db, table, e),
                ),
              )
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$TaskChangesTableProcessedTableManager =
    ProcessedTableManager<
      _$AppDatabase,
      $TaskChangesTable,
      TaskChangeRow,
      $$TaskChangesTableFilterComposer,
      $$TaskChangesTableOrderingComposer,
      $$TaskChangesTableAnnotationComposer,
      $$TaskChangesTableCreateCompanionBuilder,
      $$TaskChangesTableUpdateCompanionBuilder,
      (
        TaskChangeRow,
        BaseReferences<_$AppDatabase, $TaskChangesTable, TaskChangeRow>,
      ),
      TaskChangeRow,
      PrefetchHooks Function()
    >;
typedef $$VisitsTableCreateCompanionBuilder = VisitsCompanion Function({
  required String id,
  required String userId,
  required String projectId,
  required String outletId,
  required int configVersion,
  required String templateKey,
  Value<int> revision,
  required VisitStatus status,
  required DateTime startedAt,
  Value<DateTime?> finishedAt,
  Value<double?> startLatitude,
  Value<double?> startLongitude,
  Value<double?> startAccuracyM,
  Value<double?> finishLatitude,
  Value<double?> finishLongitude,
  Value<double?> finishAccuracyM,
  Value<String?> rejection,
  Value<DateTime?> rejectedAt,
  Value<String?> outletAttrs,
  Value<DateTime?> cancelledAt,
  Value<String?> cancelReason,
  Value<String?> cancelComment,
  Value<DateTime?> correctedAt,
  Value<int?> durationMs,
  Value<int?> clockAnchorMs,
  Value<int> rowid,
});
typedef $$VisitsTableUpdateCompanionBuilder = VisitsCompanion Function({
  Value<String> id,
  Value<String> userId,
  Value<String> projectId,
  Value<String> outletId,
  Value<int> configVersion,
  Value<String> templateKey,
  Value<int> revision,
  Value<VisitStatus> status,
  Value<DateTime> startedAt,
  Value<DateTime?> finishedAt,
  Value<double?> startLatitude,
  Value<double?> startLongitude,
  Value<double?> startAccuracyM,
  Value<double?> finishLatitude,
  Value<double?> finishLongitude,
  Value<double?> finishAccuracyM,
  Value<String?> rejection,
  Value<DateTime?> rejectedAt,
  Value<String?> outletAttrs,
  Value<DateTime?> cancelledAt,
  Value<String?> cancelReason,
  Value<String?> cancelComment,
  Value<DateTime?> correctedAt,
  Value<int?> durationMs,
  Value<int?> clockAnchorMs,
  Value<int> rowid,
});

final class $$VisitsTableReferences
    extends BaseReferences<_$AppDatabase, $VisitsTable, VisitRow> {
  $$VisitsTableReferences(super.$_db, super.$_table, super.$_typedResult);

  static MultiTypedResultKey<$VisitProductsTable, List<VisitProductRow>>
  _visitProductsRefsTable(_$AppDatabase db) => MultiTypedResultKey.fromTable(
    db.visitProducts,
    aliasName: 'visits__id__visit_products__visit_id',
  );

  $$VisitProductsTableProcessedTableManager get visitProductsRefs {
    final manager = $$VisitProductsTableTableManager(
      $_db,
      $_db.visitProducts,
    ).filter((f) => f.visitId.id.sqlEquals($_itemColumn<String>('id')!));

    final cache = $_typedResult.readTableOrNull(_visitProductsRefsTable($_db));
    return ProcessedTableManager(
      manager.$state.copyWith(prefetchedData: cache),
    );
  }

  static MultiTypedResultKey<$AnswersTable, List<AnswerRow>> _answersRefsTable(
    _$AppDatabase db,
  ) => MultiTypedResultKey.fromTable(
    db.answers,
    aliasName: 'visits__id__answers__visit_id',
  );

  $$AnswersTableProcessedTableManager get answersRefs {
    final manager = $$AnswersTableTableManager(
      $_db,
      $_db.answers,
    ).filter((f) => f.visitId.id.sqlEquals($_itemColumn<String>('id')!));

    final cache = $_typedResult.readTableOrNull(_answersRefsTable($_db));
    return ProcessedTableManager(
      manager.$state.copyWith(prefetchedData: cache),
    );
  }

  static MultiTypedResultKey<$TaskResultsTable, List<TaskResultRow>>
  _taskResultsRefsTable(_$AppDatabase db) => MultiTypedResultKey.fromTable(
    db.taskResults,
    aliasName: 'visits__id__task_results__visit_id',
  );

  $$TaskResultsTableProcessedTableManager get taskResultsRefs {
    final manager = $$TaskResultsTableTableManager(
      $_db,
      $_db.taskResults,
    ).filter((f) => f.visitId.id.sqlEquals($_itemColumn<String>('id')!));

    final cache = $_typedResult.readTableOrNull(_taskResultsRefsTable($_db));
    return ProcessedTableManager(
      manager.$state.copyWith(prefetchedData: cache),
    );
  }

  static MultiTypedResultKey<$PhotosTable, List<PhotoRow>> _photosRefsTable(
    _$AppDatabase db,
  ) => MultiTypedResultKey.fromTable(
    db.photos,
    aliasName: 'visits__id__photos__visit_id',
  );

  $$PhotosTableProcessedTableManager get photosRefs {
    final manager = $$PhotosTableTableManager(
      $_db,
      $_db.photos,
    ).filter((f) => f.visitId.id.sqlEquals($_itemColumn<String>('id')!));

    final cache = $_typedResult.readTableOrNull(_photosRefsTable($_db));
    return ProcessedTableManager(
      manager.$state.copyWith(prefetchedData: cache),
    );
  }
}

class $$VisitsTableFilterComposer
    extends Composer<_$AppDatabase, $VisitsTable> {
  $$VisitsTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get userId => $composableBuilder(
    column: $table.userId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get projectId => $composableBuilder(
    column: $table.projectId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get outletId => $composableBuilder(
    column: $table.outletId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get configVersion => $composableBuilder(
    column: $table.configVersion,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get templateKey => $composableBuilder(
    column: $table.templateKey,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get revision => $composableBuilder(
    column: $table.revision,
    builder: (column) => ColumnFilters(column),
  );

  ColumnWithTypeConverterFilters<VisitStatus, VisitStatus, String> get status =>
      $composableBuilder(
        column: $table.status,
        builder: (column) => ColumnWithTypeConverterFilters(column),
      );

  ColumnFilters<DateTime> get startedAt => $composableBuilder(
    column: $table.startedAt,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<DateTime> get finishedAt => $composableBuilder(
    column: $table.finishedAt,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<double> get startLatitude => $composableBuilder(
    column: $table.startLatitude,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<double> get startLongitude => $composableBuilder(
    column: $table.startLongitude,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<double> get startAccuracyM => $composableBuilder(
    column: $table.startAccuracyM,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<double> get finishLatitude => $composableBuilder(
    column: $table.finishLatitude,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<double> get finishLongitude => $composableBuilder(
    column: $table.finishLongitude,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<double> get finishAccuracyM => $composableBuilder(
    column: $table.finishAccuracyM,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get rejection => $composableBuilder(
    column: $table.rejection,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<DateTime> get rejectedAt => $composableBuilder(
    column: $table.rejectedAt,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get outletAttrs => $composableBuilder(
    column: $table.outletAttrs,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<DateTime> get cancelledAt => $composableBuilder(
    column: $table.cancelledAt,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get cancelReason => $composableBuilder(
    column: $table.cancelReason,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get cancelComment => $composableBuilder(
    column: $table.cancelComment,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<DateTime> get correctedAt => $composableBuilder(
    column: $table.correctedAt,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get durationMs => $composableBuilder(
    column: $table.durationMs,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get clockAnchorMs => $composableBuilder(
    column: $table.clockAnchorMs,
    builder: (column) => ColumnFilters(column),
  );

  Expression<bool> visitProductsRefs(
    Expression<bool> Function($$VisitProductsTableFilterComposer f) f,
  ) {
    final $$VisitProductsTableFilterComposer composer = $composerBuilder(
      composer: this,
      getCurrentColumn: (t) => t.id,
      referencedTable: $db.visitProducts,
      getReferencedColumn: (t) => t.visitId,
      builder:
          (
            joinBuilder, {
            $addJoinBuilderToRootComposer,
            $removeJoinBuilderFromRootComposer,
          }) => $$VisitProductsTableFilterComposer(
            $db: $db,
            $table: $db.visitProducts,
            $addJoinBuilderToRootComposer: $addJoinBuilderToRootComposer,
            joinBuilder: joinBuilder,
            $removeJoinBuilderFromRootComposer:
                $removeJoinBuilderFromRootComposer,
          ),
    );
    return f(composer);
  }

  Expression<bool> answersRefs(
    Expression<bool> Function($$AnswersTableFilterComposer f) f,
  ) {
    final $$AnswersTableFilterComposer composer = $composerBuilder(
      composer: this,
      getCurrentColumn: (t) => t.id,
      referencedTable: $db.answers,
      getReferencedColumn: (t) => t.visitId,
      builder:
          (
            joinBuilder, {
            $addJoinBuilderToRootComposer,
            $removeJoinBuilderFromRootComposer,
          }) => $$AnswersTableFilterComposer(
            $db: $db,
            $table: $db.answers,
            $addJoinBuilderToRootComposer: $addJoinBuilderToRootComposer,
            joinBuilder: joinBuilder,
            $removeJoinBuilderFromRootComposer:
                $removeJoinBuilderFromRootComposer,
          ),
    );
    return f(composer);
  }

  Expression<bool> taskResultsRefs(
    Expression<bool> Function($$TaskResultsTableFilterComposer f) f,
  ) {
    final $$TaskResultsTableFilterComposer composer = $composerBuilder(
      composer: this,
      getCurrentColumn: (t) => t.id,
      referencedTable: $db.taskResults,
      getReferencedColumn: (t) => t.visitId,
      builder:
          (
            joinBuilder, {
            $addJoinBuilderToRootComposer,
            $removeJoinBuilderFromRootComposer,
          }) => $$TaskResultsTableFilterComposer(
            $db: $db,
            $table: $db.taskResults,
            $addJoinBuilderToRootComposer: $addJoinBuilderToRootComposer,
            joinBuilder: joinBuilder,
            $removeJoinBuilderFromRootComposer:
                $removeJoinBuilderFromRootComposer,
          ),
    );
    return f(composer);
  }

  Expression<bool> photosRefs(
    Expression<bool> Function($$PhotosTableFilterComposer f) f,
  ) {
    final $$PhotosTableFilterComposer composer = $composerBuilder(
      composer: this,
      getCurrentColumn: (t) => t.id,
      referencedTable: $db.photos,
      getReferencedColumn: (t) => t.visitId,
      builder:
          (
            joinBuilder, {
            $addJoinBuilderToRootComposer,
            $removeJoinBuilderFromRootComposer,
          }) => $$PhotosTableFilterComposer(
            $db: $db,
            $table: $db.photos,
            $addJoinBuilderToRootComposer: $addJoinBuilderToRootComposer,
            joinBuilder: joinBuilder,
            $removeJoinBuilderFromRootComposer:
                $removeJoinBuilderFromRootComposer,
          ),
    );
    return f(composer);
  }
}

class $$VisitsTableOrderingComposer
    extends Composer<_$AppDatabase, $VisitsTable> {
  $$VisitsTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get userId => $composableBuilder(
    column: $table.userId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get projectId => $composableBuilder(
    column: $table.projectId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get outletId => $composableBuilder(
    column: $table.outletId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get configVersion => $composableBuilder(
    column: $table.configVersion,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get templateKey => $composableBuilder(
    column: $table.templateKey,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get revision => $composableBuilder(
    column: $table.revision,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get status => $composableBuilder(
    column: $table.status,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<DateTime> get startedAt => $composableBuilder(
    column: $table.startedAt,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<DateTime> get finishedAt => $composableBuilder(
    column: $table.finishedAt,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<double> get startLatitude => $composableBuilder(
    column: $table.startLatitude,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<double> get startLongitude => $composableBuilder(
    column: $table.startLongitude,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<double> get startAccuracyM => $composableBuilder(
    column: $table.startAccuracyM,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<double> get finishLatitude => $composableBuilder(
    column: $table.finishLatitude,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<double> get finishLongitude => $composableBuilder(
    column: $table.finishLongitude,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<double> get finishAccuracyM => $composableBuilder(
    column: $table.finishAccuracyM,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get rejection => $composableBuilder(
    column: $table.rejection,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<DateTime> get rejectedAt => $composableBuilder(
    column: $table.rejectedAt,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get outletAttrs => $composableBuilder(
    column: $table.outletAttrs,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<DateTime> get cancelledAt => $composableBuilder(
    column: $table.cancelledAt,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get cancelReason => $composableBuilder(
    column: $table.cancelReason,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get cancelComment => $composableBuilder(
    column: $table.cancelComment,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<DateTime> get correctedAt => $composableBuilder(
    column: $table.correctedAt,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get durationMs => $composableBuilder(
    column: $table.durationMs,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get clockAnchorMs => $composableBuilder(
    column: $table.clockAnchorMs,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$VisitsTableAnnotationComposer
    extends Composer<_$AppDatabase, $VisitsTable> {
  $$VisitsTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get id =>
      $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get userId =>
      $composableBuilder(column: $table.userId, builder: (column) => column);

  GeneratedColumn<String> get projectId =>
      $composableBuilder(column: $table.projectId, builder: (column) => column);

  GeneratedColumn<String> get outletId =>
      $composableBuilder(column: $table.outletId, builder: (column) => column);

  GeneratedColumn<int> get configVersion => $composableBuilder(
    column: $table.configVersion,
    builder: (column) => column,
  );

  GeneratedColumn<String> get templateKey => $composableBuilder(
    column: $table.templateKey,
    builder: (column) => column,
  );

  GeneratedColumn<int> get revision =>
      $composableBuilder(column: $table.revision, builder: (column) => column);

  GeneratedColumnWithTypeConverter<VisitStatus, String> get status =>
      $composableBuilder(column: $table.status, builder: (column) => column);

  GeneratedColumn<DateTime> get startedAt =>
      $composableBuilder(column: $table.startedAt, builder: (column) => column);

  GeneratedColumn<DateTime> get finishedAt => $composableBuilder(
    column: $table.finishedAt,
    builder: (column) => column,
  );

  GeneratedColumn<double> get startLatitude => $composableBuilder(
    column: $table.startLatitude,
    builder: (column) => column,
  );

  GeneratedColumn<double> get startLongitude => $composableBuilder(
    column: $table.startLongitude,
    builder: (column) => column,
  );

  GeneratedColumn<double> get startAccuracyM => $composableBuilder(
    column: $table.startAccuracyM,
    builder: (column) => column,
  );

  GeneratedColumn<double> get finishLatitude => $composableBuilder(
    column: $table.finishLatitude,
    builder: (column) => column,
  );

  GeneratedColumn<double> get finishLongitude => $composableBuilder(
    column: $table.finishLongitude,
    builder: (column) => column,
  );

  GeneratedColumn<double> get finishAccuracyM => $composableBuilder(
    column: $table.finishAccuracyM,
    builder: (column) => column,
  );

  GeneratedColumn<String> get rejection =>
      $composableBuilder(column: $table.rejection, builder: (column) => column);

  GeneratedColumn<DateTime> get rejectedAt => $composableBuilder(
    column: $table.rejectedAt,
    builder: (column) => column,
  );

  GeneratedColumn<String> get outletAttrs => $composableBuilder(
    column: $table.outletAttrs,
    builder: (column) => column,
  );

  GeneratedColumn<DateTime> get cancelledAt => $composableBuilder(
    column: $table.cancelledAt,
    builder: (column) => column,
  );

  GeneratedColumn<String> get cancelReason => $composableBuilder(
    column: $table.cancelReason,
    builder: (column) => column,
  );

  GeneratedColumn<String> get cancelComment => $composableBuilder(
    column: $table.cancelComment,
    builder: (column) => column,
  );

  GeneratedColumn<DateTime> get correctedAt => $composableBuilder(
    column: $table.correctedAt,
    builder: (column) => column,
  );

  GeneratedColumn<int> get durationMs => $composableBuilder(
    column: $table.durationMs,
    builder: (column) => column,
  );

  GeneratedColumn<int> get clockAnchorMs => $composableBuilder(
    column: $table.clockAnchorMs,
    builder: (column) => column,
  );

  Expression<T> visitProductsRefs<T extends Object>(
    Expression<T> Function($$VisitProductsTableAnnotationComposer a) f,
  ) {
    final $$VisitProductsTableAnnotationComposer composer = $composerBuilder(
      composer: this,
      getCurrentColumn: (t) => t.id,
      referencedTable: $db.visitProducts,
      getReferencedColumn: (t) => t.visitId,
      builder:
          (
            joinBuilder, {
            $addJoinBuilderToRootComposer,
            $removeJoinBuilderFromRootComposer,
          }) => $$VisitProductsTableAnnotationComposer(
            $db: $db,
            $table: $db.visitProducts,
            $addJoinBuilderToRootComposer: $addJoinBuilderToRootComposer,
            joinBuilder: joinBuilder,
            $removeJoinBuilderFromRootComposer:
                $removeJoinBuilderFromRootComposer,
          ),
    );
    return f(composer);
  }

  Expression<T> answersRefs<T extends Object>(
    Expression<T> Function($$AnswersTableAnnotationComposer a) f,
  ) {
    final $$AnswersTableAnnotationComposer composer = $composerBuilder(
      composer: this,
      getCurrentColumn: (t) => t.id,
      referencedTable: $db.answers,
      getReferencedColumn: (t) => t.visitId,
      builder:
          (
            joinBuilder, {
            $addJoinBuilderToRootComposer,
            $removeJoinBuilderFromRootComposer,
          }) => $$AnswersTableAnnotationComposer(
            $db: $db,
            $table: $db.answers,
            $addJoinBuilderToRootComposer: $addJoinBuilderToRootComposer,
            joinBuilder: joinBuilder,
            $removeJoinBuilderFromRootComposer:
                $removeJoinBuilderFromRootComposer,
          ),
    );
    return f(composer);
  }

  Expression<T> taskResultsRefs<T extends Object>(
    Expression<T> Function($$TaskResultsTableAnnotationComposer a) f,
  ) {
    final $$TaskResultsTableAnnotationComposer composer = $composerBuilder(
      composer: this,
      getCurrentColumn: (t) => t.id,
      referencedTable: $db.taskResults,
      getReferencedColumn: (t) => t.visitId,
      builder:
          (
            joinBuilder, {
            $addJoinBuilderToRootComposer,
            $removeJoinBuilderFromRootComposer,
          }) => $$TaskResultsTableAnnotationComposer(
            $db: $db,
            $table: $db.taskResults,
            $addJoinBuilderToRootComposer: $addJoinBuilderToRootComposer,
            joinBuilder: joinBuilder,
            $removeJoinBuilderFromRootComposer:
                $removeJoinBuilderFromRootComposer,
          ),
    );
    return f(composer);
  }

  Expression<T> photosRefs<T extends Object>(
    Expression<T> Function($$PhotosTableAnnotationComposer a) f,
  ) {
    final $$PhotosTableAnnotationComposer composer = $composerBuilder(
      composer: this,
      getCurrentColumn: (t) => t.id,
      referencedTable: $db.photos,
      getReferencedColumn: (t) => t.visitId,
      builder:
          (
            joinBuilder, {
            $addJoinBuilderToRootComposer,
            $removeJoinBuilderFromRootComposer,
          }) => $$PhotosTableAnnotationComposer(
            $db: $db,
            $table: $db.photos,
            $addJoinBuilderToRootComposer: $addJoinBuilderToRootComposer,
            joinBuilder: joinBuilder,
            $removeJoinBuilderFromRootComposer:
                $removeJoinBuilderFromRootComposer,
          ),
    );
    return f(composer);
  }
}

class $$VisitsTableTableManager
    extends
        RootTableManager<
          _$AppDatabase,
          $VisitsTable,
          VisitRow,
          $$VisitsTableFilterComposer,
          $$VisitsTableOrderingComposer,
          $$VisitsTableAnnotationComposer,
          $$VisitsTableCreateCompanionBuilder,
          $$VisitsTableUpdateCompanionBuilder,
          (VisitRow, $$VisitsTableReferences),
          VisitRow,
          PrefetchHooks Function({
            bool visitProductsRefs,
            bool answersRefs,
            bool taskResultsRefs,
            bool photosRefs,
          })
        > {
  $$VisitsTableTableManager(_$AppDatabase db, $VisitsTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$VisitsTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$VisitsTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$VisitsTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> id = const Value.absent(),
                Value<String> userId = const Value.absent(),
                Value<String> projectId = const Value.absent(),
                Value<String> outletId = const Value.absent(),
                Value<int> configVersion = const Value.absent(),
                Value<String> templateKey = const Value.absent(),
                Value<int> revision = const Value.absent(),
                Value<VisitStatus> status = const Value.absent(),
                Value<DateTime> startedAt = const Value.absent(),
                Value<DateTime?> finishedAt = const Value.absent(),
                Value<double?> startLatitude = const Value.absent(),
                Value<double?> startLongitude = const Value.absent(),
                Value<double?> startAccuracyM = const Value.absent(),
                Value<double?> finishLatitude = const Value.absent(),
                Value<double?> finishLongitude = const Value.absent(),
                Value<double?> finishAccuracyM = const Value.absent(),
                Value<String?> rejection = const Value.absent(),
                Value<DateTime?> rejectedAt = const Value.absent(),
                Value<String?> outletAttrs = const Value.absent(),
                Value<DateTime?> cancelledAt = const Value.absent(),
                Value<String?> cancelReason = const Value.absent(),
                Value<String?> cancelComment = const Value.absent(),
                Value<DateTime?> correctedAt = const Value.absent(),
                Value<int?> durationMs = const Value.absent(),
                Value<int?> clockAnchorMs = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => VisitsCompanion(
                id: id,
                userId: userId,
                projectId: projectId,
                outletId: outletId,
                configVersion: configVersion,
                templateKey: templateKey,
                revision: revision,
                status: status,
                startedAt: startedAt,
                finishedAt: finishedAt,
                startLatitude: startLatitude,
                startLongitude: startLongitude,
                startAccuracyM: startAccuracyM,
                finishLatitude: finishLatitude,
                finishLongitude: finishLongitude,
                finishAccuracyM: finishAccuracyM,
                rejection: rejection,
                rejectedAt: rejectedAt,
                outletAttrs: outletAttrs,
                cancelledAt: cancelledAt,
                cancelReason: cancelReason,
                cancelComment: cancelComment,
                correctedAt: correctedAt,
                durationMs: durationMs,
                clockAnchorMs: clockAnchorMs,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String id,
                required String userId,
                required String projectId,
                required String outletId,
                required int configVersion,
                required String templateKey,
                Value<int> revision = const Value.absent(),
                required VisitStatus status,
                required DateTime startedAt,
                Value<DateTime?> finishedAt = const Value.absent(),
                Value<double?> startLatitude = const Value.absent(),
                Value<double?> startLongitude = const Value.absent(),
                Value<double?> startAccuracyM = const Value.absent(),
                Value<double?> finishLatitude = const Value.absent(),
                Value<double?> finishLongitude = const Value.absent(),
                Value<double?> finishAccuracyM = const Value.absent(),
                Value<String?> rejection = const Value.absent(),
                Value<DateTime?> rejectedAt = const Value.absent(),
                Value<String?> outletAttrs = const Value.absent(),
                Value<DateTime?> cancelledAt = const Value.absent(),
                Value<String?> cancelReason = const Value.absent(),
                Value<String?> cancelComment = const Value.absent(),
                Value<DateTime?> correctedAt = const Value.absent(),
                Value<int?> durationMs = const Value.absent(),
                Value<int?> clockAnchorMs = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => VisitsCompanion.insert(
                id: id,
                userId: userId,
                projectId: projectId,
                outletId: outletId,
                configVersion: configVersion,
                templateKey: templateKey,
                revision: revision,
                status: status,
                startedAt: startedAt,
                finishedAt: finishedAt,
                startLatitude: startLatitude,
                startLongitude: startLongitude,
                startAccuracyM: startAccuracyM,
                finishLatitude: finishLatitude,
                finishLongitude: finishLongitude,
                finishAccuracyM: finishAccuracyM,
                rejection: rejection,
                rejectedAt: rejectedAt,
                outletAttrs: outletAttrs,
                cancelledAt: cancelledAt,
                cancelReason: cancelReason,
                cancelComment: cancelComment,
                correctedAt: correctedAt,
                durationMs: durationMs,
                clockAnchorMs: clockAnchorMs,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$VisitsTable, VisitRow>(table),
                  $$VisitsTableReferences(db, table, e),
                ),
              )
              .toList(),
          prefetchHooksCallback:
              ({
                visitProductsRefs = false,
                answersRefs = false,
                taskResultsRefs = false,
                photosRefs = false,
              }) {
                return PrefetchHooks(
                  db: db,
                  explicitlyWatchedTables: [
                    if (visitProductsRefs) db.visitProducts,
                    if (answersRefs) db.answers,
                    if (taskResultsRefs) db.taskResults,
                    if (photosRefs) db.photos,
                  ],
                  addJoins: null,
                  getPrefetchedDataCallback: (items) async {
                    return [
                      if (visitProductsRefs)
                        await $_getPrefetchedData<
                          VisitRow,
                          $VisitsTable,
                          VisitProductRow
                        >(
                          currentTable: table,
                          referencedTable: $$VisitsTableReferences
                              ._visitProductsRefsTable(db),
                          managerFromTypedResult: (p0) =>
                              $$VisitsTableReferences(
                                db,
                                table,
                                p0,
                              ).visitProductsRefs,
                          referencedItemsForCurrentItem:
                              (item, referencedItems) => referencedItems.where(
                                (e) => e.visitId == item.id,
                              ),
                          typedResults: items,
                        ),
                      if (answersRefs)
                        await $_getPrefetchedData<
                          VisitRow,
                          $VisitsTable,
                          AnswerRow
                        >(
                          currentTable: table,
                          referencedTable: $$VisitsTableReferences
                              ._answersRefsTable(db),
                          managerFromTypedResult: (p0) =>
                              $$VisitsTableReferences(
                                db,
                                table,
                                p0,
                              ).answersRefs,
                          referencedItemsForCurrentItem:
                              (item, referencedItems) => referencedItems.where(
                                (e) => e.visitId == item.id,
                              ),
                          typedResults: items,
                        ),
                      if (taskResultsRefs)
                        await $_getPrefetchedData<
                          VisitRow,
                          $VisitsTable,
                          TaskResultRow
                        >(
                          currentTable: table,
                          referencedTable: $$VisitsTableReferences
                              ._taskResultsRefsTable(db),
                          managerFromTypedResult: (p0) =>
                              $$VisitsTableReferences(
                                db,
                                table,
                                p0,
                              ).taskResultsRefs,
                          referencedItemsForCurrentItem:
                              (item, referencedItems) => referencedItems.where(
                                (e) => e.visitId == item.id,
                              ),
                          typedResults: items,
                        ),
                      if (photosRefs)
                        await $_getPrefetchedData<
                          VisitRow,
                          $VisitsTable,
                          PhotoRow
                        >(
                          currentTable: table,
                          referencedTable: $$VisitsTableReferences
                              ._photosRefsTable(db),
                          managerFromTypedResult: (p0) =>
                              $$VisitsTableReferences(db, table, p0).photosRefs,
                          referencedItemsForCurrentItem:
                              (item, referencedItems) => referencedItems.where(
                                (e) => e.visitId == item.id,
                              ),
                          typedResults: items,
                        ),
                    ];
                  },
                );
              },
        ),
      );
}

typedef $$VisitsTableProcessedTableManager =
    ProcessedTableManager<
      _$AppDatabase,
      $VisitsTable,
      VisitRow,
      $$VisitsTableFilterComposer,
      $$VisitsTableOrderingComposer,
      $$VisitsTableAnnotationComposer,
      $$VisitsTableCreateCompanionBuilder,
      $$VisitsTableUpdateCompanionBuilder,
      (VisitRow, $$VisitsTableReferences),
      VisitRow,
      PrefetchHooks Function({
        bool visitProductsRefs,
        bool answersRefs,
        bool taskResultsRefs,
        bool photosRefs,
      })
    >;
typedef $$VisitProductsTableCreateCompanionBuilder =
    VisitProductsCompanion Function({
      required String visitId,
      required String blockKey,
      required int position,
      required String productId,
      required String externalCode,
      required String name,
      required String attrs,
      Value<int> rowid,
    });
typedef $$VisitProductsTableUpdateCompanionBuilder =
    VisitProductsCompanion Function({
      Value<String> visitId,
      Value<String> blockKey,
      Value<int> position,
      Value<String> productId,
      Value<String> externalCode,
      Value<String> name,
      Value<String> attrs,
      Value<int> rowid,
    });

final class $$VisitProductsTableReferences
    extends
        BaseReferences<_$AppDatabase, $VisitProductsTable, VisitProductRow> {
  $$VisitProductsTableReferences(
    super.$_db,
    super.$_table,
    super.$_typedResult,
  );

  static $VisitsTable _visitIdTable(_$AppDatabase db) =>
      db.visits.createAlias('visit_products__visit_id__visits__id');

  $$VisitsTableProcessedTableManager get visitId {
    final $_column = $_itemColumn<String>('visit_id')!;

    final manager = $$VisitsTableTableManager(
      $_db,
      $_db.visits,
    ).filter((f) => f.id.sqlEquals($_column));
    final item = $_typedResult.readTableOrNull(_visitIdTable($_db));
    if (item == null) return manager;
    return ProcessedTableManager(
      manager.$state.copyWith(prefetchedData: [item]),
    );
  }
}

class $$VisitProductsTableFilterComposer
    extends Composer<_$AppDatabase, $VisitProductsTable> {
  $$VisitProductsTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get blockKey => $composableBuilder(
    column: $table.blockKey,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get position => $composableBuilder(
    column: $table.position,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get productId => $composableBuilder(
    column: $table.productId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get externalCode => $composableBuilder(
    column: $table.externalCode,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get name => $composableBuilder(
    column: $table.name,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get attrs => $composableBuilder(
    column: $table.attrs,
    builder: (column) => ColumnFilters(column),
  );

  $$VisitsTableFilterComposer get visitId {
    final $$VisitsTableFilterComposer composer = $composerBuilder(
      composer: this,
      getCurrentColumn: (t) => t.visitId,
      referencedTable: $db.visits,
      getReferencedColumn: (t) => t.id,
      builder:
          (
            joinBuilder, {
            $addJoinBuilderToRootComposer,
            $removeJoinBuilderFromRootComposer,
          }) => $$VisitsTableFilterComposer(
            $db: $db,
            $table: $db.visits,
            $addJoinBuilderToRootComposer: $addJoinBuilderToRootComposer,
            joinBuilder: joinBuilder,
            $removeJoinBuilderFromRootComposer:
                $removeJoinBuilderFromRootComposer,
          ),
    );
    return composer;
  }
}

class $$VisitProductsTableOrderingComposer
    extends Composer<_$AppDatabase, $VisitProductsTable> {
  $$VisitProductsTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get blockKey => $composableBuilder(
    column: $table.blockKey,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get position => $composableBuilder(
    column: $table.position,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get productId => $composableBuilder(
    column: $table.productId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get externalCode => $composableBuilder(
    column: $table.externalCode,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get name => $composableBuilder(
    column: $table.name,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get attrs => $composableBuilder(
    column: $table.attrs,
    builder: (column) => ColumnOrderings(column),
  );

  $$VisitsTableOrderingComposer get visitId {
    final $$VisitsTableOrderingComposer composer = $composerBuilder(
      composer: this,
      getCurrentColumn: (t) => t.visitId,
      referencedTable: $db.visits,
      getReferencedColumn: (t) => t.id,
      builder:
          (
            joinBuilder, {
            $addJoinBuilderToRootComposer,
            $removeJoinBuilderFromRootComposer,
          }) => $$VisitsTableOrderingComposer(
            $db: $db,
            $table: $db.visits,
            $addJoinBuilderToRootComposer: $addJoinBuilderToRootComposer,
            joinBuilder: joinBuilder,
            $removeJoinBuilderFromRootComposer:
                $removeJoinBuilderFromRootComposer,
          ),
    );
    return composer;
  }
}

class $$VisitProductsTableAnnotationComposer
    extends Composer<_$AppDatabase, $VisitProductsTable> {
  $$VisitProductsTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get blockKey =>
      $composableBuilder(column: $table.blockKey, builder: (column) => column);

  GeneratedColumn<int> get position =>
      $composableBuilder(column: $table.position, builder: (column) => column);

  GeneratedColumn<String> get productId =>
      $composableBuilder(column: $table.productId, builder: (column) => column);

  GeneratedColumn<String> get externalCode => $composableBuilder(
    column: $table.externalCode,
    builder: (column) => column,
  );

  GeneratedColumn<String> get name =>
      $composableBuilder(column: $table.name, builder: (column) => column);

  GeneratedColumn<String> get attrs =>
      $composableBuilder(column: $table.attrs, builder: (column) => column);

  $$VisitsTableAnnotationComposer get visitId {
    final $$VisitsTableAnnotationComposer composer = $composerBuilder(
      composer: this,
      getCurrentColumn: (t) => t.visitId,
      referencedTable: $db.visits,
      getReferencedColumn: (t) => t.id,
      builder:
          (
            joinBuilder, {
            $addJoinBuilderToRootComposer,
            $removeJoinBuilderFromRootComposer,
          }) => $$VisitsTableAnnotationComposer(
            $db: $db,
            $table: $db.visits,
            $addJoinBuilderToRootComposer: $addJoinBuilderToRootComposer,
            joinBuilder: joinBuilder,
            $removeJoinBuilderFromRootComposer:
                $removeJoinBuilderFromRootComposer,
          ),
    );
    return composer;
  }
}

class $$VisitProductsTableTableManager
    extends
        RootTableManager<
          _$AppDatabase,
          $VisitProductsTable,
          VisitProductRow,
          $$VisitProductsTableFilterComposer,
          $$VisitProductsTableOrderingComposer,
          $$VisitProductsTableAnnotationComposer,
          $$VisitProductsTableCreateCompanionBuilder,
          $$VisitProductsTableUpdateCompanionBuilder,
          (VisitProductRow, $$VisitProductsTableReferences),
          VisitProductRow,
          PrefetchHooks Function({bool visitId})
        > {
  $$VisitProductsTableTableManager(_$AppDatabase db, $VisitProductsTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$VisitProductsTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$VisitProductsTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$VisitProductsTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> visitId = const Value.absent(),
                Value<String> blockKey = const Value.absent(),
                Value<int> position = const Value.absent(),
                Value<String> productId = const Value.absent(),
                Value<String> externalCode = const Value.absent(),
                Value<String> name = const Value.absent(),
                Value<String> attrs = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => VisitProductsCompanion(
                visitId: visitId,
                blockKey: blockKey,
                position: position,
                productId: productId,
                externalCode: externalCode,
                name: name,
                attrs: attrs,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String visitId,
                required String blockKey,
                required int position,
                required String productId,
                required String externalCode,
                required String name,
                required String attrs,
                Value<int> rowid = const Value.absent(),
              }) => VisitProductsCompanion.insert(
                visitId: visitId,
                blockKey: blockKey,
                position: position,
                productId: productId,
                externalCode: externalCode,
                name: name,
                attrs: attrs,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$VisitProductsTable, VisitProductRow>(table),
                  $$VisitProductsTableReferences(db, table, e),
                ),
              )
              .toList(),
          prefetchHooksCallback: ({visitId = false}) {
            return PrefetchHooks(
              db: db,
              explicitlyWatchedTables: [],
              addJoins:
                  <
                    T extends TableManagerState<
                      dynamic,
                      dynamic,
                      dynamic,
                      dynamic,
                      dynamic,
                      dynamic,
                      dynamic,
                      dynamic,
                      dynamic,
                      dynamic,
                      dynamic
                    >
                  >(state) {
                    if (visitId) {
                      state = state.withJoin(
                        currentTable: table,
                        currentColumn: table.visitId,
                        referencedTable: $$VisitProductsTableReferences
                            ._visitIdTable(db),
                        referencedColumn: $$VisitProductsTableReferences
                            ._visitIdTable(db)
                            .id,
                      ) as T;
                    }

                    return state;
                  },
              getPrefetchedDataCallback: (items) async {
                return [];
              },
            );
          },
        ),
      );
}

typedef $$VisitProductsTableProcessedTableManager =
    ProcessedTableManager<
      _$AppDatabase,
      $VisitProductsTable,
      VisitProductRow,
      $$VisitProductsTableFilterComposer,
      $$VisitProductsTableOrderingComposer,
      $$VisitProductsTableAnnotationComposer,
      $$VisitProductsTableCreateCompanionBuilder,
      $$VisitProductsTableUpdateCompanionBuilder,
      (VisitProductRow, $$VisitProductsTableReferences),
      VisitProductRow,
      PrefetchHooks Function({bool visitId})
    >;
typedef $$AnswersTableCreateCompanionBuilder = AnswersCompanion Function({
  Value<int> id,
  required String visitId,
  required String questionKey,
  Value<String?> product,
  required String value,
});
typedef $$AnswersTableUpdateCompanionBuilder = AnswersCompanion Function({
  Value<int> id,
  Value<String> visitId,
  Value<String> questionKey,
  Value<String?> product,
  Value<String> value,
});

final class $$AnswersTableReferences
    extends BaseReferences<_$AppDatabase, $AnswersTable, AnswerRow> {
  $$AnswersTableReferences(super.$_db, super.$_table, super.$_typedResult);

  static $VisitsTable _visitIdTable(_$AppDatabase db) =>
      db.visits.createAlias('answers__visit_id__visits__id');

  $$VisitsTableProcessedTableManager get visitId {
    final $_column = $_itemColumn<String>('visit_id')!;

    final manager = $$VisitsTableTableManager(
      $_db,
      $_db.visits,
    ).filter((f) => f.id.sqlEquals($_column));
    final item = $_typedResult.readTableOrNull(_visitIdTable($_db));
    if (item == null) return manager;
    return ProcessedTableManager(
      manager.$state.copyWith(prefetchedData: [item]),
    );
  }
}

class $$AnswersTableFilterComposer
    extends Composer<_$AppDatabase, $AnswersTable> {
  $$AnswersTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<int> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get questionKey => $composableBuilder(
    column: $table.questionKey,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get product => $composableBuilder(
    column: $table.product,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get value => $composableBuilder(
    column: $table.value,
    builder: (column) => ColumnFilters(column),
  );

  $$VisitsTableFilterComposer get visitId {
    final $$VisitsTableFilterComposer composer = $composerBuilder(
      composer: this,
      getCurrentColumn: (t) => t.visitId,
      referencedTable: $db.visits,
      getReferencedColumn: (t) => t.id,
      builder:
          (
            joinBuilder, {
            $addJoinBuilderToRootComposer,
            $removeJoinBuilderFromRootComposer,
          }) => $$VisitsTableFilterComposer(
            $db: $db,
            $table: $db.visits,
            $addJoinBuilderToRootComposer: $addJoinBuilderToRootComposer,
            joinBuilder: joinBuilder,
            $removeJoinBuilderFromRootComposer:
                $removeJoinBuilderFromRootComposer,
          ),
    );
    return composer;
  }
}

class $$AnswersTableOrderingComposer
    extends Composer<_$AppDatabase, $AnswersTable> {
  $$AnswersTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<int> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get questionKey => $composableBuilder(
    column: $table.questionKey,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get product => $composableBuilder(
    column: $table.product,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get value => $composableBuilder(
    column: $table.value,
    builder: (column) => ColumnOrderings(column),
  );

  $$VisitsTableOrderingComposer get visitId {
    final $$VisitsTableOrderingComposer composer = $composerBuilder(
      composer: this,
      getCurrentColumn: (t) => t.visitId,
      referencedTable: $db.visits,
      getReferencedColumn: (t) => t.id,
      builder:
          (
            joinBuilder, {
            $addJoinBuilderToRootComposer,
            $removeJoinBuilderFromRootComposer,
          }) => $$VisitsTableOrderingComposer(
            $db: $db,
            $table: $db.visits,
            $addJoinBuilderToRootComposer: $addJoinBuilderToRootComposer,
            joinBuilder: joinBuilder,
            $removeJoinBuilderFromRootComposer:
                $removeJoinBuilderFromRootComposer,
          ),
    );
    return composer;
  }
}

class $$AnswersTableAnnotationComposer
    extends Composer<_$AppDatabase, $AnswersTable> {
  $$AnswersTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<int> get id =>
      $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get questionKey => $composableBuilder(
    column: $table.questionKey,
    builder: (column) => column,
  );

  GeneratedColumn<String> get product =>
      $composableBuilder(column: $table.product, builder: (column) => column);

  GeneratedColumn<String> get value =>
      $composableBuilder(column: $table.value, builder: (column) => column);

  $$VisitsTableAnnotationComposer get visitId {
    final $$VisitsTableAnnotationComposer composer = $composerBuilder(
      composer: this,
      getCurrentColumn: (t) => t.visitId,
      referencedTable: $db.visits,
      getReferencedColumn: (t) => t.id,
      builder:
          (
            joinBuilder, {
            $addJoinBuilderToRootComposer,
            $removeJoinBuilderFromRootComposer,
          }) => $$VisitsTableAnnotationComposer(
            $db: $db,
            $table: $db.visits,
            $addJoinBuilderToRootComposer: $addJoinBuilderToRootComposer,
            joinBuilder: joinBuilder,
            $removeJoinBuilderFromRootComposer:
                $removeJoinBuilderFromRootComposer,
          ),
    );
    return composer;
  }
}

class $$AnswersTableTableManager
    extends
        RootTableManager<
          _$AppDatabase,
          $AnswersTable,
          AnswerRow,
          $$AnswersTableFilterComposer,
          $$AnswersTableOrderingComposer,
          $$AnswersTableAnnotationComposer,
          $$AnswersTableCreateCompanionBuilder,
          $$AnswersTableUpdateCompanionBuilder,
          (AnswerRow, $$AnswersTableReferences),
          AnswerRow,
          PrefetchHooks Function({bool visitId})
        > {
  $$AnswersTableTableManager(_$AppDatabase db, $AnswersTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$AnswersTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$AnswersTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$AnswersTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<int> id = const Value.absent(),
                Value<String> visitId = const Value.absent(),
                Value<String> questionKey = const Value.absent(),
                Value<String?> product = const Value.absent(),
                Value<String> value = const Value.absent(),
              }) => AnswersCompanion(
                id: id,
                visitId: visitId,
                questionKey: questionKey,
                product: product,
                value: value,
              ),
          createCompanionCallback:
              ({
                Value<int> id = const Value.absent(),
                required String visitId,
                required String questionKey,
                Value<String?> product = const Value.absent(),
                required String value,
              }) => AnswersCompanion.insert(
                id: id,
                visitId: visitId,
                questionKey: questionKey,
                product: product,
                value: value,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$AnswersTable, AnswerRow>(table),
                  $$AnswersTableReferences(db, table, e),
                ),
              )
              .toList(),
          prefetchHooksCallback: ({visitId = false}) {
            return PrefetchHooks(
              db: db,
              explicitlyWatchedTables: [],
              addJoins:
                  <
                    T extends TableManagerState<
                      dynamic,
                      dynamic,
                      dynamic,
                      dynamic,
                      dynamic,
                      dynamic,
                      dynamic,
                      dynamic,
                      dynamic,
                      dynamic,
                      dynamic
                    >
                  >(state) {
                    if (visitId) {
                      state = state.withJoin(
                        currentTable: table,
                        currentColumn: table.visitId,
                        referencedTable: $$AnswersTableReferences._visitIdTable(
                          db,
                        ),
                        referencedColumn: $$AnswersTableReferences
                            ._visitIdTable(db)
                            .id,
                      ) as T;
                    }

                    return state;
                  },
              getPrefetchedDataCallback: (items) async {
                return [];
              },
            );
          },
        ),
      );
}

typedef $$AnswersTableProcessedTableManager =
    ProcessedTableManager<
      _$AppDatabase,
      $AnswersTable,
      AnswerRow,
      $$AnswersTableFilterComposer,
      $$AnswersTableOrderingComposer,
      $$AnswersTableAnnotationComposer,
      $$AnswersTableCreateCompanionBuilder,
      $$AnswersTableUpdateCompanionBuilder,
      (AnswerRow, $$AnswersTableReferences),
      AnswerRow,
      PrefetchHooks Function({bool visitId})
    >;
typedef $$TaskResultsTableCreateCompanionBuilder =
    TaskResultsCompanion Function({
      required String visitId,
      required String taskId,
      required bool done,
      Value<String?> comment,
      Value<int> rowid,
    });
typedef $$TaskResultsTableUpdateCompanionBuilder =
    TaskResultsCompanion Function({
      Value<String> visitId,
      Value<String> taskId,
      Value<bool> done,
      Value<String?> comment,
      Value<int> rowid,
    });

final class $$TaskResultsTableReferences
    extends BaseReferences<_$AppDatabase, $TaskResultsTable, TaskResultRow> {
  $$TaskResultsTableReferences(super.$_db, super.$_table, super.$_typedResult);

  static $VisitsTable _visitIdTable(_$AppDatabase db) =>
      db.visits.createAlias('task_results__visit_id__visits__id');

  $$VisitsTableProcessedTableManager get visitId {
    final $_column = $_itemColumn<String>('visit_id')!;

    final manager = $$VisitsTableTableManager(
      $_db,
      $_db.visits,
    ).filter((f) => f.id.sqlEquals($_column));
    final item = $_typedResult.readTableOrNull(_visitIdTable($_db));
    if (item == null) return manager;
    return ProcessedTableManager(
      manager.$state.copyWith(prefetchedData: [item]),
    );
  }
}

class $$TaskResultsTableFilterComposer
    extends Composer<_$AppDatabase, $TaskResultsTable> {
  $$TaskResultsTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get taskId => $composableBuilder(
    column: $table.taskId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<bool> get done => $composableBuilder(
    column: $table.done,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get comment => $composableBuilder(
    column: $table.comment,
    builder: (column) => ColumnFilters(column),
  );

  $$VisitsTableFilterComposer get visitId {
    final $$VisitsTableFilterComposer composer = $composerBuilder(
      composer: this,
      getCurrentColumn: (t) => t.visitId,
      referencedTable: $db.visits,
      getReferencedColumn: (t) => t.id,
      builder:
          (
            joinBuilder, {
            $addJoinBuilderToRootComposer,
            $removeJoinBuilderFromRootComposer,
          }) => $$VisitsTableFilterComposer(
            $db: $db,
            $table: $db.visits,
            $addJoinBuilderToRootComposer: $addJoinBuilderToRootComposer,
            joinBuilder: joinBuilder,
            $removeJoinBuilderFromRootComposer:
                $removeJoinBuilderFromRootComposer,
          ),
    );
    return composer;
  }
}

class $$TaskResultsTableOrderingComposer
    extends Composer<_$AppDatabase, $TaskResultsTable> {
  $$TaskResultsTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get taskId => $composableBuilder(
    column: $table.taskId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<bool> get done => $composableBuilder(
    column: $table.done,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get comment => $composableBuilder(
    column: $table.comment,
    builder: (column) => ColumnOrderings(column),
  );

  $$VisitsTableOrderingComposer get visitId {
    final $$VisitsTableOrderingComposer composer = $composerBuilder(
      composer: this,
      getCurrentColumn: (t) => t.visitId,
      referencedTable: $db.visits,
      getReferencedColumn: (t) => t.id,
      builder:
          (
            joinBuilder, {
            $addJoinBuilderToRootComposer,
            $removeJoinBuilderFromRootComposer,
          }) => $$VisitsTableOrderingComposer(
            $db: $db,
            $table: $db.visits,
            $addJoinBuilderToRootComposer: $addJoinBuilderToRootComposer,
            joinBuilder: joinBuilder,
            $removeJoinBuilderFromRootComposer:
                $removeJoinBuilderFromRootComposer,
          ),
    );
    return composer;
  }
}

class $$TaskResultsTableAnnotationComposer
    extends Composer<_$AppDatabase, $TaskResultsTable> {
  $$TaskResultsTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get taskId =>
      $composableBuilder(column: $table.taskId, builder: (column) => column);

  GeneratedColumn<bool> get done =>
      $composableBuilder(column: $table.done, builder: (column) => column);

  GeneratedColumn<String> get comment =>
      $composableBuilder(column: $table.comment, builder: (column) => column);

  $$VisitsTableAnnotationComposer get visitId {
    final $$VisitsTableAnnotationComposer composer = $composerBuilder(
      composer: this,
      getCurrentColumn: (t) => t.visitId,
      referencedTable: $db.visits,
      getReferencedColumn: (t) => t.id,
      builder:
          (
            joinBuilder, {
            $addJoinBuilderToRootComposer,
            $removeJoinBuilderFromRootComposer,
          }) => $$VisitsTableAnnotationComposer(
            $db: $db,
            $table: $db.visits,
            $addJoinBuilderToRootComposer: $addJoinBuilderToRootComposer,
            joinBuilder: joinBuilder,
            $removeJoinBuilderFromRootComposer:
                $removeJoinBuilderFromRootComposer,
          ),
    );
    return composer;
  }
}

class $$TaskResultsTableTableManager
    extends
        RootTableManager<
          _$AppDatabase,
          $TaskResultsTable,
          TaskResultRow,
          $$TaskResultsTableFilterComposer,
          $$TaskResultsTableOrderingComposer,
          $$TaskResultsTableAnnotationComposer,
          $$TaskResultsTableCreateCompanionBuilder,
          $$TaskResultsTableUpdateCompanionBuilder,
          (TaskResultRow, $$TaskResultsTableReferences),
          TaskResultRow,
          PrefetchHooks Function({bool visitId})
        > {
  $$TaskResultsTableTableManager(_$AppDatabase db, $TaskResultsTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$TaskResultsTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$TaskResultsTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$TaskResultsTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> visitId = const Value.absent(),
                Value<String> taskId = const Value.absent(),
                Value<bool> done = const Value.absent(),
                Value<String?> comment = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => TaskResultsCompanion(
                visitId: visitId,
                taskId: taskId,
                done: done,
                comment: comment,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String visitId,
                required String taskId,
                required bool done,
                Value<String?> comment = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => TaskResultsCompanion.insert(
                visitId: visitId,
                taskId: taskId,
                done: done,
                comment: comment,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$TaskResultsTable, TaskResultRow>(table),
                  $$TaskResultsTableReferences(db, table, e),
                ),
              )
              .toList(),
          prefetchHooksCallback: ({visitId = false}) {
            return PrefetchHooks(
              db: db,
              explicitlyWatchedTables: [],
              addJoins:
                  <
                    T extends TableManagerState<
                      dynamic,
                      dynamic,
                      dynamic,
                      dynamic,
                      dynamic,
                      dynamic,
                      dynamic,
                      dynamic,
                      dynamic,
                      dynamic,
                      dynamic
                    >
                  >(state) {
                    if (visitId) {
                      state = state.withJoin(
                        currentTable: table,
                        currentColumn: table.visitId,
                        referencedTable: $$TaskResultsTableReferences
                            ._visitIdTable(db),
                        referencedColumn: $$TaskResultsTableReferences
                            ._visitIdTable(db)
                            .id,
                      ) as T;
                    }

                    return state;
                  },
              getPrefetchedDataCallback: (items) async {
                return [];
              },
            );
          },
        ),
      );
}

typedef $$TaskResultsTableProcessedTableManager =
    ProcessedTableManager<
      _$AppDatabase,
      $TaskResultsTable,
      TaskResultRow,
      $$TaskResultsTableFilterComposer,
      $$TaskResultsTableOrderingComposer,
      $$TaskResultsTableAnnotationComposer,
      $$TaskResultsTableCreateCompanionBuilder,
      $$TaskResultsTableUpdateCompanionBuilder,
      (TaskResultRow, $$TaskResultsTableReferences),
      TaskResultRow,
      PrefetchHooks Function({bool visitId})
    >;
typedef $$PhotosTableCreateCompanionBuilder = PhotosCompanion Function({
  required String id,
  required String visitId,
  Value<String?> questionKey,
  Value<String?> taskId,
  required String filePath,
  required DateTime takenAt,
  required String source,
  Value<double?> latitude,
  Value<double?> longitude,
  Value<double?> accuracyM,
  Value<int?> sizeBytes,
  Value<String?> sha256,
  required PhotoStatus status,
  Value<int> reuploads,
  Value<String?> rejection,
  Value<DateTime?> rejectedAt,
  Value<bool> awaited,
  Value<int> rowid,
});
typedef $$PhotosTableUpdateCompanionBuilder = PhotosCompanion Function({
  Value<String> id,
  Value<String> visitId,
  Value<String?> questionKey,
  Value<String?> taskId,
  Value<String> filePath,
  Value<DateTime> takenAt,
  Value<String> source,
  Value<double?> latitude,
  Value<double?> longitude,
  Value<double?> accuracyM,
  Value<int?> sizeBytes,
  Value<String?> sha256,
  Value<PhotoStatus> status,
  Value<int> reuploads,
  Value<String?> rejection,
  Value<DateTime?> rejectedAt,
  Value<bool> awaited,
  Value<int> rowid,
});

final class $$PhotosTableReferences
    extends BaseReferences<_$AppDatabase, $PhotosTable, PhotoRow> {
  $$PhotosTableReferences(super.$_db, super.$_table, super.$_typedResult);

  static $VisitsTable _visitIdTable(_$AppDatabase db) =>
      db.visits.createAlias('photos__visit_id__visits__id');

  $$VisitsTableProcessedTableManager get visitId {
    final $_column = $_itemColumn<String>('visit_id')!;

    final manager = $$VisitsTableTableManager(
      $_db,
      $_db.visits,
    ).filter((f) => f.id.sqlEquals($_column));
    final item = $_typedResult.readTableOrNull(_visitIdTable($_db));
    if (item == null) return manager;
    return ProcessedTableManager(
      manager.$state.copyWith(prefetchedData: [item]),
    );
  }
}

class $$PhotosTableFilterComposer
    extends Composer<_$AppDatabase, $PhotosTable> {
  $$PhotosTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get questionKey => $composableBuilder(
    column: $table.questionKey,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get taskId => $composableBuilder(
    column: $table.taskId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get filePath => $composableBuilder(
    column: $table.filePath,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<DateTime> get takenAt => $composableBuilder(
    column: $table.takenAt,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get source => $composableBuilder(
    column: $table.source,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<double> get latitude => $composableBuilder(
    column: $table.latitude,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<double> get longitude => $composableBuilder(
    column: $table.longitude,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<double> get accuracyM => $composableBuilder(
    column: $table.accuracyM,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get sizeBytes => $composableBuilder(
    column: $table.sizeBytes,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get sha256 => $composableBuilder(
    column: $table.sha256,
    builder: (column) => ColumnFilters(column),
  );

  ColumnWithTypeConverterFilters<PhotoStatus, PhotoStatus, String> get status =>
      $composableBuilder(
        column: $table.status,
        builder: (column) => ColumnWithTypeConverterFilters(column),
      );

  ColumnFilters<int> get reuploads => $composableBuilder(
    column: $table.reuploads,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get rejection => $composableBuilder(
    column: $table.rejection,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<DateTime> get rejectedAt => $composableBuilder(
    column: $table.rejectedAt,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<bool> get awaited => $composableBuilder(
    column: $table.awaited,
    builder: (column) => ColumnFilters(column),
  );

  $$VisitsTableFilterComposer get visitId {
    final $$VisitsTableFilterComposer composer = $composerBuilder(
      composer: this,
      getCurrentColumn: (t) => t.visitId,
      referencedTable: $db.visits,
      getReferencedColumn: (t) => t.id,
      builder:
          (
            joinBuilder, {
            $addJoinBuilderToRootComposer,
            $removeJoinBuilderFromRootComposer,
          }) => $$VisitsTableFilterComposer(
            $db: $db,
            $table: $db.visits,
            $addJoinBuilderToRootComposer: $addJoinBuilderToRootComposer,
            joinBuilder: joinBuilder,
            $removeJoinBuilderFromRootComposer:
                $removeJoinBuilderFromRootComposer,
          ),
    );
    return composer;
  }
}

class $$PhotosTableOrderingComposer
    extends Composer<_$AppDatabase, $PhotosTable> {
  $$PhotosTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get questionKey => $composableBuilder(
    column: $table.questionKey,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get taskId => $composableBuilder(
    column: $table.taskId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get filePath => $composableBuilder(
    column: $table.filePath,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<DateTime> get takenAt => $composableBuilder(
    column: $table.takenAt,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get source => $composableBuilder(
    column: $table.source,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<double> get latitude => $composableBuilder(
    column: $table.latitude,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<double> get longitude => $composableBuilder(
    column: $table.longitude,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<double> get accuracyM => $composableBuilder(
    column: $table.accuracyM,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get sizeBytes => $composableBuilder(
    column: $table.sizeBytes,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get sha256 => $composableBuilder(
    column: $table.sha256,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get status => $composableBuilder(
    column: $table.status,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get reuploads => $composableBuilder(
    column: $table.reuploads,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get rejection => $composableBuilder(
    column: $table.rejection,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<DateTime> get rejectedAt => $composableBuilder(
    column: $table.rejectedAt,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<bool> get awaited => $composableBuilder(
    column: $table.awaited,
    builder: (column) => ColumnOrderings(column),
  );

  $$VisitsTableOrderingComposer get visitId {
    final $$VisitsTableOrderingComposer composer = $composerBuilder(
      composer: this,
      getCurrentColumn: (t) => t.visitId,
      referencedTable: $db.visits,
      getReferencedColumn: (t) => t.id,
      builder:
          (
            joinBuilder, {
            $addJoinBuilderToRootComposer,
            $removeJoinBuilderFromRootComposer,
          }) => $$VisitsTableOrderingComposer(
            $db: $db,
            $table: $db.visits,
            $addJoinBuilderToRootComposer: $addJoinBuilderToRootComposer,
            joinBuilder: joinBuilder,
            $removeJoinBuilderFromRootComposer:
                $removeJoinBuilderFromRootComposer,
          ),
    );
    return composer;
  }
}

class $$PhotosTableAnnotationComposer
    extends Composer<_$AppDatabase, $PhotosTable> {
  $$PhotosTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get id =>
      $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get questionKey => $composableBuilder(
    column: $table.questionKey,
    builder: (column) => column,
  );

  GeneratedColumn<String> get taskId =>
      $composableBuilder(column: $table.taskId, builder: (column) => column);

  GeneratedColumn<String> get filePath =>
      $composableBuilder(column: $table.filePath, builder: (column) => column);

  GeneratedColumn<DateTime> get takenAt =>
      $composableBuilder(column: $table.takenAt, builder: (column) => column);

  GeneratedColumn<String> get source =>
      $composableBuilder(column: $table.source, builder: (column) => column);

  GeneratedColumn<double> get latitude =>
      $composableBuilder(column: $table.latitude, builder: (column) => column);

  GeneratedColumn<double> get longitude =>
      $composableBuilder(column: $table.longitude, builder: (column) => column);

  GeneratedColumn<double> get accuracyM =>
      $composableBuilder(column: $table.accuracyM, builder: (column) => column);

  GeneratedColumn<int> get sizeBytes =>
      $composableBuilder(column: $table.sizeBytes, builder: (column) => column);

  GeneratedColumn<String> get sha256 =>
      $composableBuilder(column: $table.sha256, builder: (column) => column);

  GeneratedColumnWithTypeConverter<PhotoStatus, String> get status =>
      $composableBuilder(column: $table.status, builder: (column) => column);

  GeneratedColumn<int> get reuploads =>
      $composableBuilder(column: $table.reuploads, builder: (column) => column);

  GeneratedColumn<String> get rejection =>
      $composableBuilder(column: $table.rejection, builder: (column) => column);

  GeneratedColumn<DateTime> get rejectedAt => $composableBuilder(
    column: $table.rejectedAt,
    builder: (column) => column,
  );

  GeneratedColumn<bool> get awaited =>
      $composableBuilder(column: $table.awaited, builder: (column) => column);

  $$VisitsTableAnnotationComposer get visitId {
    final $$VisitsTableAnnotationComposer composer = $composerBuilder(
      composer: this,
      getCurrentColumn: (t) => t.visitId,
      referencedTable: $db.visits,
      getReferencedColumn: (t) => t.id,
      builder:
          (
            joinBuilder, {
            $addJoinBuilderToRootComposer,
            $removeJoinBuilderFromRootComposer,
          }) => $$VisitsTableAnnotationComposer(
            $db: $db,
            $table: $db.visits,
            $addJoinBuilderToRootComposer: $addJoinBuilderToRootComposer,
            joinBuilder: joinBuilder,
            $removeJoinBuilderFromRootComposer:
                $removeJoinBuilderFromRootComposer,
          ),
    );
    return composer;
  }
}

class $$PhotosTableTableManager
    extends
        RootTableManager<
          _$AppDatabase,
          $PhotosTable,
          PhotoRow,
          $$PhotosTableFilterComposer,
          $$PhotosTableOrderingComposer,
          $$PhotosTableAnnotationComposer,
          $$PhotosTableCreateCompanionBuilder,
          $$PhotosTableUpdateCompanionBuilder,
          (PhotoRow, $$PhotosTableReferences),
          PhotoRow,
          PrefetchHooks Function({bool visitId})
        > {
  $$PhotosTableTableManager(_$AppDatabase db, $PhotosTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$PhotosTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$PhotosTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$PhotosTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> id = const Value.absent(),
                Value<String> visitId = const Value.absent(),
                Value<String?> questionKey = const Value.absent(),
                Value<String?> taskId = const Value.absent(),
                Value<String> filePath = const Value.absent(),
                Value<DateTime> takenAt = const Value.absent(),
                Value<String> source = const Value.absent(),
                Value<double?> latitude = const Value.absent(),
                Value<double?> longitude = const Value.absent(),
                Value<double?> accuracyM = const Value.absent(),
                Value<int?> sizeBytes = const Value.absent(),
                Value<String?> sha256 = const Value.absent(),
                Value<PhotoStatus> status = const Value.absent(),
                Value<int> reuploads = const Value.absent(),
                Value<String?> rejection = const Value.absent(),
                Value<DateTime?> rejectedAt = const Value.absent(),
                Value<bool> awaited = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => PhotosCompanion(
                id: id,
                visitId: visitId,
                questionKey: questionKey,
                taskId: taskId,
                filePath: filePath,
                takenAt: takenAt,
                source: source,
                latitude: latitude,
                longitude: longitude,
                accuracyM: accuracyM,
                sizeBytes: sizeBytes,
                sha256: sha256,
                status: status,
                reuploads: reuploads,
                rejection: rejection,
                rejectedAt: rejectedAt,
                awaited: awaited,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String id,
                required String visitId,
                Value<String?> questionKey = const Value.absent(),
                Value<String?> taskId = const Value.absent(),
                required String filePath,
                required DateTime takenAt,
                required String source,
                Value<double?> latitude = const Value.absent(),
                Value<double?> longitude = const Value.absent(),
                Value<double?> accuracyM = const Value.absent(),
                Value<int?> sizeBytes = const Value.absent(),
                Value<String?> sha256 = const Value.absent(),
                required PhotoStatus status,
                Value<int> reuploads = const Value.absent(),
                Value<String?> rejection = const Value.absent(),
                Value<DateTime?> rejectedAt = const Value.absent(),
                Value<bool> awaited = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => PhotosCompanion.insert(
                id: id,
                visitId: visitId,
                questionKey: questionKey,
                taskId: taskId,
                filePath: filePath,
                takenAt: takenAt,
                source: source,
                latitude: latitude,
                longitude: longitude,
                accuracyM: accuracyM,
                sizeBytes: sizeBytes,
                sha256: sha256,
                status: status,
                reuploads: reuploads,
                rejection: rejection,
                rejectedAt: rejectedAt,
                awaited: awaited,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$PhotosTable, PhotoRow>(table),
                  $$PhotosTableReferences(db, table, e),
                ),
              )
              .toList(),
          prefetchHooksCallback: ({visitId = false}) {
            return PrefetchHooks(
              db: db,
              explicitlyWatchedTables: [],
              addJoins:
                  <
                    T extends TableManagerState<
                      dynamic,
                      dynamic,
                      dynamic,
                      dynamic,
                      dynamic,
                      dynamic,
                      dynamic,
                      dynamic,
                      dynamic,
                      dynamic,
                      dynamic
                    >
                  >(state) {
                    if (visitId) {
                      state = state.withJoin(
                        currentTable: table,
                        currentColumn: table.visitId,
                        referencedTable: $$PhotosTableReferences._visitIdTable(
                          db,
                        ),
                        referencedColumn: $$PhotosTableReferences
                            ._visitIdTable(db)
                            .id,
                      ) as T;
                    }

                    return state;
                  },
              getPrefetchedDataCallback: (items) async {
                return [];
              },
            );
          },
        ),
      );
}

typedef $$PhotosTableProcessedTableManager =
    ProcessedTableManager<
      _$AppDatabase,
      $PhotosTable,
      PhotoRow,
      $$PhotosTableFilterComposer,
      $$PhotosTableOrderingComposer,
      $$PhotosTableAnnotationComposer,
      $$PhotosTableCreateCompanionBuilder,
      $$PhotosTableUpdateCompanionBuilder,
      (PhotoRow, $$PhotosTableReferences),
      PhotoRow,
      PrefetchHooks Function({bool visitId})
    >;
typedef $$OutboxTableCreateCompanionBuilder = OutboxCompanion Function({
  Value<int> id,
  required OutboxKind kind,
  required String entityId,
  Value<int> attempts,
  Value<DateTime?> nextAttemptAt,
  Value<String?> lastError,
  required DateTime createdAt,
});
typedef $$OutboxTableUpdateCompanionBuilder = OutboxCompanion Function({
  Value<int> id,
  Value<OutboxKind> kind,
  Value<String> entityId,
  Value<int> attempts,
  Value<DateTime?> nextAttemptAt,
  Value<String?> lastError,
  Value<DateTime> createdAt,
});

class $$OutboxTableFilterComposer
    extends Composer<_$AppDatabase, $OutboxTable> {
  $$OutboxTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<int> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnFilters(column),
  );

  ColumnWithTypeConverterFilters<OutboxKind, OutboxKind, String> get kind =>
      $composableBuilder(
        column: $table.kind,
        builder: (column) => ColumnWithTypeConverterFilters(column),
      );

  ColumnFilters<String> get entityId => $composableBuilder(
    column: $table.entityId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get attempts => $composableBuilder(
    column: $table.attempts,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<DateTime> get nextAttemptAt => $composableBuilder(
    column: $table.nextAttemptAt,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get lastError => $composableBuilder(
    column: $table.lastError,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<DateTime> get createdAt => $composableBuilder(
    column: $table.createdAt,
    builder: (column) => ColumnFilters(column),
  );
}

class $$OutboxTableOrderingComposer
    extends Composer<_$AppDatabase, $OutboxTable> {
  $$OutboxTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<int> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get kind => $composableBuilder(
    column: $table.kind,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get entityId => $composableBuilder(
    column: $table.entityId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get attempts => $composableBuilder(
    column: $table.attempts,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<DateTime> get nextAttemptAt => $composableBuilder(
    column: $table.nextAttemptAt,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get lastError => $composableBuilder(
    column: $table.lastError,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<DateTime> get createdAt => $composableBuilder(
    column: $table.createdAt,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$OutboxTableAnnotationComposer
    extends Composer<_$AppDatabase, $OutboxTable> {
  $$OutboxTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<int> get id =>
      $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumnWithTypeConverter<OutboxKind, String> get kind =>
      $composableBuilder(column: $table.kind, builder: (column) => column);

  GeneratedColumn<String> get entityId =>
      $composableBuilder(column: $table.entityId, builder: (column) => column);

  GeneratedColumn<int> get attempts =>
      $composableBuilder(column: $table.attempts, builder: (column) => column);

  GeneratedColumn<DateTime> get nextAttemptAt => $composableBuilder(
    column: $table.nextAttemptAt,
    builder: (column) => column,
  );

  GeneratedColumn<String> get lastError =>
      $composableBuilder(column: $table.lastError, builder: (column) => column);

  GeneratedColumn<DateTime> get createdAt =>
      $composableBuilder(column: $table.createdAt, builder: (column) => column);
}

class $$OutboxTableTableManager
    extends
        RootTableManager<
          _$AppDatabase,
          $OutboxTable,
          OutboxRow,
          $$OutboxTableFilterComposer,
          $$OutboxTableOrderingComposer,
          $$OutboxTableAnnotationComposer,
          $$OutboxTableCreateCompanionBuilder,
          $$OutboxTableUpdateCompanionBuilder,
          (OutboxRow, BaseReferences<_$AppDatabase, $OutboxTable, OutboxRow>),
          OutboxRow,
          PrefetchHooks Function()
        > {
  $$OutboxTableTableManager(_$AppDatabase db, $OutboxTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$OutboxTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$OutboxTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$OutboxTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<int> id = const Value.absent(),
                Value<OutboxKind> kind = const Value.absent(),
                Value<String> entityId = const Value.absent(),
                Value<int> attempts = const Value.absent(),
                Value<DateTime?> nextAttemptAt = const Value.absent(),
                Value<String?> lastError = const Value.absent(),
                Value<DateTime> createdAt = const Value.absent(),
              }) => OutboxCompanion(
                id: id,
                kind: kind,
                entityId: entityId,
                attempts: attempts,
                nextAttemptAt: nextAttemptAt,
                lastError: lastError,
                createdAt: createdAt,
              ),
          createCompanionCallback:
              ({
                Value<int> id = const Value.absent(),
                required OutboxKind kind,
                required String entityId,
                Value<int> attempts = const Value.absent(),
                Value<DateTime?> nextAttemptAt = const Value.absent(),
                Value<String?> lastError = const Value.absent(),
                required DateTime createdAt,
              }) => OutboxCompanion.insert(
                id: id,
                kind: kind,
                entityId: entityId,
                attempts: attempts,
                nextAttemptAt: nextAttemptAt,
                lastError: lastError,
                createdAt: createdAt,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$OutboxTable, OutboxRow>(table),
                  BaseReferences<_$AppDatabase, $OutboxTable, OutboxRow>(
                    db,
                    table,
                    e,
                  ),
                ),
              )
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$OutboxTableProcessedTableManager =
    ProcessedTableManager<
      _$AppDatabase,
      $OutboxTable,
      OutboxRow,
      $$OutboxTableFilterComposer,
      $$OutboxTableOrderingComposer,
      $$OutboxTableAnnotationComposer,
      $$OutboxTableCreateCompanionBuilder,
      $$OutboxTableUpdateCompanionBuilder,
      (OutboxRow, BaseReferences<_$AppDatabase, $OutboxTable, OutboxRow>),
      OutboxRow,
      PrefetchHooks Function()
    >;
typedef $$SyncStateTableCreateCompanionBuilder = SyncStateCompanion Function({
  required String key,
  Value<String?> value,
  Value<int> rowid,
});
typedef $$SyncStateTableUpdateCompanionBuilder = SyncStateCompanion Function({
  Value<String> key,
  Value<String?> value,
  Value<int> rowid,
});

class $$SyncStateTableFilterComposer
    extends Composer<_$AppDatabase, $SyncStateTable> {
  $$SyncStateTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get key => $composableBuilder(
    column: $table.key,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get value => $composableBuilder(
    column: $table.value,
    builder: (column) => ColumnFilters(column),
  );
}

class $$SyncStateTableOrderingComposer
    extends Composer<_$AppDatabase, $SyncStateTable> {
  $$SyncStateTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get key => $composableBuilder(
    column: $table.key,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get value => $composableBuilder(
    column: $table.value,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$SyncStateTableAnnotationComposer
    extends Composer<_$AppDatabase, $SyncStateTable> {
  $$SyncStateTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get key =>
      $composableBuilder(column: $table.key, builder: (column) => column);

  GeneratedColumn<String> get value =>
      $composableBuilder(column: $table.value, builder: (column) => column);
}

class $$SyncStateTableTableManager
    extends
        RootTableManager<
          _$AppDatabase,
          $SyncStateTable,
          SyncStateRow,
          $$SyncStateTableFilterComposer,
          $$SyncStateTableOrderingComposer,
          $$SyncStateTableAnnotationComposer,
          $$SyncStateTableCreateCompanionBuilder,
          $$SyncStateTableUpdateCompanionBuilder,
          (
            SyncStateRow,
            BaseReferences<_$AppDatabase, $SyncStateTable, SyncStateRow>,
          ),
          SyncStateRow,
          PrefetchHooks Function()
        > {
  $$SyncStateTableTableManager(_$AppDatabase db, $SyncStateTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$SyncStateTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$SyncStateTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$SyncStateTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback: ({
            Value<String> key = const Value.absent(),
            Value<String?> value = const Value.absent(),
            Value<int> rowid = const Value.absent(),
          }) => SyncStateCompanion(key: key, value: value, rowid: rowid),
          createCompanionCallback: ({
            required String key,
            Value<String?> value = const Value.absent(),
            Value<int> rowid = const Value.absent(),
          }) => SyncStateCompanion.insert(key: key, value: value, rowid: rowid),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$SyncStateTable, SyncStateRow>(table),
                  BaseReferences<_$AppDatabase, $SyncStateTable, SyncStateRow>(
                    db,
                    table,
                    e,
                  ),
                ),
              )
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$SyncStateTableProcessedTableManager =
    ProcessedTableManager<
      _$AppDatabase,
      $SyncStateTable,
      SyncStateRow,
      $$SyncStateTableFilterComposer,
      $$SyncStateTableOrderingComposer,
      $$SyncStateTableAnnotationComposer,
      $$SyncStateTableCreateCompanionBuilder,
      $$SyncStateTableUpdateCompanionBuilder,
      (
        SyncStateRow,
        BaseReferences<_$AppDatabase, $SyncStateTable, SyncStateRow>,
      ),
      SyncStateRow,
      PrefetchHooks Function()
    >;
typedef $$LocationPointsTableCreateCompanionBuilder =
    LocationPointsCompanion Function({
      required String id,
      required String userId,
      required String projectId,
      required String source,
      required double latitude,
      required double longitude,
      required double accuracyM,
      required DateTime measuredAt,
      Value<String?> visitId,
      Value<int> rowid,
    });
typedef $$LocationPointsTableUpdateCompanionBuilder =
    LocationPointsCompanion Function({
      Value<String> id,
      Value<String> userId,
      Value<String> projectId,
      Value<String> source,
      Value<double> latitude,
      Value<double> longitude,
      Value<double> accuracyM,
      Value<DateTime> measuredAt,
      Value<String?> visitId,
      Value<int> rowid,
    });

class $$LocationPointsTableFilterComposer
    extends Composer<_$AppDatabase, $LocationPointsTable> {
  $$LocationPointsTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get userId => $composableBuilder(
    column: $table.userId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get projectId => $composableBuilder(
    column: $table.projectId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get source => $composableBuilder(
    column: $table.source,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<double> get latitude => $composableBuilder(
    column: $table.latitude,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<double> get longitude => $composableBuilder(
    column: $table.longitude,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<double> get accuracyM => $composableBuilder(
    column: $table.accuracyM,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<DateTime> get measuredAt => $composableBuilder(
    column: $table.measuredAt,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get visitId => $composableBuilder(
    column: $table.visitId,
    builder: (column) => ColumnFilters(column),
  );
}

class $$LocationPointsTableOrderingComposer
    extends Composer<_$AppDatabase, $LocationPointsTable> {
  $$LocationPointsTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get userId => $composableBuilder(
    column: $table.userId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get projectId => $composableBuilder(
    column: $table.projectId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get source => $composableBuilder(
    column: $table.source,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<double> get latitude => $composableBuilder(
    column: $table.latitude,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<double> get longitude => $composableBuilder(
    column: $table.longitude,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<double> get accuracyM => $composableBuilder(
    column: $table.accuracyM,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<DateTime> get measuredAt => $composableBuilder(
    column: $table.measuredAt,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get visitId => $composableBuilder(
    column: $table.visitId,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$LocationPointsTableAnnotationComposer
    extends Composer<_$AppDatabase, $LocationPointsTable> {
  $$LocationPointsTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get id =>
      $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get userId =>
      $composableBuilder(column: $table.userId, builder: (column) => column);

  GeneratedColumn<String> get projectId =>
      $composableBuilder(column: $table.projectId, builder: (column) => column);

  GeneratedColumn<String> get source =>
      $composableBuilder(column: $table.source, builder: (column) => column);

  GeneratedColumn<double> get latitude =>
      $composableBuilder(column: $table.latitude, builder: (column) => column);

  GeneratedColumn<double> get longitude =>
      $composableBuilder(column: $table.longitude, builder: (column) => column);

  GeneratedColumn<double> get accuracyM =>
      $composableBuilder(column: $table.accuracyM, builder: (column) => column);

  GeneratedColumn<DateTime> get measuredAt => $composableBuilder(
    column: $table.measuredAt,
    builder: (column) => column,
  );

  GeneratedColumn<String> get visitId =>
      $composableBuilder(column: $table.visitId, builder: (column) => column);
}

class $$LocationPointsTableTableManager
    extends
        RootTableManager<
          _$AppDatabase,
          $LocationPointsTable,
          LocationPointRow,
          $$LocationPointsTableFilterComposer,
          $$LocationPointsTableOrderingComposer,
          $$LocationPointsTableAnnotationComposer,
          $$LocationPointsTableCreateCompanionBuilder,
          $$LocationPointsTableUpdateCompanionBuilder,
          (
            LocationPointRow,
            BaseReferences<
              _$AppDatabase,
              $LocationPointsTable,
              LocationPointRow
            >,
          ),
          LocationPointRow,
          PrefetchHooks Function()
        > {
  $$LocationPointsTableTableManager(
    _$AppDatabase db,
    $LocationPointsTable table,
  ) : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$LocationPointsTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$LocationPointsTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$LocationPointsTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> id = const Value.absent(),
                Value<String> userId = const Value.absent(),
                Value<String> projectId = const Value.absent(),
                Value<String> source = const Value.absent(),
                Value<double> latitude = const Value.absent(),
                Value<double> longitude = const Value.absent(),
                Value<double> accuracyM = const Value.absent(),
                Value<DateTime> measuredAt = const Value.absent(),
                Value<String?> visitId = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => LocationPointsCompanion(
                id: id,
                userId: userId,
                projectId: projectId,
                source: source,
                latitude: latitude,
                longitude: longitude,
                accuracyM: accuracyM,
                measuredAt: measuredAt,
                visitId: visitId,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String id,
                required String userId,
                required String projectId,
                required String source,
                required double latitude,
                required double longitude,
                required double accuracyM,
                required DateTime measuredAt,
                Value<String?> visitId = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => LocationPointsCompanion.insert(
                id: id,
                userId: userId,
                projectId: projectId,
                source: source,
                latitude: latitude,
                longitude: longitude,
                accuracyM: accuracyM,
                measuredAt: measuredAt,
                visitId: visitId,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$LocationPointsTable, LocationPointRow>(table),
                  BaseReferences<
                    _$AppDatabase,
                    $LocationPointsTable,
                    LocationPointRow
                  >(db, table, e),
                ),
              )
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$LocationPointsTableProcessedTableManager =
    ProcessedTableManager<
      _$AppDatabase,
      $LocationPointsTable,
      LocationPointRow,
      $$LocationPointsTableFilterComposer,
      $$LocationPointsTableOrderingComposer,
      $$LocationPointsTableAnnotationComposer,
      $$LocationPointsTableCreateCompanionBuilder,
      $$LocationPointsTableUpdateCompanionBuilder,
      (
        LocationPointRow,
        BaseReferences<_$AppDatabase, $LocationPointsTable, LocationPointRow>,
      ),
      LocationPointRow,
      PrefetchHooks Function()
    >;
typedef $$ProductGroupsTableCreateCompanionBuilder =
    ProductGroupsCompanion Function({
      required String id,
      required String name,
      Value<String?> parentId,
      Value<int?> sortIndex,
      required String productIds,
      Value<int?> fetchGeneration,
      Value<int> rowid,
    });
typedef $$ProductGroupsTableUpdateCompanionBuilder =
    ProductGroupsCompanion Function({
      Value<String> id,
      Value<String> name,
      Value<String?> parentId,
      Value<int?> sortIndex,
      Value<String> productIds,
      Value<int?> fetchGeneration,
      Value<int> rowid,
    });

class $$ProductGroupsTableFilterComposer
    extends Composer<_$AppDatabase, $ProductGroupsTable> {
  $$ProductGroupsTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get name => $composableBuilder(
    column: $table.name,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get parentId => $composableBuilder(
    column: $table.parentId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get sortIndex => $composableBuilder(
    column: $table.sortIndex,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get productIds => $composableBuilder(
    column: $table.productIds,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => ColumnFilters(column),
  );
}

class $$ProductGroupsTableOrderingComposer
    extends Composer<_$AppDatabase, $ProductGroupsTable> {
  $$ProductGroupsTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get name => $composableBuilder(
    column: $table.name,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get parentId => $composableBuilder(
    column: $table.parentId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get sortIndex => $composableBuilder(
    column: $table.sortIndex,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get productIds => $composableBuilder(
    column: $table.productIds,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$ProductGroupsTableAnnotationComposer
    extends Composer<_$AppDatabase, $ProductGroupsTable> {
  $$ProductGroupsTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get id =>
      $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get name =>
      $composableBuilder(column: $table.name, builder: (column) => column);

  GeneratedColumn<String> get parentId =>
      $composableBuilder(column: $table.parentId, builder: (column) => column);

  GeneratedColumn<int> get sortIndex =>
      $composableBuilder(column: $table.sortIndex, builder: (column) => column);

  GeneratedColumn<String> get productIds => $composableBuilder(
    column: $table.productIds,
    builder: (column) => column,
  );

  GeneratedColumn<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => column,
  );
}

class $$ProductGroupsTableTableManager
    extends
        RootTableManager<
          _$AppDatabase,
          $ProductGroupsTable,
          ProductGroupRow,
          $$ProductGroupsTableFilterComposer,
          $$ProductGroupsTableOrderingComposer,
          $$ProductGroupsTableAnnotationComposer,
          $$ProductGroupsTableCreateCompanionBuilder,
          $$ProductGroupsTableUpdateCompanionBuilder,
          (
            ProductGroupRow,
            BaseReferences<_$AppDatabase, $ProductGroupsTable, ProductGroupRow>,
          ),
          ProductGroupRow,
          PrefetchHooks Function()
        > {
  $$ProductGroupsTableTableManager(_$AppDatabase db, $ProductGroupsTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$ProductGroupsTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$ProductGroupsTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$ProductGroupsTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> id = const Value.absent(),
                Value<String> name = const Value.absent(),
                Value<String?> parentId = const Value.absent(),
                Value<int?> sortIndex = const Value.absent(),
                Value<String> productIds = const Value.absent(),
                Value<int?> fetchGeneration = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => ProductGroupsCompanion(
                id: id,
                name: name,
                parentId: parentId,
                sortIndex: sortIndex,
                productIds: productIds,
                fetchGeneration: fetchGeneration,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String id,
                required String name,
                Value<String?> parentId = const Value.absent(),
                Value<int?> sortIndex = const Value.absent(),
                required String productIds,
                Value<int?> fetchGeneration = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => ProductGroupsCompanion.insert(
                id: id,
                name: name,
                parentId: parentId,
                sortIndex: sortIndex,
                productIds: productIds,
                fetchGeneration: fetchGeneration,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$ProductGroupsTable, ProductGroupRow>(table),
                  BaseReferences<
                    _$AppDatabase,
                    $ProductGroupsTable,
                    ProductGroupRow
                  >(db, table, e),
                ),
              )
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$ProductGroupsTableProcessedTableManager =
    ProcessedTableManager<
      _$AppDatabase,
      $ProductGroupsTable,
      ProductGroupRow,
      $$ProductGroupsTableFilterComposer,
      $$ProductGroupsTableOrderingComposer,
      $$ProductGroupsTableAnnotationComposer,
      $$ProductGroupsTableCreateCompanionBuilder,
      $$ProductGroupsTableUpdateCompanionBuilder,
      (
        ProductGroupRow,
        BaseReferences<_$AppDatabase, $ProductGroupsTable, ProductGroupRow>,
      ),
      ProductGroupRow,
      PrefetchHooks Function()
    >;
typedef $$PriceListsTableCreateCompanionBuilder = PriceListsCompanion Function({
  required String id,
  required String name,
  Value<int?> fetchGeneration,
  Value<int> rowid,
});
typedef $$PriceListsTableUpdateCompanionBuilder = PriceListsCompanion Function({
  Value<String> id,
  Value<String> name,
  Value<int?> fetchGeneration,
  Value<int> rowid,
});

class $$PriceListsTableFilterComposer
    extends Composer<_$AppDatabase, $PriceListsTable> {
  $$PriceListsTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get name => $composableBuilder(
    column: $table.name,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => ColumnFilters(column),
  );
}

class $$PriceListsTableOrderingComposer
    extends Composer<_$AppDatabase, $PriceListsTable> {
  $$PriceListsTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get name => $composableBuilder(
    column: $table.name,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$PriceListsTableAnnotationComposer
    extends Composer<_$AppDatabase, $PriceListsTable> {
  $$PriceListsTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get id =>
      $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get name =>
      $composableBuilder(column: $table.name, builder: (column) => column);

  GeneratedColumn<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => column,
  );
}

class $$PriceListsTableTableManager
    extends
        RootTableManager<
          _$AppDatabase,
          $PriceListsTable,
          PriceListRow,
          $$PriceListsTableFilterComposer,
          $$PriceListsTableOrderingComposer,
          $$PriceListsTableAnnotationComposer,
          $$PriceListsTableCreateCompanionBuilder,
          $$PriceListsTableUpdateCompanionBuilder,
          (
            PriceListRow,
            BaseReferences<_$AppDatabase, $PriceListsTable, PriceListRow>,
          ),
          PriceListRow,
          PrefetchHooks Function()
        > {
  $$PriceListsTableTableManager(_$AppDatabase db, $PriceListsTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$PriceListsTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$PriceListsTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$PriceListsTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> id = const Value.absent(),
                Value<String> name = const Value.absent(),
                Value<int?> fetchGeneration = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => PriceListsCompanion(
                id: id,
                name: name,
                fetchGeneration: fetchGeneration,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String id,
                required String name,
                Value<int?> fetchGeneration = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => PriceListsCompanion.insert(
                id: id,
                name: name,
                fetchGeneration: fetchGeneration,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$PriceListsTable, PriceListRow>(table),
                  BaseReferences<_$AppDatabase, $PriceListsTable, PriceListRow>(
                    db,
                    table,
                    e,
                  ),
                ),
              )
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$PriceListsTableProcessedTableManager =
    ProcessedTableManager<
      _$AppDatabase,
      $PriceListsTable,
      PriceListRow,
      $$PriceListsTableFilterComposer,
      $$PriceListsTableOrderingComposer,
      $$PriceListsTableAnnotationComposer,
      $$PriceListsTableCreateCompanionBuilder,
      $$PriceListsTableUpdateCompanionBuilder,
      (
        PriceListRow,
        BaseReferences<_$AppDatabase, $PriceListsTable, PriceListRow>,
      ),
      PriceListRow,
      PrefetchHooks Function()
    >;
typedef $$PricesTableCreateCompanionBuilder = PricesCompanion Function({
  required String id,
  required String priceListId,
  required String productId,
  required String price,
  Value<int?> fetchGeneration,
  Value<int> rowid,
});
typedef $$PricesTableUpdateCompanionBuilder = PricesCompanion Function({
  Value<String> id,
  Value<String> priceListId,
  Value<String> productId,
  Value<String> price,
  Value<int?> fetchGeneration,
  Value<int> rowid,
});

class $$PricesTableFilterComposer
    extends Composer<_$AppDatabase, $PricesTable> {
  $$PricesTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get priceListId => $composableBuilder(
    column: $table.priceListId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get productId => $composableBuilder(
    column: $table.productId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get price => $composableBuilder(
    column: $table.price,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => ColumnFilters(column),
  );
}

class $$PricesTableOrderingComposer
    extends Composer<_$AppDatabase, $PricesTable> {
  $$PricesTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get priceListId => $composableBuilder(
    column: $table.priceListId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get productId => $composableBuilder(
    column: $table.productId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get price => $composableBuilder(
    column: $table.price,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$PricesTableAnnotationComposer
    extends Composer<_$AppDatabase, $PricesTable> {
  $$PricesTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get id =>
      $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get priceListId => $composableBuilder(
    column: $table.priceListId,
    builder: (column) => column,
  );

  GeneratedColumn<String> get productId =>
      $composableBuilder(column: $table.productId, builder: (column) => column);

  GeneratedColumn<String> get price =>
      $composableBuilder(column: $table.price, builder: (column) => column);

  GeneratedColumn<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => column,
  );
}

class $$PricesTableTableManager
    extends
        RootTableManager<
          _$AppDatabase,
          $PricesTable,
          PriceRow,
          $$PricesTableFilterComposer,
          $$PricesTableOrderingComposer,
          $$PricesTableAnnotationComposer,
          $$PricesTableCreateCompanionBuilder,
          $$PricesTableUpdateCompanionBuilder,
          (PriceRow, BaseReferences<_$AppDatabase, $PricesTable, PriceRow>),
          PriceRow,
          PrefetchHooks Function()
        > {
  $$PricesTableTableManager(_$AppDatabase db, $PricesTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$PricesTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$PricesTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$PricesTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> id = const Value.absent(),
                Value<String> priceListId = const Value.absent(),
                Value<String> productId = const Value.absent(),
                Value<String> price = const Value.absent(),
                Value<int?> fetchGeneration = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => PricesCompanion(
                id: id,
                priceListId: priceListId,
                productId: productId,
                price: price,
                fetchGeneration: fetchGeneration,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String id,
                required String priceListId,
                required String productId,
                required String price,
                Value<int?> fetchGeneration = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => PricesCompanion.insert(
                id: id,
                priceListId: priceListId,
                productId: productId,
                price: price,
                fetchGeneration: fetchGeneration,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$PricesTable, PriceRow>(table),
                  BaseReferences<_$AppDatabase, $PricesTable, PriceRow>(
                    db,
                    table,
                    e,
                  ),
                ),
              )
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$PricesTableProcessedTableManager =
    ProcessedTableManager<
      _$AppDatabase,
      $PricesTable,
      PriceRow,
      $$PricesTableFilterComposer,
      $$PricesTableOrderingComposer,
      $$PricesTableAnnotationComposer,
      $$PricesTableCreateCompanionBuilder,
      $$PricesTableUpdateCompanionBuilder,
      (PriceRow, BaseReferences<_$AppDatabase, $PricesTable, PriceRow>),
      PriceRow,
      PrefetchHooks Function()
    >;
typedef $$WarehousesTableCreateCompanionBuilder = WarehousesCompanion Function({
  required String id,
  required String name,
  Value<int?> fetchGeneration,
  Value<int> rowid,
});
typedef $$WarehousesTableUpdateCompanionBuilder = WarehousesCompanion Function({
  Value<String> id,
  Value<String> name,
  Value<int?> fetchGeneration,
  Value<int> rowid,
});

class $$WarehousesTableFilterComposer
    extends Composer<_$AppDatabase, $WarehousesTable> {
  $$WarehousesTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get name => $composableBuilder(
    column: $table.name,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => ColumnFilters(column),
  );
}

class $$WarehousesTableOrderingComposer
    extends Composer<_$AppDatabase, $WarehousesTable> {
  $$WarehousesTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get name => $composableBuilder(
    column: $table.name,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$WarehousesTableAnnotationComposer
    extends Composer<_$AppDatabase, $WarehousesTable> {
  $$WarehousesTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get id =>
      $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get name =>
      $composableBuilder(column: $table.name, builder: (column) => column);

  GeneratedColumn<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => column,
  );
}

class $$WarehousesTableTableManager
    extends
        RootTableManager<
          _$AppDatabase,
          $WarehousesTable,
          WarehouseRow,
          $$WarehousesTableFilterComposer,
          $$WarehousesTableOrderingComposer,
          $$WarehousesTableAnnotationComposer,
          $$WarehousesTableCreateCompanionBuilder,
          $$WarehousesTableUpdateCompanionBuilder,
          (
            WarehouseRow,
            BaseReferences<_$AppDatabase, $WarehousesTable, WarehouseRow>,
          ),
          WarehouseRow,
          PrefetchHooks Function()
        > {
  $$WarehousesTableTableManager(_$AppDatabase db, $WarehousesTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$WarehousesTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$WarehousesTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$WarehousesTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> id = const Value.absent(),
                Value<String> name = const Value.absent(),
                Value<int?> fetchGeneration = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => WarehousesCompanion(
                id: id,
                name: name,
                fetchGeneration: fetchGeneration,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String id,
                required String name,
                Value<int?> fetchGeneration = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => WarehousesCompanion.insert(
                id: id,
                name: name,
                fetchGeneration: fetchGeneration,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$WarehousesTable, WarehouseRow>(table),
                  BaseReferences<_$AppDatabase, $WarehousesTable, WarehouseRow>(
                    db,
                    table,
                    e,
                  ),
                ),
              )
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$WarehousesTableProcessedTableManager =
    ProcessedTableManager<
      _$AppDatabase,
      $WarehousesTable,
      WarehouseRow,
      $$WarehousesTableFilterComposer,
      $$WarehousesTableOrderingComposer,
      $$WarehousesTableAnnotationComposer,
      $$WarehousesTableCreateCompanionBuilder,
      $$WarehousesTableUpdateCompanionBuilder,
      (
        WarehouseRow,
        BaseReferences<_$AppDatabase, $WarehousesTable, WarehouseRow>,
      ),
      WarehouseRow,
      PrefetchHooks Function()
    >;
typedef $$StockTableCreateCompanionBuilder = StockCompanion Function({
  required String id,
  required String warehouseId,
  required String productId,
  required int quantity,
  required DateTime updatedAt,
  Value<int?> fetchGeneration,
  Value<int> rowid,
});
typedef $$StockTableUpdateCompanionBuilder = StockCompanion Function({
  Value<String> id,
  Value<String> warehouseId,
  Value<String> productId,
  Value<int> quantity,
  Value<DateTime> updatedAt,
  Value<int?> fetchGeneration,
  Value<int> rowid,
});

class $$StockTableFilterComposer extends Composer<_$AppDatabase, $StockTable> {
  $$StockTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get warehouseId => $composableBuilder(
    column: $table.warehouseId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get productId => $composableBuilder(
    column: $table.productId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get quantity => $composableBuilder(
    column: $table.quantity,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<DateTime> get updatedAt => $composableBuilder(
    column: $table.updatedAt,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => ColumnFilters(column),
  );
}

class $$StockTableOrderingComposer
    extends Composer<_$AppDatabase, $StockTable> {
  $$StockTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get warehouseId => $composableBuilder(
    column: $table.warehouseId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get productId => $composableBuilder(
    column: $table.productId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get quantity => $composableBuilder(
    column: $table.quantity,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<DateTime> get updatedAt => $composableBuilder(
    column: $table.updatedAt,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$StockTableAnnotationComposer
    extends Composer<_$AppDatabase, $StockTable> {
  $$StockTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get id =>
      $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get warehouseId => $composableBuilder(
    column: $table.warehouseId,
    builder: (column) => column,
  );

  GeneratedColumn<String> get productId =>
      $composableBuilder(column: $table.productId, builder: (column) => column);

  GeneratedColumn<int> get quantity =>
      $composableBuilder(column: $table.quantity, builder: (column) => column);

  GeneratedColumn<DateTime> get updatedAt =>
      $composableBuilder(column: $table.updatedAt, builder: (column) => column);

  GeneratedColumn<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => column,
  );
}

class $$StockTableTableManager
    extends
        RootTableManager<
          _$AppDatabase,
          $StockTable,
          StockRow,
          $$StockTableFilterComposer,
          $$StockTableOrderingComposer,
          $$StockTableAnnotationComposer,
          $$StockTableCreateCompanionBuilder,
          $$StockTableUpdateCompanionBuilder,
          (StockRow, BaseReferences<_$AppDatabase, $StockTable, StockRow>),
          StockRow,
          PrefetchHooks Function()
        > {
  $$StockTableTableManager(_$AppDatabase db, $StockTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$StockTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$StockTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$StockTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> id = const Value.absent(),
                Value<String> warehouseId = const Value.absent(),
                Value<String> productId = const Value.absent(),
                Value<int> quantity = const Value.absent(),
                Value<DateTime> updatedAt = const Value.absent(),
                Value<int?> fetchGeneration = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => StockCompanion(
                id: id,
                warehouseId: warehouseId,
                productId: productId,
                quantity: quantity,
                updatedAt: updatedAt,
                fetchGeneration: fetchGeneration,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String id,
                required String warehouseId,
                required String productId,
                required int quantity,
                required DateTime updatedAt,
                Value<int?> fetchGeneration = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => StockCompanion.insert(
                id: id,
                warehouseId: warehouseId,
                productId: productId,
                quantity: quantity,
                updatedAt: updatedAt,
                fetchGeneration: fetchGeneration,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$StockTable, StockRow>(table),
                  BaseReferences<_$AppDatabase, $StockTable, StockRow>(
                    db,
                    table,
                    e,
                  ),
                ),
              )
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$StockTableProcessedTableManager =
    ProcessedTableManager<
      _$AppDatabase,
      $StockTable,
      StockRow,
      $$StockTableFilterComposer,
      $$StockTableOrderingComposer,
      $$StockTableAnnotationComposer,
      $$StockTableCreateCompanionBuilder,
      $$StockTableUpdateCompanionBuilder,
      (StockRow, BaseReferences<_$AppDatabase, $StockTable, StockRow>),
      StockRow,
      PrefetchHooks Function()
    >;
typedef $$OutletOrderDataTableCreateCompanionBuilder =
    OutletOrderDataCompanion Function({
      required String outletId,
      required String contracts,
      required String promos,
      required String closedDays,
      Value<String?> lastContractId,
      Value<String?> lastWarehouseId,
      Value<int?> fetchGeneration,
      Value<int> rowid,
    });
typedef $$OutletOrderDataTableUpdateCompanionBuilder =
    OutletOrderDataCompanion Function({
      Value<String> outletId,
      Value<String> contracts,
      Value<String> promos,
      Value<String> closedDays,
      Value<String?> lastContractId,
      Value<String?> lastWarehouseId,
      Value<int?> fetchGeneration,
      Value<int> rowid,
    });

class $$OutletOrderDataTableFilterComposer
    extends Composer<_$AppDatabase, $OutletOrderDataTable> {
  $$OutletOrderDataTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get outletId => $composableBuilder(
    column: $table.outletId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get contracts => $composableBuilder(
    column: $table.contracts,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get promos => $composableBuilder(
    column: $table.promos,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get closedDays => $composableBuilder(
    column: $table.closedDays,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get lastContractId => $composableBuilder(
    column: $table.lastContractId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get lastWarehouseId => $composableBuilder(
    column: $table.lastWarehouseId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => ColumnFilters(column),
  );
}

class $$OutletOrderDataTableOrderingComposer
    extends Composer<_$AppDatabase, $OutletOrderDataTable> {
  $$OutletOrderDataTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get outletId => $composableBuilder(
    column: $table.outletId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get contracts => $composableBuilder(
    column: $table.contracts,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get promos => $composableBuilder(
    column: $table.promos,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get closedDays => $composableBuilder(
    column: $table.closedDays,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get lastContractId => $composableBuilder(
    column: $table.lastContractId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get lastWarehouseId => $composableBuilder(
    column: $table.lastWarehouseId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$OutletOrderDataTableAnnotationComposer
    extends Composer<_$AppDatabase, $OutletOrderDataTable> {
  $$OutletOrderDataTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get outletId =>
      $composableBuilder(column: $table.outletId, builder: (column) => column);

  GeneratedColumn<String> get contracts =>
      $composableBuilder(column: $table.contracts, builder: (column) => column);

  GeneratedColumn<String> get promos =>
      $composableBuilder(column: $table.promos, builder: (column) => column);

  GeneratedColumn<String> get closedDays => $composableBuilder(
    column: $table.closedDays,
    builder: (column) => column,
  );

  GeneratedColumn<String> get lastContractId => $composableBuilder(
    column: $table.lastContractId,
    builder: (column) => column,
  );

  GeneratedColumn<String> get lastWarehouseId => $composableBuilder(
    column: $table.lastWarehouseId,
    builder: (column) => column,
  );

  GeneratedColumn<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => column,
  );
}

class $$OutletOrderDataTableTableManager
    extends
        RootTableManager<
          _$AppDatabase,
          $OutletOrderDataTable,
          OutletOrderDataRow,
          $$OutletOrderDataTableFilterComposer,
          $$OutletOrderDataTableOrderingComposer,
          $$OutletOrderDataTableAnnotationComposer,
          $$OutletOrderDataTableCreateCompanionBuilder,
          $$OutletOrderDataTableUpdateCompanionBuilder,
          (
            OutletOrderDataRow,
            BaseReferences<
              _$AppDatabase,
              $OutletOrderDataTable,
              OutletOrderDataRow
            >,
          ),
          OutletOrderDataRow,
          PrefetchHooks Function()
        > {
  $$OutletOrderDataTableTableManager(
    _$AppDatabase db,
    $OutletOrderDataTable table,
  ) : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$OutletOrderDataTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$OutletOrderDataTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$OutletOrderDataTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> outletId = const Value.absent(),
                Value<String> contracts = const Value.absent(),
                Value<String> promos = const Value.absent(),
                Value<String> closedDays = const Value.absent(),
                Value<String?> lastContractId = const Value.absent(),
                Value<String?> lastWarehouseId = const Value.absent(),
                Value<int?> fetchGeneration = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => OutletOrderDataCompanion(
                outletId: outletId,
                contracts: contracts,
                promos: promos,
                closedDays: closedDays,
                lastContractId: lastContractId,
                lastWarehouseId: lastWarehouseId,
                fetchGeneration: fetchGeneration,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String outletId,
                required String contracts,
                required String promos,
                required String closedDays,
                Value<String?> lastContractId = const Value.absent(),
                Value<String?> lastWarehouseId = const Value.absent(),
                Value<int?> fetchGeneration = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => OutletOrderDataCompanion.insert(
                outletId: outletId,
                contracts: contracts,
                promos: promos,
                closedDays: closedDays,
                lastContractId: lastContractId,
                lastWarehouseId: lastWarehouseId,
                fetchGeneration: fetchGeneration,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$OutletOrderDataTable, OutletOrderDataRow>(table),
                  BaseReferences<
                    _$AppDatabase,
                    $OutletOrderDataTable,
                    OutletOrderDataRow
                  >(db, table, e),
                ),
              )
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$OutletOrderDataTableProcessedTableManager =
    ProcessedTableManager<
      _$AppDatabase,
      $OutletOrderDataTable,
      OutletOrderDataRow,
      $$OutletOrderDataTableFilterComposer,
      $$OutletOrderDataTableOrderingComposer,
      $$OutletOrderDataTableAnnotationComposer,
      $$OutletOrderDataTableCreateCompanionBuilder,
      $$OutletOrderDataTableUpdateCompanionBuilder,
      (
        OutletOrderDataRow,
        BaseReferences<
          _$AppDatabase,
          $OutletOrderDataTable,
          OutletOrderDataRow
        >,
      ),
      OutletOrderDataRow,
      PrefetchHooks Function()
    >;
typedef $$OrdersTableCreateCompanionBuilder = OrdersCompanion Function({
  required String id,
  required int number,
  required String outletId,
  Value<String?> visitId,
  required DateTime acceptedAt,
  required String record,
  Value<int?> fetchGeneration,
  Value<int> rowid,
});
typedef $$OrdersTableUpdateCompanionBuilder = OrdersCompanion Function({
  Value<String> id,
  Value<int> number,
  Value<String> outletId,
  Value<String?> visitId,
  Value<DateTime> acceptedAt,
  Value<String> record,
  Value<int?> fetchGeneration,
  Value<int> rowid,
});

class $$OrdersTableFilterComposer
    extends Composer<_$AppDatabase, $OrdersTable> {
  $$OrdersTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get number => $composableBuilder(
    column: $table.number,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get outletId => $composableBuilder(
    column: $table.outletId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get visitId => $composableBuilder(
    column: $table.visitId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<DateTime> get acceptedAt => $composableBuilder(
    column: $table.acceptedAt,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get record => $composableBuilder(
    column: $table.record,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => ColumnFilters(column),
  );
}

class $$OrdersTableOrderingComposer
    extends Composer<_$AppDatabase, $OrdersTable> {
  $$OrdersTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get number => $composableBuilder(
    column: $table.number,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get outletId => $composableBuilder(
    column: $table.outletId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get visitId => $composableBuilder(
    column: $table.visitId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<DateTime> get acceptedAt => $composableBuilder(
    column: $table.acceptedAt,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get record => $composableBuilder(
    column: $table.record,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$OrdersTableAnnotationComposer
    extends Composer<_$AppDatabase, $OrdersTable> {
  $$OrdersTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get id =>
      $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<int> get number =>
      $composableBuilder(column: $table.number, builder: (column) => column);

  GeneratedColumn<String> get outletId =>
      $composableBuilder(column: $table.outletId, builder: (column) => column);

  GeneratedColumn<String> get visitId =>
      $composableBuilder(column: $table.visitId, builder: (column) => column);

  GeneratedColumn<DateTime> get acceptedAt => $composableBuilder(
    column: $table.acceptedAt,
    builder: (column) => column,
  );

  GeneratedColumn<String> get record =>
      $composableBuilder(column: $table.record, builder: (column) => column);

  GeneratedColumn<int> get fetchGeneration => $composableBuilder(
    column: $table.fetchGeneration,
    builder: (column) => column,
  );
}

class $$OrdersTableTableManager
    extends
        RootTableManager<
          _$AppDatabase,
          $OrdersTable,
          OrderRow,
          $$OrdersTableFilterComposer,
          $$OrdersTableOrderingComposer,
          $$OrdersTableAnnotationComposer,
          $$OrdersTableCreateCompanionBuilder,
          $$OrdersTableUpdateCompanionBuilder,
          (OrderRow, BaseReferences<_$AppDatabase, $OrdersTable, OrderRow>),
          OrderRow,
          PrefetchHooks Function()
        > {
  $$OrdersTableTableManager(_$AppDatabase db, $OrdersTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$OrdersTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$OrdersTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$OrdersTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> id = const Value.absent(),
                Value<int> number = const Value.absent(),
                Value<String> outletId = const Value.absent(),
                Value<String?> visitId = const Value.absent(),
                Value<DateTime> acceptedAt = const Value.absent(),
                Value<String> record = const Value.absent(),
                Value<int?> fetchGeneration = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => OrdersCompanion(
                id: id,
                number: number,
                outletId: outletId,
                visitId: visitId,
                acceptedAt: acceptedAt,
                record: record,
                fetchGeneration: fetchGeneration,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String id,
                required int number,
                required String outletId,
                Value<String?> visitId = const Value.absent(),
                required DateTime acceptedAt,
                required String record,
                Value<int?> fetchGeneration = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => OrdersCompanion.insert(
                id: id,
                number: number,
                outletId: outletId,
                visitId: visitId,
                acceptedAt: acceptedAt,
                record: record,
                fetchGeneration: fetchGeneration,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$OrdersTable, OrderRow>(table),
                  BaseReferences<_$AppDatabase, $OrdersTable, OrderRow>(
                    db,
                    table,
                    e,
                  ),
                ),
              )
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$OrdersTableProcessedTableManager =
    ProcessedTableManager<
      _$AppDatabase,
      $OrdersTable,
      OrderRow,
      $$OrdersTableFilterComposer,
      $$OrdersTableOrderingComposer,
      $$OrdersTableAnnotationComposer,
      $$OrdersTableCreateCompanionBuilder,
      $$OrdersTableUpdateCompanionBuilder,
      (OrderRow, BaseReferences<_$AppDatabase, $OrdersTable, OrderRow>),
      OrderRow,
      PrefetchHooks Function()
    >;
typedef $$OrderDraftsTableCreateCompanionBuilder =
    OrderDraftsCompanion Function({
      required String userId,
      required String outletId,
      required String id,
      required String projectId,
      Value<String?> visitId,
      Value<String?> contractId,
      Value<String?> warehouseId,
      Value<String?> priceListId,
      Value<String?> deliveryDate,
      Value<String?> deliveryMethod,
      Value<String?> discount,
      Value<String?> promoId,
      Value<bool> promoParticipation,
      Value<String?> comment,
      Value<OrderDraftStatus> status,
      Value<String?> rejection,
      Value<String?> body,
      Value<bool> sendAttempted,
      Value<String?> pricesSeen,
      required DateTime createdAt,
      required DateTime updatedAt,
      Value<int> rowid,
    });
typedef $$OrderDraftsTableUpdateCompanionBuilder =
    OrderDraftsCompanion Function({
      Value<String> userId,
      Value<String> outletId,
      Value<String> id,
      Value<String> projectId,
      Value<String?> visitId,
      Value<String?> contractId,
      Value<String?> warehouseId,
      Value<String?> priceListId,
      Value<String?> deliveryDate,
      Value<String?> deliveryMethod,
      Value<String?> discount,
      Value<String?> promoId,
      Value<bool> promoParticipation,
      Value<String?> comment,
      Value<OrderDraftStatus> status,
      Value<String?> rejection,
      Value<String?> body,
      Value<bool> sendAttempted,
      Value<String?> pricesSeen,
      Value<DateTime> createdAt,
      Value<DateTime> updatedAt,
      Value<int> rowid,
    });

class $$OrderDraftsTableFilterComposer
    extends Composer<_$AppDatabase, $OrderDraftsTable> {
  $$OrderDraftsTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get userId => $composableBuilder(
    column: $table.userId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get outletId => $composableBuilder(
    column: $table.outletId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get projectId => $composableBuilder(
    column: $table.projectId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get visitId => $composableBuilder(
    column: $table.visitId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get contractId => $composableBuilder(
    column: $table.contractId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get warehouseId => $composableBuilder(
    column: $table.warehouseId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get priceListId => $composableBuilder(
    column: $table.priceListId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get deliveryDate => $composableBuilder(
    column: $table.deliveryDate,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get deliveryMethod => $composableBuilder(
    column: $table.deliveryMethod,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get discount => $composableBuilder(
    column: $table.discount,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get promoId => $composableBuilder(
    column: $table.promoId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<bool> get promoParticipation => $composableBuilder(
    column: $table.promoParticipation,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get comment => $composableBuilder(
    column: $table.comment,
    builder: (column) => ColumnFilters(column),
  );

  ColumnWithTypeConverterFilters<OrderDraftStatus, OrderDraftStatus, String>
  get status => $composableBuilder(
    column: $table.status,
    builder: (column) => ColumnWithTypeConverterFilters(column),
  );

  ColumnFilters<String> get rejection => $composableBuilder(
    column: $table.rejection,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get body => $composableBuilder(
    column: $table.body,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<bool> get sendAttempted => $composableBuilder(
    column: $table.sendAttempted,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get pricesSeen => $composableBuilder(
    column: $table.pricesSeen,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<DateTime> get createdAt => $composableBuilder(
    column: $table.createdAt,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<DateTime> get updatedAt => $composableBuilder(
    column: $table.updatedAt,
    builder: (column) => ColumnFilters(column),
  );
}

class $$OrderDraftsTableOrderingComposer
    extends Composer<_$AppDatabase, $OrderDraftsTable> {
  $$OrderDraftsTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get userId => $composableBuilder(
    column: $table.userId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get outletId => $composableBuilder(
    column: $table.outletId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get projectId => $composableBuilder(
    column: $table.projectId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get visitId => $composableBuilder(
    column: $table.visitId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get contractId => $composableBuilder(
    column: $table.contractId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get warehouseId => $composableBuilder(
    column: $table.warehouseId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get priceListId => $composableBuilder(
    column: $table.priceListId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get deliveryDate => $composableBuilder(
    column: $table.deliveryDate,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get deliveryMethod => $composableBuilder(
    column: $table.deliveryMethod,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get discount => $composableBuilder(
    column: $table.discount,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get promoId => $composableBuilder(
    column: $table.promoId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<bool> get promoParticipation => $composableBuilder(
    column: $table.promoParticipation,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get comment => $composableBuilder(
    column: $table.comment,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get status => $composableBuilder(
    column: $table.status,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get rejection => $composableBuilder(
    column: $table.rejection,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get body => $composableBuilder(
    column: $table.body,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<bool> get sendAttempted => $composableBuilder(
    column: $table.sendAttempted,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get pricesSeen => $composableBuilder(
    column: $table.pricesSeen,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<DateTime> get createdAt => $composableBuilder(
    column: $table.createdAt,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<DateTime> get updatedAt => $composableBuilder(
    column: $table.updatedAt,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$OrderDraftsTableAnnotationComposer
    extends Composer<_$AppDatabase, $OrderDraftsTable> {
  $$OrderDraftsTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get userId =>
      $composableBuilder(column: $table.userId, builder: (column) => column);

  GeneratedColumn<String> get outletId =>
      $composableBuilder(column: $table.outletId, builder: (column) => column);

  GeneratedColumn<String> get id =>
      $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get projectId =>
      $composableBuilder(column: $table.projectId, builder: (column) => column);

  GeneratedColumn<String> get visitId =>
      $composableBuilder(column: $table.visitId, builder: (column) => column);

  GeneratedColumn<String> get contractId => $composableBuilder(
    column: $table.contractId,
    builder: (column) => column,
  );

  GeneratedColumn<String> get warehouseId => $composableBuilder(
    column: $table.warehouseId,
    builder: (column) => column,
  );

  GeneratedColumn<String> get priceListId => $composableBuilder(
    column: $table.priceListId,
    builder: (column) => column,
  );

  GeneratedColumn<String> get deliveryDate => $composableBuilder(
    column: $table.deliveryDate,
    builder: (column) => column,
  );

  GeneratedColumn<String> get deliveryMethod => $composableBuilder(
    column: $table.deliveryMethod,
    builder: (column) => column,
  );

  GeneratedColumn<String> get discount =>
      $composableBuilder(column: $table.discount, builder: (column) => column);

  GeneratedColumn<String> get promoId =>
      $composableBuilder(column: $table.promoId, builder: (column) => column);

  GeneratedColumn<bool> get promoParticipation => $composableBuilder(
    column: $table.promoParticipation,
    builder: (column) => column,
  );

  GeneratedColumn<String> get comment =>
      $composableBuilder(column: $table.comment, builder: (column) => column);

  GeneratedColumnWithTypeConverter<OrderDraftStatus, String> get status =>
      $composableBuilder(column: $table.status, builder: (column) => column);

  GeneratedColumn<String> get rejection =>
      $composableBuilder(column: $table.rejection, builder: (column) => column);

  GeneratedColumn<String> get body =>
      $composableBuilder(column: $table.body, builder: (column) => column);

  GeneratedColumn<bool> get sendAttempted => $composableBuilder(
    column: $table.sendAttempted,
    builder: (column) => column,
  );

  GeneratedColumn<String> get pricesSeen => $composableBuilder(
    column: $table.pricesSeen,
    builder: (column) => column,
  );

  GeneratedColumn<DateTime> get createdAt =>
      $composableBuilder(column: $table.createdAt, builder: (column) => column);

  GeneratedColumn<DateTime> get updatedAt =>
      $composableBuilder(column: $table.updatedAt, builder: (column) => column);
}

class $$OrderDraftsTableTableManager
    extends
        RootTableManager<
          _$AppDatabase,
          $OrderDraftsTable,
          OrderDraftRow,
          $$OrderDraftsTableFilterComposer,
          $$OrderDraftsTableOrderingComposer,
          $$OrderDraftsTableAnnotationComposer,
          $$OrderDraftsTableCreateCompanionBuilder,
          $$OrderDraftsTableUpdateCompanionBuilder,
          (
            OrderDraftRow,
            BaseReferences<_$AppDatabase, $OrderDraftsTable, OrderDraftRow>,
          ),
          OrderDraftRow,
          PrefetchHooks Function()
        > {
  $$OrderDraftsTableTableManager(_$AppDatabase db, $OrderDraftsTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$OrderDraftsTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$OrderDraftsTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$OrderDraftsTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> userId = const Value.absent(),
                Value<String> outletId = const Value.absent(),
                Value<String> id = const Value.absent(),
                Value<String> projectId = const Value.absent(),
                Value<String?> visitId = const Value.absent(),
                Value<String?> contractId = const Value.absent(),
                Value<String?> warehouseId = const Value.absent(),
                Value<String?> priceListId = const Value.absent(),
                Value<String?> deliveryDate = const Value.absent(),
                Value<String?> deliveryMethod = const Value.absent(),
                Value<String?> discount = const Value.absent(),
                Value<String?> promoId = const Value.absent(),
                Value<bool> promoParticipation = const Value.absent(),
                Value<String?> comment = const Value.absent(),
                Value<OrderDraftStatus> status = const Value.absent(),
                Value<String?> rejection = const Value.absent(),
                Value<String?> body = const Value.absent(),
                Value<bool> sendAttempted = const Value.absent(),
                Value<String?> pricesSeen = const Value.absent(),
                Value<DateTime> createdAt = const Value.absent(),
                Value<DateTime> updatedAt = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => OrderDraftsCompanion(
                userId: userId,
                outletId: outletId,
                id: id,
                projectId: projectId,
                visitId: visitId,
                contractId: contractId,
                warehouseId: warehouseId,
                priceListId: priceListId,
                deliveryDate: deliveryDate,
                deliveryMethod: deliveryMethod,
                discount: discount,
                promoId: promoId,
                promoParticipation: promoParticipation,
                comment: comment,
                status: status,
                rejection: rejection,
                body: body,
                sendAttempted: sendAttempted,
                pricesSeen: pricesSeen,
                createdAt: createdAt,
                updatedAt: updatedAt,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String userId,
                required String outletId,
                required String id,
                required String projectId,
                Value<String?> visitId = const Value.absent(),
                Value<String?> contractId = const Value.absent(),
                Value<String?> warehouseId = const Value.absent(),
                Value<String?> priceListId = const Value.absent(),
                Value<String?> deliveryDate = const Value.absent(),
                Value<String?> deliveryMethod = const Value.absent(),
                Value<String?> discount = const Value.absent(),
                Value<String?> promoId = const Value.absent(),
                Value<bool> promoParticipation = const Value.absent(),
                Value<String?> comment = const Value.absent(),
                Value<OrderDraftStatus> status = const Value.absent(),
                Value<String?> rejection = const Value.absent(),
                Value<String?> body = const Value.absent(),
                Value<bool> sendAttempted = const Value.absent(),
                Value<String?> pricesSeen = const Value.absent(),
                required DateTime createdAt,
                required DateTime updatedAt,
                Value<int> rowid = const Value.absent(),
              }) => OrderDraftsCompanion.insert(
                userId: userId,
                outletId: outletId,
                id: id,
                projectId: projectId,
                visitId: visitId,
                contractId: contractId,
                warehouseId: warehouseId,
                priceListId: priceListId,
                deliveryDate: deliveryDate,
                deliveryMethod: deliveryMethod,
                discount: discount,
                promoId: promoId,
                promoParticipation: promoParticipation,
                comment: comment,
                status: status,
                rejection: rejection,
                body: body,
                sendAttempted: sendAttempted,
                pricesSeen: pricesSeen,
                createdAt: createdAt,
                updatedAt: updatedAt,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$OrderDraftsTable, OrderDraftRow>(table),
                  BaseReferences<
                    _$AppDatabase,
                    $OrderDraftsTable,
                    OrderDraftRow
                  >(db, table, e),
                ),
              )
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$OrderDraftsTableProcessedTableManager =
    ProcessedTableManager<
      _$AppDatabase,
      $OrderDraftsTable,
      OrderDraftRow,
      $$OrderDraftsTableFilterComposer,
      $$OrderDraftsTableOrderingComposer,
      $$OrderDraftsTableAnnotationComposer,
      $$OrderDraftsTableCreateCompanionBuilder,
      $$OrderDraftsTableUpdateCompanionBuilder,
      (
        OrderDraftRow,
        BaseReferences<_$AppDatabase, $OrderDraftsTable, OrderDraftRow>,
      ),
      OrderDraftRow,
      PrefetchHooks Function()
    >;
typedef $$OrderDraftLinesTableCreateCompanionBuilder =
    OrderDraftLinesCompanion Function({
      required String userId,
      required String outletId,
      required String productId,
      required int quantity,
      required String priceListId,
      Value<String?> discount,
      required int position,
      Value<int> rowid,
    });
typedef $$OrderDraftLinesTableUpdateCompanionBuilder =
    OrderDraftLinesCompanion Function({
      Value<String> userId,
      Value<String> outletId,
      Value<String> productId,
      Value<int> quantity,
      Value<String> priceListId,
      Value<String?> discount,
      Value<int> position,
      Value<int> rowid,
    });

class $$OrderDraftLinesTableFilterComposer
    extends Composer<_$AppDatabase, $OrderDraftLinesTable> {
  $$OrderDraftLinesTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get userId => $composableBuilder(
    column: $table.userId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get outletId => $composableBuilder(
    column: $table.outletId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get productId => $composableBuilder(
    column: $table.productId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get quantity => $composableBuilder(
    column: $table.quantity,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get priceListId => $composableBuilder(
    column: $table.priceListId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get discount => $composableBuilder(
    column: $table.discount,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get position => $composableBuilder(
    column: $table.position,
    builder: (column) => ColumnFilters(column),
  );
}

class $$OrderDraftLinesTableOrderingComposer
    extends Composer<_$AppDatabase, $OrderDraftLinesTable> {
  $$OrderDraftLinesTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get userId => $composableBuilder(
    column: $table.userId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get outletId => $composableBuilder(
    column: $table.outletId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get productId => $composableBuilder(
    column: $table.productId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get quantity => $composableBuilder(
    column: $table.quantity,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get priceListId => $composableBuilder(
    column: $table.priceListId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get discount => $composableBuilder(
    column: $table.discount,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get position => $composableBuilder(
    column: $table.position,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$OrderDraftLinesTableAnnotationComposer
    extends Composer<_$AppDatabase, $OrderDraftLinesTable> {
  $$OrderDraftLinesTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get userId =>
      $composableBuilder(column: $table.userId, builder: (column) => column);

  GeneratedColumn<String> get outletId =>
      $composableBuilder(column: $table.outletId, builder: (column) => column);

  GeneratedColumn<String> get productId =>
      $composableBuilder(column: $table.productId, builder: (column) => column);

  GeneratedColumn<int> get quantity =>
      $composableBuilder(column: $table.quantity, builder: (column) => column);

  GeneratedColumn<String> get priceListId => $composableBuilder(
    column: $table.priceListId,
    builder: (column) => column,
  );

  GeneratedColumn<String> get discount =>
      $composableBuilder(column: $table.discount, builder: (column) => column);

  GeneratedColumn<int> get position =>
      $composableBuilder(column: $table.position, builder: (column) => column);
}

class $$OrderDraftLinesTableTableManager
    extends
        RootTableManager<
          _$AppDatabase,
          $OrderDraftLinesTable,
          OrderDraftLineRow,
          $$OrderDraftLinesTableFilterComposer,
          $$OrderDraftLinesTableOrderingComposer,
          $$OrderDraftLinesTableAnnotationComposer,
          $$OrderDraftLinesTableCreateCompanionBuilder,
          $$OrderDraftLinesTableUpdateCompanionBuilder,
          (
            OrderDraftLineRow,
            BaseReferences<
              _$AppDatabase,
              $OrderDraftLinesTable,
              OrderDraftLineRow
            >,
          ),
          OrderDraftLineRow,
          PrefetchHooks Function()
        > {
  $$OrderDraftLinesTableTableManager(
    _$AppDatabase db,
    $OrderDraftLinesTable table,
  ) : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$OrderDraftLinesTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$OrderDraftLinesTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$OrderDraftLinesTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> userId = const Value.absent(),
                Value<String> outletId = const Value.absent(),
                Value<String> productId = const Value.absent(),
                Value<int> quantity = const Value.absent(),
                Value<String> priceListId = const Value.absent(),
                Value<String?> discount = const Value.absent(),
                Value<int> position = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => OrderDraftLinesCompanion(
                userId: userId,
                outletId: outletId,
                productId: productId,
                quantity: quantity,
                priceListId: priceListId,
                discount: discount,
                position: position,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String userId,
                required String outletId,
                required String productId,
                required int quantity,
                required String priceListId,
                Value<String?> discount = const Value.absent(),
                required int position,
                Value<int> rowid = const Value.absent(),
              }) => OrderDraftLinesCompanion.insert(
                userId: userId,
                outletId: outletId,
                productId: productId,
                quantity: quantity,
                priceListId: priceListId,
                discount: discount,
                position: position,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$OrderDraftLinesTable, OrderDraftLineRow>(table),
                  BaseReferences<
                    _$AppDatabase,
                    $OrderDraftLinesTable,
                    OrderDraftLineRow
                  >(db, table, e),
                ),
              )
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$OrderDraftLinesTableProcessedTableManager =
    ProcessedTableManager<
      _$AppDatabase,
      $OrderDraftLinesTable,
      OrderDraftLineRow,
      $$OrderDraftLinesTableFilterComposer,
      $$OrderDraftLinesTableOrderingComposer,
      $$OrderDraftLinesTableAnnotationComposer,
      $$OrderDraftLinesTableCreateCompanionBuilder,
      $$OrderDraftLinesTableUpdateCompanionBuilder,
      (
        OrderDraftLineRow,
        BaseReferences<_$AppDatabase, $OrderDraftLinesTable, OrderDraftLineRow>,
      ),
      OrderDraftLineRow,
      PrefetchHooks Function()
    >;

class $AppDatabaseManager {
  final _$AppDatabase _db;
  $AppDatabaseManager(this._db);
  $$UsersTableTableManager get users =>
      $$UsersTableTableManager(_db, _db.users);
  $$ProjectsTableTableManager get projects =>
      $$ProjectsTableTableManager(_db, _db.projects);
  $$ConfigVersionsTableTableManager get configVersions =>
      $$ConfigVersionsTableTableManager(_db, _db.configVersions);
  $$OutletsTableTableManager get outlets =>
      $$OutletsTableTableManager(_db, _db.outlets);
  $$ProductsTableTableManager get products =>
      $$ProductsTableTableManager(_db, _db.products);
  $$ProductListsTableTableManager get productLists =>
      $$ProductListsTableTableManager(_db, _db.productLists);
  $$OutletAssortmentTableTableManager get outletAssortment =>
      $$OutletAssortmentTableTableManager(_db, _db.outletAssortment);
  $$VisitPlansTableTableManager get visitPlans =>
      $$VisitPlansTableTableManager(_db, _db.visitPlans);
  $$LastPricesTableTableManager get lastPrices =>
      $$LastPricesTableTableManager(_db, _db.lastPrices);
  $$VisitTasksTableTableManager get visitTasks =>
      $$VisitTasksTableTableManager(_db, _db.visitTasks);
  $$TeamMembersTableTableManager get teamMembers =>
      $$TeamMembersTableTableManager(_db, _db.teamMembers);
  $$TaskUploadsTableTableManager get taskUploads =>
      $$TaskUploadsTableTableManager(_db, _db.taskUploads);
  $$TaskChangesTableTableManager get taskChanges =>
      $$TaskChangesTableTableManager(_db, _db.taskChanges);
  $$VisitsTableTableManager get visits =>
      $$VisitsTableTableManager(_db, _db.visits);
  $$VisitProductsTableTableManager get visitProducts =>
      $$VisitProductsTableTableManager(_db, _db.visitProducts);
  $$AnswersTableTableManager get answers =>
      $$AnswersTableTableManager(_db, _db.answers);
  $$TaskResultsTableTableManager get taskResults =>
      $$TaskResultsTableTableManager(_db, _db.taskResults);
  $$PhotosTableTableManager get photos =>
      $$PhotosTableTableManager(_db, _db.photos);
  $$OutboxTableTableManager get outbox =>
      $$OutboxTableTableManager(_db, _db.outbox);
  $$SyncStateTableTableManager get syncState =>
      $$SyncStateTableTableManager(_db, _db.syncState);
  $$LocationPointsTableTableManager get locationPoints =>
      $$LocationPointsTableTableManager(_db, _db.locationPoints);
  $$ProductGroupsTableTableManager get productGroups =>
      $$ProductGroupsTableTableManager(_db, _db.productGroups);
  $$PriceListsTableTableManager get priceLists =>
      $$PriceListsTableTableManager(_db, _db.priceLists);
  $$PricesTableTableManager get prices =>
      $$PricesTableTableManager(_db, _db.prices);
  $$WarehousesTableTableManager get warehouses =>
      $$WarehousesTableTableManager(_db, _db.warehouses);
  $$StockTableTableManager get stock =>
      $$StockTableTableManager(_db, _db.stock);
  $$OutletOrderDataTableTableManager get outletOrderData =>
      $$OutletOrderDataTableTableManager(_db, _db.outletOrderData);
  $$OrdersTableTableManager get orders =>
      $$OrdersTableTableManager(_db, _db.orders);
  $$OrderDraftsTableTableManager get orderDrafts =>
      $$OrderDraftsTableTableManager(_db, _db.orderDrafts);
  $$OrderDraftLinesTableTableManager get orderDraftLines =>
      $$OrderDraftLinesTableTableManager(_db, _db.orderDraftLines);
}
