import { readFileSync } from "node:fs";
import { parse as parseYaml } from "yaml";
import {
  RegistrySchema,
  type Registry,
  type RegistryEntity,
  type RegistryZone,
} from "./schema.js";

/**
 * Parses and validates a YAML registry string against `RegistrySchema`,
 * rejecting duplicate entity or zone identifiers.
 */
export function parseRegistryYaml(yamlText: string): Registry {
  const raw: unknown = parseYaml(yamlText);
  const registry = RegistrySchema.parse(raw);

  const entityIds = new Set<string>();
  for (const entity of registry.entities) {
    if (entityIds.has(entity.id)) {
      throw new Error(`Duplicate entity ID in registry: "${entity.id}"`);
    }
    entityIds.add(entity.id);
  }

  const zoneIds = new Set<string>();
  for (const zone of registry.zones) {
    if (zoneIds.has(zone.id)) {
      throw new Error(`Duplicate zone ID in registry: "${zone.id}"`);
    }
    zoneIds.add(zone.id);
  }

  return registry;
}

/**
 * Loads and validates a canonical YAML registry from disk.
 */
export function loadRegistry(filePath: string): Registry {
  const content = readFileSync(filePath, "utf8");
  return parseRegistryYaml(content);
}

/**
 * Returns true if `id` is present in the closed entity registry.
 */
export function isKnownEntity(registry: Registry, id: string): boolean {
  return registry.entities.some((e) => e.id === id);
}

/**
 * Returns the `RegistryEntity` for `id`, or throws if unknown.
 */
export function assertKnownEntity(registry: Registry, id: string): RegistryEntity {
  const found = registry.entities.find((e) => e.id === id);
  if (!found) {
    throw new Error(`Unknown entity ID "${id}" not in registry (${registry.domain})`);
  }
  return found;
}

/**
 * Returns the `RegistryZone` for `id`, or throws if unknown.
 */
export function assertKnownZone(registry: Registry, id: string): RegistryZone {
  const found = registry.zones.find((z) => z.id === id);
  if (!found) {
    throw new Error(`Unknown zone ID "${id}" not in registry (${registry.domain})`);
  }
  return found;
}
