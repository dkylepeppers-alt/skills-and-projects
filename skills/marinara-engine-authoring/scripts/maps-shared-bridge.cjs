// The maps model's `@marinara-engine/shared` import resolves here. Use the release's
// built shared entrypoint when present; otherwise load only the real Engine contracts
// the maps model needs from source (the full shared/src/index.ts also imports generated
// feature registries). Run under tsx. No replacement schema is fabricated.
const { existsSync } = require("node:fs");
const { resolve } = require("node:path");
const engineRoot = process.env.MARINARA_ENGINE_ROOT;
if (!engineRoot) throw new Error("Set MARINARA_ENGINE_ROOT to the Engine checkout.");
const built = resolve(engineRoot, "packages/shared/dist/index.js");
let shared;
if (existsSync(built)) {
  shared = require(built);
} else {
  const schemas = require(resolve(engineRoot, "packages/shared/src/schemas/spatial-context.schema.ts"));
  const spatial = require(resolve(engineRoot, "packages/shared/src/utils/spatial-context.ts"));
  shared = {
    spatialContextDefinitionSchema: schemas.spatialContextDefinitionSchema,
    spatialLocationSchema: schemas.spatialLocationSchema,
    updateSpatialContextRequestSchema: schemas.updateSpatialContextRequestSchema,
    validateSpatialContextDefinition: spatial.validateSpatialContextDefinition,
  };
}

exports.spatialContextDefinitionSchema = shared.spatialContextDefinitionSchema;
exports.spatialLocationSchema = shared.spatialLocationSchema;
exports.updateSpatialContextRequestSchema = shared.updateSpatialContextRequestSchema;
exports.validateSpatialContextDefinition = shared.validateSpatialContextDefinition;
