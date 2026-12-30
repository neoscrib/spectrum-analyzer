export const folderPath = (input: string): string => {
  const parts = input.split("/").map((p) => p.trim());
  if (
    parts.some(
      (p) =>
        !p ||
        p === "." ||
        p === ".." ||
        Array.from(p).some((c) => c.charCodeAt(0) < 32)
    ) ||
    input.length > 512
  ) {
    throw Error("Enter a folder name. Use / between folder names.");
  }
  return parts.join("/");
};
export const parentFolder = (path: string): string =>
  path.split("/").slice(0, -1).join("/");
export const folderName = (path: string): string => path.split("/").at(-1)!;
export const ancestors = (path: string): string[] => {
  const paths: string[] = [];
  for (let p = path; p; p = parentFolder(p)) {
    paths.unshift(p);
  }
  return paths;
};
export const within = (path: string, base: string): boolean =>
  path === base || path.startsWith(base + "/");
export function moveTree(
  folders: string[],
  from: string,
  to: string
): (readonly [string, string])[] {
  if (!folders.includes(from)) {
    throw Error("This folder no longer exists.");
  }
  if (to && (within(to, from) || folders.includes(to))) {
    throw Error("Choose a new path outside this folder.");
  }
  const changes = folders
    .filter((f) => within(f, from))
    .map((path) => [path, to + path.slice(from.length)] as const);
  if (changes.some(([, p]) => p.length > 512)) {
    throw Error("The new folder path is too long.");
  }
  return changes;
}
