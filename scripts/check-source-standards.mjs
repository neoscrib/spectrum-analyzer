import {readdirSync} from "node:fs";
import {basename, extname, resolve} from "node:path";
import {API} from "typescript/sync";
import {SyntaxKind as K} from "typescript/ast";

// Use the same project and parser as typecheck. An interface-only module
// starts requiring a test as soon as it gains executable code.
const files = new Set(
  readdirSync("src", {recursive: true}).map((path) =>
    path.replaceAll("\\", "/")
  )
);
const errors = [];
let modules = 0;
let components = 0;
let goModules = 0;

for (const dir of ["backend", "wasm/dmr"]) {
  const entries = new Set(readdirSync(dir, {recursive: true}));
  for (const path of entries) {
    if (!path.endsWith(".go") || path.endsWith("_test.go")) {
      continue;
    }
    if (!entries.has(path.slice(0, -3) + "_test.go")) {
      errors.push(`${dir}/${path} needs a matching test`);
    }
    goModules++;
  }
}

const declarationsOnly = (source) =>
  source.statements.every((statement) => {
    switch (statement.kind) {
      case K.InterfaceDeclaration:
      case K.TypeAliasDeclaration:
        return true;
      case K.ImportDeclaration:
        return statement.importClause?.isTypeOnly;
      case K.ExportDeclaration:
        return statement.isTypeOnly;
      default:
        return false;
    }
  });

const checkPair = (path) => {
  const stem = path.slice(0, -extname(path).length);
  if (!files.has(stem + ".test.ts") && !files.has(stem + ".test.tsx")) {
    errors.push(`src/${path} needs a matching test`);
  }
  modules++;
};

const checkComponent = (path, source) => {
  const name = basename(path, ".tsx");
  const componentsInFile = source.statements
    .filter((s) => s.kind === K.VariableStatement)
    .flatMap((s) => [...s.declarationList.declarations])
    .filter((d) => d.type?.typeName?.getText() === "React.FC");
  const component = componentsInFile[0];
  if (componentsInFile.length !== 1 || component?.name.getText() !== name) {
    errors.push(`src/${path} should define exactly one React.FC named ${name}`);
    return;
  }
  const props = component.type.typeArguments;
  if (props?.length && props[0].getText() !== `I${name}Props`) {
    errors.push(`src/${path} should declare I${name}Props`);
  }
  const init = component.initializer;
  const arrow =
    init?.kind === K.CallExpression && init.expression.getText() === "memo"
      ? init.arguments[0]
      : init;
  if (arrow?.kind !== K.ArrowFunction || arrow.body.kind !== K.Block) {
    errors.push(`src/${path} should use a block-bodied arrow component`);
  }
  components++;
};

const checkProject = (program) => {
  for (const path of files) {
    if (
      path.endsWith(".js") &&
      !path.startsWith("wasm") &&
      path !== "dmr/wasm_exec.js"
    ) {
      checkPair(path);
      continue;
    }
    if (
      !/\.tsx?$/.test(path) ||
      /\.(?:d|test|fixture)\.tsx?$/.test(path) ||
      path.startsWith("test/") ||
      path.startsWith("wasm/")
    ) {
      continue;
    }
    const source = program.getSourceFile(resolve("src", path));
    if (!source) {
      errors.push(`src/${path} is outside the TypeScript project`);
      continue;
    }
    if (declarationsOnly(source)) {
      continue;
    }
    checkPair(path);
    if (path.endsWith(".tsx") && path !== "main.tsx") {
      checkComponent(path, source);
    }
  }
};

const api = new API();
try {
  const snapshot = api.createSnapshot({openFiles: [resolve("src/App.tsx")]});
  try {
    checkProject(
      snapshot.getConfiguredProject(resolve("tsconfig.json")).program
    );
  } finally {
    snapshot.dispose();
  }
} finally {
  api.close();
}

if (errors.length) {
  console.error(errors.sort((a, b) => a.localeCompare(b)).join("\n"));
  process.exitCode = 1;
} else {
  console.log(
    `Checked ${modules} frontend module/test pairs, ${goModules} Go pairs and ${components} React components.`
  );
}
