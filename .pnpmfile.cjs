// openapi-typescript (generator of @sfa/api-client) drives the TypeScript compiler API, which the
// native TypeScript 7 of the workspace does not ship. Its TypeScript peer becomes a private
// dependency pinned to TypeScript 5, so packages keep type-checking with the workspace TypeScript.
module.exports = {
  hooks: {
    readPackage(pkg) {
      if (pkg.name === "openapi-typescript") {
        delete pkg.peerDependencies?.typescript;
        pkg.dependencies = { ...pkg.dependencies, typescript: "5.9.3" };
      }
      return pkg;
    },
  },
};
