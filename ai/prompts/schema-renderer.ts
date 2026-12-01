import { createHash } from "node:crypto";

import { buildCoreJsonSchemas, type CoreDomainSchemaName } from "../schemas";

export type RenderedPromptSchema = {
  schemaName: CoreDomainSchemaName;
  schemaHash: string;
  renderedJsonSchema: string;
};

let cachedSchemas: Record<CoreDomainSchemaName, unknown> | null = null;

function getCoreSchemas(): Record<CoreDomainSchemaName, unknown> {
  if (!cachedSchemas) {
    cachedSchemas = buildCoreJsonSchemas();
  }
  return cachedSchemas;
}

/**
 * Renders the canonical JSON Schema for a Role A domain entity into prompt text
 * and binds a deterministic short SHA-256 hash so prompt + schema drift is auditable.
 */
export function renderSchemaForPrompt(
  schemaName: CoreDomainSchemaName,
): RenderedPromptSchema {
  const schemas = getCoreSchemas();
  const schemaObj = schemas[schemaName];
  const canonicalJson = JSON.stringify(schemaObj, null, 2);
  const schemaHash = createHash("sha256")
    .update(canonicalJson)
    .digest("hex")
    .slice(0, 12);

  return {
    schemaName,
    schemaHash,
    renderedJsonSchema: canonicalJson,
  };
}

export function bindPromptVersionToSchema(
  basePromptVersion: string,
  schemaName: CoreDomainSchemaName,
): {
  boundVersion: string;
  schemaHash: string;
  renderedJsonSchema: string;
} {
  const rendered = renderSchemaForPrompt(schemaName);
  return {
    boundVersion: `${basePromptVersion}+${rendered.schemaHash}`,
    schemaHash: rendered.schemaHash,
    renderedJsonSchema: rendered.renderedJsonSchema,
  };
}
