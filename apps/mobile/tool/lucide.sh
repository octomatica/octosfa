#!/usr/bin/env bash
# Brings the Lucide icons of the admin into the app (ADR-0143): the icon font of `lucide-static`
# at the version of `lucide-react` in apps/admin/package.json, and the Dart constants of its
# glyphs (lib/ui/icons/lucide.g.dart). Run after the admin moves to another Lucide version and
# commit the result; test/ui/icons_test.dart fails while the versions or the font differ.
# Needs node and npm (the TypeScript side of the monorepo); DART selects the SDK as in
# tool/generate.sh.
set -euo pipefail
cd "$(dirname "$0")/.."
read -r -a dart <<<"${DART:-fvm dart}"

version="$(node -p "require('../admin/package.json').dependencies['lucide-react']")"
# An exact version only: a range would download another Lucide than the admin's.
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || {
  echo "lucide-react in apps/admin/package.json is not an exact version: $version" >&2
  exit 1
}
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
(cd "$work" && npm pack --silent "lucide-static@$version" >/dev/null && tar xzf ./*.tgz)

cp "$work/package/font/lucide.ttf" assets/fonts/Lucide.ttf
cp "$work/package/LICENSE" assets/fonts/Lucide-LICENSE.txt
mkdir -p lib/ui/icons
node - "$work/package/font/codepoints.json" "$version" assets/fonts/Lucide.ttf \
  >"$work/lucide.g.dart" <<'JS'
const fs = require('node:fs');
const crypto = require('node:crypto');
const [codepointsPath, version, fontPath] = process.argv.slice(2);
const codepoints = JSON.parse(fs.readFileSync(codepointsPath, 'utf8'));
const sha = crypto.createHash('sha256').update(fs.readFileSync(fontPath)).digest('hex');
// Dart reserved words and identifiers that cannot start with a digit get a trailing `Icon`.
const reserved = new Set(('abstract as assert async await base break case catch class const ' +
  'continue covariant default deferred do dynamic else enum export extends extension external ' +
  'factory false final finally for Function get hide if implements import in interface is late ' +
  'library mixin new null of on operator part required rethrow return sealed set show static ' +
  'super switch sync this throw true try type typedef var void when while with yield').split(' '));
const camel = (name) => {
  // `arrow-down-0-1` and its alias `arrow-down-01` differ: a dash between digits is `_`.
  const id = name.replace(/(?<=[0-9])-(?=[0-9])/g, '_').replace(/-([a-z0-9])/g, (_, ch) => ch.toUpperCase());
  return /^[0-9]/.test(id) || reserved.has(id) ? `${id}Icon` : id;
};
const lines = Object.keys(codepoints)
  .sort()
  .map((name) => {
    const hex = codepoints[name].toString(16);
    return `  static const IconData ${camel(name)} = IconData(0x${hex}, fontFamily: _f, fontPackage: _p);`;
  });
process.stdout.write(`// GENERATED CODE - DO NOT MODIFY BY HAND
// tool/lucide.sh from lucide-static@${version} (ISC, assets/fonts/Lucide-LICENSE.txt).
// Screens take icons from SfaIcons (sfa_icons.dart), not from here (ADR-0143).
// ignore_for_file: constant_identifier_names

import 'package:flutter/widgets.dart';

import '../../app/package_resources.dart';

/// The Lucide version of the font; the admin's \`lucide-react\` has the same one.
const lucideVersion = '${version}';

/// SHA-256 of assets/fonts/Lucide.ttf, so that the font and these constants change together.
const lucideFontSha256 = '${sha}';

/// Every glyph of the Lucide font, named after the icon on lucide.dev in camelCase (\`circle-check\`
/// is \`circleCheck\`); a name that is a Dart keyword or starts with a digit ends in \`Icon\`.
abstract final class Lucide {
  static const _f = 'Lucide';

  /// \`sfa\` when OctoSFA is built into a host app, so the family is \`packages/sfa/Lucide\`
  /// (ADR-0145 p. 7).
  static const _p = sfaPackage;

${lines.join('\n')}
}
`);
JS
mv "$work/lucide.g.dart" lib/ui/icons/lucide.g.dart
"${dart[@]}" format lib/ui/icons/lucide.g.dart >/dev/null
echo "Lucide $version: $(node -p "Object.keys(require('$work/package/font/codepoints.json')).length") icons"
