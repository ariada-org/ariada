// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2

// Minimal JSON Schema reader for the catalogue tests: enough of the draft
// the shipped schemas use ($ref, allOf/anyOf/not, const/enum, type,
// string/number/array/object constraints, propertyNames) to validate a
// payload against them and name the first mismatches. Ported from the
// original JavaScript test helper, unchanged in behaviour.

type Schema = Record<string, unknown>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function typeMatches(value: unknown, type: string): boolean {
  if (type === 'null') return value === null;
  if (type === 'array') return Array.isArray(value);
  if (type === 'object') return isRecord(value);
  if (type === 'integer') return Number.isInteger(value);
  if (type === 'number') return typeof value === 'number' && Number.isFinite(value);
  return typeof value === type;
}

function resolvePointer(root: unknown, reference: string): unknown {
  if (!reference.startsWith('#/')) {
    throw new Error(`Unsupported schema reference: ${reference}`);
  }
  return reference
    .slice(2)
    .split('/')
    .map((part) => part.replaceAll('~1', '/').replaceAll('~0', '~'))
    .reduce<unknown>((value, part) => {
      if (!isRecord(value) && !Array.isArray(value)) return undefined;
      return (value as Record<string, unknown>)[part];
    }, root);
}

function validateAllOfBranches(
  branches: unknown[],
  value: unknown,
  root: unknown,
  path: string,
  errors: string[],
): void {
  for (const branch of branches) validate(value, branch, root, path, errors);
}

function matchesAnyBranch(branches: unknown[], value: unknown, root: unknown, path: string): boolean {
  return branches.some((branch) => {
    const branchErrors: string[] = [];
    validate(value, branch, root, path, branchErrors);
    return branchErrors.length === 0;
  });
}

function checkNotSchema(schema: Schema, value: unknown, root: unknown, path: string, errors: string[]): void {
  if (schema.not === undefined) return;
  const branchErrors: string[] = [];
  validate(value, schema.not, root, path, branchErrors);
  if (branchErrors.length === 0) errors.push(`${path} matches a forbidden schema`);
}

function checkConstAndEnum(schema: Schema, value: unknown, path: string, errors: string[]): void {
  if (Object.hasOwn(schema, 'const') && JSON.stringify(value) !== JSON.stringify(schema.const)) {
    errors.push(`${path} does not match const`);
  }
  if (Array.isArray(schema.enum) && !schema.enum.some((item) => JSON.stringify(item) === JSON.stringify(value))) {
    errors.push(`${path} is not in enum`);
  }
}

function schemaTypeAcceptsValue(schema: Schema, value: unknown, path: string, errors: string[]): boolean {
  if (typeof schema.type !== 'string' && !Array.isArray(schema.type)) return true;
  const types = Array.isArray(schema.type) ? (schema.type as string[]) : [schema.type as string];
  if (types.some((type) => typeMatches(value, type))) return true;
  errors.push(`${path} has the wrong type`);
  return false;
}

function checkUri(value: string, path: string, errors: string[]): void {
  try {
    const parsed = new URL(value);
    if (!parsed.protocol) errors.push(`${path} is not an absolute URI`);
  } catch {
    errors.push(`${path} is not an absolute URI`);
  }
}

function checkStringConstraints(schema: Schema, value: unknown, path: string, errors: string[]): void {
  if (typeof value !== 'string') return;
  if (typeof schema.minLength === 'number' && value.length < schema.minLength) {
    errors.push(`${path} is shorter than minLength`);
  }
  if (typeof schema.pattern === 'string' && !new RegExp(schema.pattern).test(value)) {
    errors.push(`${path} does not match pattern`);
  }
  if (schema.format === 'date-time' && Number.isNaN(Date.parse(value))) {
    errors.push(`${path} is not a date-time`);
  }
  if (schema.format === 'uri') {
    checkUri(value, path, errors);
  }
}

