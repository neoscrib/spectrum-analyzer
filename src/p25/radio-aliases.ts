export interface RadioAlias {
  id: number;
  max?: number;
  name: string;
  group: string;
}
export const validRadioId = (id: number): boolean =>
  Number.isInteger(id) && id >= 1 && id <= 0xffffff;
export const radioAliasKey = (alias: RadioAlias): string =>
  `${alias.id}:${alias.max ?? alias.id}`;
export function validateRadioAliases(
  aliases: unknown
): asserts aliases is RadioAlias[] {
  if (!Array.isArray(aliases) || aliases.length > 10000) {
    throw Error("Use at most 10,000 radio aliases.");
  }
  const keys = new Set<string>();
  for (const alias of aliases) {
    if (
      !alias ||
      !validRadioId(alias.id) ||
      (alias.max !== undefined &&
        (!validRadioId(alias.max) || alias.max < alias.id)) ||
      typeof alias.name !== "string" ||
      alias.name.length > 240 ||
      typeof alias.group !== "string" ||
      alias.group.length > 240
    ) {
      throw Error(
        "Invalid radio alias. Radio IDs must be 1–16777215; names and groups can be up to 240 characters."
      );
    }
    const key = radioAliasKey(alias);
    if (keys.has(key)) {
      throw Error(`Duplicate radio alias: ${alias.id}.`);
    }
    keys.add(key);
  }
}
export const radioAliasResolver = (
  aliases: readonly RadioAlias[]
): ((id: number) => RadioAlias | undefined) => {
  const exact = new Map(
    aliases
      .filter((a) => a.max === undefined || a.max === a.id)
      .map((a) => [a.id, a])
  );
  const ranges = aliases
    .filter((a) => a.max !== undefined && a.max !== a.id)
    .sort((a, b) => a.max! - a.id - (b.max! - b.id));
  return (id: number) =>
    exact.get(id) ?? ranges.find((a) => a.id <= id && id <= a.max!);
};
export const mergeRadioAliases = (
  existing: RadioAlias[],
  incoming: RadioAlias[]
): RadioAlias[] => {
  validateRadioAliases(existing);
  validateRadioAliases(incoming);
  const map = new Map(existing.map((a) => [radioAliasKey(a), a]));
  for (const alias of incoming) {
    map.set(radioAliasKey(alias), alias);
  }
  const aliases = [...map.values()];
  validateRadioAliases(aliases);
  return aliases;
};
/** Split overlaps at their endpoints rather than iterating the 24-bit ID space.
 * SDRTrunk must receive unambiguous identifiers with our exact/range precedence. */
export const exportRadioAliases = (aliases: RadioAlias[]): RadioAlias[] => {
  validateRadioAliases(aliases);
  const resolve = radioAliasResolver(aliases);
  const endpoints = [
    ...new Set(aliases.flatMap((a) => [a.id, (a.max ?? a.id) + 1]))
  ].sort((a, b) => a - b);
  const result: RadioAlias[] = [];
  for (let i = 0; i < endpoints.length - 1; i++) {
    const start = endpoints.at(i)!;
    const end = endpoints[i + 1]! - 1;
    const alias = resolve(start);
    if (!alias) {
      continue;
    }
    const last = result[result.length - 1];
    if (
      last &&
      (last.max ?? last.id) + 1 === start &&
      last.name === alias.name &&
      last.group === alias.group
    ) {
      last.max = end;
    } else {
      result.push({
        id: start,
        ...(end > start ? {max: end} : {}),
        name: alias.name,
        group: alias.group
      });
    }
  }
  validateRadioAliases(result);
  return result;
};
