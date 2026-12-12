// World Maps 1.8.1 handles both Zod shapes. Pass the original Engine schema
// through so a package incompatibility fails the source check.
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const engineRoot = process.env.MARINARA_ENGINE_ROOT;
if (!engineRoot) throw new Error("Set MARINARA_ENGINE_ROOT to the Engine checkout.");

// Always load the checkout's source. A built dist/ can be stale relative to the
// pinned commit and would be a second schema instance from the one the contract
// test compares against.
const shared = await loadSourceContracts(engineRoot);

export const spatialContextDefinitionSchema = shared.spatialContextDefinitionSchema;
export const spatialLocationSchema = shared.spatialLocationSchema;
export const updateSpatialContextRequestSchema = shared.updateSpatialContextRequestSchema;
export const validateSpatialContextDefinition = shared.validateSpatialContextDefinition;
export const SPATIAL_CONTEXT_LIMITS = shared.SPATIAL_CONTEXT_LIMITS;
export const buildSpatialLocationIndex = shared.buildSpatialLocationIndex;
export const resolveSpatialBreadcrumb = shared.resolveSpatialBreadcrumb;
export const resolveSpatialDestinations = shared.resolveSpatialDestinations;
export const resolveSpatialRoute = shared.resolveSpatialRoute;

async function loadSourceContracts(root) {
  const schemas = await import(
    pathToFileURL(resolve(root, "packages/shared/src/schemas/spatial-context.schema.ts")).href
  );
  const spatial = await import(
    pathToFileURL(resolve(root, "packages/shared/src/utils/spatial-context.ts")).href
  );
  return {
    spatialContextDefinitionSchema: schemas.spatialContextDefinitionSchema,
    spatialLocationSchema: schemas.spatialLocationSchema,
    updateSpatialContextRequestSchema: schemas.updateSpatialContextRequestSchema,
    validateSpatialContextDefinition: spatial.validateSpatialContextDefinition,
    SPATIAL_CONTEXT_LIMITS: spatial.SPATIAL_CONTEXT_LIMITS,
    buildSpatialLocationIndex: spatial.buildSpatialLocationIndex,
    resolveSpatialBreadcrumb: spatial.resolveSpatialBreadcrumb,
    resolveSpatialDestinations: spatial.resolveSpatialDestinations,
    resolveSpatialRoute: spatial.resolveSpatialRoute,
  };
}