function checkNumberConstraints(schema: Schema, value: unknown, path: string, errors: string[]): void {
  if (typeof value !== 'number') return;
  if (typeof schema.minimum === 'number' && value < schema.minimum) errors.push(`${path} is below minimum`);
  if (typeof schema.maximum === 'number' && value > schema.maximum) errors.push(`${path} is above maximum`);
}

function checkArrayConstraints(schema: Schema, value: unknown, root: unknown, path: string, errors: string[]): void {
  if (!Array.isArray(value)) return;
  if (typeof schema.minItems === 'number' && value.length < schema.minItems) {
    errors.push(`${path} has too few items`);
  }
  if (typeof schema.maxItems === 'number' && value.length > schema.maxItems) {
    errors.push(`${path} has too many items`);
  }
  if (schema.uniqueItems === true && new Set(value.map((item) => JSON.stringify(item))).size !== value.length) {
    errors.push(`${path} contains duplicate items`);
  }
  if (schema.items !== undefined) {
    for (const [index, item] of value.entries()) validate(item, schema.items, root, `${path}[${index}]`, errors);
  }
}

function checkMinimumAndRequiredProperties(
  schema: Schema,
  value: Record<string, unknown>,
  path: string,
  errors: string[],
): void {
  if (typeof schema.minProperties === 'number' && Object.keys(value).length < schema.minProperties) {
    errors.push(`${path} has too few properties`);
  }
  for (const required of (schema.required as string[] | undefined) ?? []) {
    if (!Object.hasOwn(value, required)) errors.push(`${path} is missing ${required}`);
  }
}

function validateObjectEntry(
  schema: Schema,
  properties: Record<string, unknown>,
  key: string,
  item: unknown,
  root: unknown,
  path: string,
  errors: string[],
): void {
  if (Object.hasOwn(properties, key)) {
    validate(item, properties[key], root, `${path}.${key}`, errors);
  } else if (schema.additionalProperties === false) {
    errors.push(`${path} has unexpected property ${key}`);
  } else if (isRecord(schema.additionalProperties)) {
    validate(item, schema.additionalProperties, root, `${path}.${key}`, errors);
  }
  if (schema.propertyNames !== undefined) {
    validate(key, schema.propertyNames, root, `${path} property ${key}`, errors);
  }
}

function checkObjectConstraints(schema: Schema, value: unknown, root: unknown, path: string, errors: string[]): void {
  if (!isRecord(value)) return;
  checkMinimumAndRequiredProperties(schema, value, path, errors);
  const properties = (isRecord(schema.properties) ? schema.properties : {}) as Record<string, unknown>;
  for (const [key, item] of Object.entries(value)) {
    validateObjectEntry(schema, properties, key, item, root, path, errors);
  }
}

function validate(value: unknown, schema: unknown, root: unknown, path: string, errors: string[]): void {
  if (schema === true) return;
  if (schema === false) {
    errors.push(`${path} is forbidden by schema`);
    return;
  }
  if (!isRecord(schema)) return;
  const s: Schema = schema;

  if (typeof s.$ref === 'string') {
    validate(value, resolvePointer(root, s.$ref), root, path, errors);
    return;
  }

  if (Array.isArray(s.allOf)) {
    validateAllOfBranches(s.allOf, value, root, path, errors);
  }

  if (Array.isArray(s.anyOf)) {
    if (!matchesAnyBranch(s.anyOf, value, root, path)) {
      errors.push(`${path} does not match any allowed schema`);
    }
    return;
  }

  checkNotSchema(s, value, root, path, errors);
  checkConstAndEnum(s, value, path, errors);

  if (!schemaTypeAcceptsValue(s, value, path, errors)) return;

  checkStringConstraints(s, value, path, errors);
  checkNumberConstraints(s, value, path, errors);
  checkArrayConstraints(s, value, root, path, errors);
  checkObjectConstraints(s, value, root, path, errors);
}

export function assertJsonSchemaValid(value: unknown, schema: unknown, label: string): void {
  const errors: string[] = [];
  validate(value, schema, schema, '$', errors);
  if (errors.length > 0) {
    throw new Error(`${label} failed JSON Schema validation:\n${errors.slice(0, 20).join('\n')}`);
  }
}
